const pool = require('../config/db');

const TRANSPORT_ALIASES = {
  pragati: 'Pragathi',
  pragathi: 'Pragathi',
  vrl: 'VRL',
  'pon pure': 'Pon Pure',
  ponpure: 'Pon Pure',
  abt: 'ABT',
  cxl: 'CXL Logistics',
  'cxl logistics': 'CXL Logistics',
  other: 'Others',
  others: 'Others',
};

const normalizeTransportName = (raw, transportMap) => {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (transportMap.has(lower)) return transportMap.get(lower);
  const alias = TRANSPORT_ALIASES[lower];
  if (alias) return transportMap.get(alias.toLowerCase()) || alias;
  return trimmed;
};

const isIsoDate = (val) => /^\d{4}-\d{2}-\d{2}$/.test(String(val || '').trim());

const parseWeightValue = (val) => {
  if (val === undefined || val === null || String(val).trim() === '') return { valid: true, value: null };
  const cleaned = String(val).trim().replace(/,/g, '').replace(/\s*(kgs?|kilograms?)$/i, '').trim();
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return { valid: false, value: null };
  return { valid: true, value: num };
};

const parseLotValue = (val) => {
  if (val === undefined || val === null || String(val).trim() === '') return { valid: true, value: null };
  const cleaned = String(val).trim().replace(/,/g, '').replace(/\s*(box(es)?|lots?|pcs?|pieces?)$/i, '').trim();
  const num = Number(cleaned);
  if (!Number.isInteger(num) || num < 0) return { valid: false, value: null };
  return { valid: true, value: num };
};

const ORDER_LOOKUP_SQL = `
  SELECT o.id AS order_id,
         o.invoice_number AS mo_number,
         o.reference_number AS order_no,
         TRIM(o.party_name) AS invoice_number,
         c.customer_name,
         NULLIF(TRIM(COALESCE(c.address, '')), '') AS destination,
         TO_CHAR(COALESCE(o.material_out_date, o.order_date), 'YYYY-MM-DD') AS material_out_date,
         o.status,
         o.created_at,
         COALESCE((
           SELECT SUM(CASE WHEN sub.sub_unit IS NOT NULL AND sub.qty_per_box > 0 THEN FLOOR(sub.qty / sub.qty_per_box) ELSE 0 END)
           FROM (
             SELECT p.sub_unit, p.qty_per_box, SUM(oi.quantity) AS qty
             FROM order_items oi
             JOIN products p ON p.id = oi.product_id
             WHERE oi.order_id = o.id
             GROUP BY oi.product_id, p.sub_unit, p.qty_per_box
           ) sub
         ), 0)::int AS lot_boxes
  FROM orders o
  JOIN customers c ON c.id = o.customer_id
`;

const queryWorkspaceSafe = async (targetPool, sql, params = []) => {
  try {
    return await targetPool.query(sql, params);
  } catch {
    return { rows: [] };
  }
};

const findOrdersByInvoiceMap = async (invoiceStrings) => {
  const keys = [...new Set((invoiceStrings || []).map((s) => String(s || '').trim().toLowerCase()).filter(Boolean))];
  const map = new Map();
  if (keys.length === 0) return map;

  const sql = `${ORDER_LOOKUP_SQL}
    WHERE o.status NOT IN ('cancelled', 'expired')
      AND NULLIF(TRIM(o.party_name), '') IS NOT NULL
      AND LOWER(TRIM(o.party_name)) = ANY($1::text[])
    ORDER BY o.created_at DESC`;

  // Only link orders from the New (2027+) IMS workspace — never carry forward 2026 Old data
  const newRes = await queryWorkspaceSafe(pool.newPool, sql, [keys]);

  for (const r of newRes.rows) {
    const k = String(r.invoice_number || '').trim().toLowerCase();
    if (k && !map.has(k)) {
      map.set(k, {
        order_id: r.order_id,
        mo_number: r.mo_number,
        order_no: r.order_no,
        invoice_number: r.invoice_number,
        customer_name: r.customer_name,
        material_out_date: r.material_out_date,
        destination: r.destination,
        lot_boxes: r.lot_boxes > 0 ? r.lot_boxes : null,
        workspace: 'new',
      });
    }
  }

  return map;
};

// GET /api/dispatch/transporters
const getTransporters = async (req, res, next) => {
  try {
    const activeOnly = req.query.active === 'true';
    const where = activeOnly ? 'WHERE is_active = true' : '';
    const result = await pool.query(
      `SELECT * FROM public.transporters ${where}
       ORDER BY CASE WHEN LOWER(name) = 'others' THEN 1 ELSE 0 END, name ASC`
    );
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
};

// POST /api/dispatch/transporters (Admin)
const createTransporter = async (req, res, next) => {
  try {
    const name = String(req.body?.name || '').trim();
    const showOnHome = typeof req.body?.show_on_home === 'boolean' ? req.body.show_on_home : true;
    if (!name) {
      return res.status(400).json({ error: { message: 'Transporter name is required.' } });
    }
    const existing = await pool.query('SELECT id FROM public.transporters WHERE LOWER(name) = LOWER($1)', [name]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: { message: 'Transporter already exists.' } });
    }
    const result = await pool.query(
      'INSERT INTO public.transporters (name, show_on_home) VALUES ($1, $2) RETURNING *',
      [name, showOnHome]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

// PATCH /api/dispatch/transporters/:id (Admin)
const updateTransporter = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, is_active, show_on_home } = req.body;
    const existing = await pool.query('SELECT * FROM public.transporters WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: { message: 'Transporter not found.' } });
    }
    const curr = existing.rows[0];
    const nextName = name !== undefined ? String(name).trim() : curr.name;
    if (!nextName) {
      return res.status(400).json({ error: { message: 'Transporter name is required.' } });
    }
    const nextActive = typeof is_active === 'boolean' ? is_active : curr.is_active;
    const nextShowOnHome = typeof show_on_home === 'boolean' ? show_on_home : curr.show_on_home;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        'UPDATE public.transporters SET name = $1, is_active = $2, show_on_home = $3 WHERE id = $4 RETURNING *',
        [nextName, nextActive, nextShowOnHome, id]
      );
      if (nextName !== curr.name) {
        await client.query('UPDATE public.dispatch_entries SET transport = $1 WHERE transport = $2', [nextName, curr.name]);
      }
      await client.query('COMMIT');
      res.json(updated.rows[0]);
    } catch (txErr) {
      await client.query('ROLLBACK');
      if (txErr.code === '23505') {
        return res.status(409).json({ error: { message: 'A transporter with this name already exists.' } });
      }
      throw txErr;
    } finally {
      client.release();
    }
  } catch (err) {
    next(err);
  }
};

// DELETE /api/dispatch/transporters/:id (Admin)
const deleteTransporter = async (req, res, next) => {
  try {
    const { id } = req.params;
    const existing = await pool.query('SELECT * FROM public.transporters WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ error: { message: 'Transporter not found.' } });
    }
    const used = await pool.query(
      'SELECT id FROM public.dispatch_entries WHERE LOWER(transport) = LOWER($1) LIMIT 1',
      [existing.rows[0].name]
    );
    if (used.rows.length > 0) {
      return res.status(400).json({ error: { message: 'Cannot delete transporter that has dispatch entries. Deactivate it instead.' } });
    }
    await pool.query('DELETE FROM public.transporters WHERE id = $1', [id]);
    res.json({ message: 'Transporter deleted.' });
  } catch (err) {
    next(err);
  }
};

// GET /api/dispatch/customers-suggest — only New (2027+) IMS customers + dispatch history
const getCustomerSuggestions = async (req, res, next) => {
  try {
    const [newCustRes, dispCustRes] = await Promise.all([
      queryWorkspaceSafe(
        pool.newPool,
        `SELECT DISTINCT customer_name AS name FROM ims_new.customers WHERE customer_name IS NOT NULL AND TRIM(customer_name) != ''`
      ),
      pool.query(
        `SELECT DISTINCT customer_name AS name FROM public.dispatch_entries WHERE customer_name IS NOT NULL AND TRIM(customer_name) != ''`
      ),
    ]);

    const seen = new Map();
    [...newCustRes.rows, ...dispCustRes.rows].forEach((r) => {
      const clean = String(r.name || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) seen.set(key, clean);
    });

    const list = Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
    res.json(list);
  } catch (err) {
    next(err);
  }
};

// GET /api/dispatch/entries
const getEntries = async (req, res, next) => {
  try {
    const {
      transport,
      search,
      from_date,
      to_date,
      missing_lr,
      missing_invoice,
      sort_order,
      page = 1,
      limit = 50,
    } = req.query;

    const dir = String(sort_order).toLowerCase() === 'asc' ? 'ASC' : 'DESC';
    const conditions = [];
    const params = [];

    if (transport && String(transport).toUpperCase() !== 'ALL') {
      params.push(String(transport).trim());
      conditions.push(`LOWER(d.transport) = LOWER($${params.length})`);
    }
    if (search && String(search).trim()) {
      params.push(`%${String(search).trim()}%`);
      const idx = params.length;
      conditions.push(
        `(d.customer_name ILIKE $${idx} OR COALESCE(d.lr_number, '') ILIKE $${idx} OR COALESCE(d.invoice_number, '') ILIKE $${idx} OR COALESCE(d.destination, '') ILIKE $${idx} OR d.transport ILIKE $${idx})`
      );
    }
    if (from_date) {
      params.push(from_date);
      conditions.push(`d.dispatch_date >= $${params.length}::date`);
    }
    if (to_date) {
      params.push(to_date);
      conditions.push(`d.dispatch_date <= $${params.length}::date`);
    }
    if (missing_lr === 'true') {
      conditions.push(`(d.lr_number IS NULL OR TRIM(d.lr_number) = '')`);
    }
    if (missing_invoice === 'true') {
      conditions.push(`(d.invoice_number IS NULL OR TRIM(d.invoice_number) = '')`);
    }
    if (req.query.missing_any === 'true') {
      conditions.push(`((d.lr_number IS NULL OR TRIM(d.lr_number) = '') OR (d.invoice_number IS NULL OR TRIM(d.invoice_number) = ''))`);
    }

    const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : '';

    const countRes = await pool.query(`SELECT COUNT(*)::int AS total FROM public.dispatch_entries d ${whereClause}`, params);
    const total = countRes.rows[0].total;

    let dataQuery = `
      SELECT d.id,
             TO_CHAR(d.dispatch_date, 'YYYY-MM-DD') AS dispatch_date,
             d.customer_name,
             d.weight,
             d.lr_number,
             d.destination,
             d.transport,
             d.invoice_number,
             d.lot_boxes,
             TO_CHAR(d.entry_date, 'YYYY-MM-DD') AS entry_date,
             d.created_by,
             u.name AS created_by_name,
             d.created_at,
             d.updated_at
      FROM public.dispatch_entries d
      LEFT JOIN public.users u ON u.id = d.created_by
      ${whereClause}
      ORDER BY d.dispatch_date ${dir}, d.created_at ${dir}
    `;

    const queryParams = [...params];
    if (String(limit).toLowerCase() !== 'all') {
      const lim = Math.min(500, Math.max(1, parseInt(limit, 10) || 50));
      const pg = Math.max(1, parseInt(page, 10) || 1);
      const offset = (pg - 1) * lim;
      queryParams.push(lim, offset);
      dataQuery += ` LIMIT $${queryParams.length - 1} OFFSET $${queryParams.length}`;
    }

    const [rowsRes, tabCountsRes] = await Promise.all([
      pool.query(dataQuery, queryParams),
      pool.query(`
        SELECT transport, COUNT(*)::int AS count
        FROM public.dispatch_entries
        GROUP BY transport
      `),
    ]);

    const byTransport = {};
    let masterTotal = 0;
    for (const r of tabCountsRes.rows) {
      byTransport[r.transport] = r.count;
      masterTotal += r.count;
    }

    const invoiceMap = await findOrdersByInvoiceMap(rowsRes.rows.map((r) => r.invoice_number));
    const enriched = rowsRes.rows.map((r) => {
      const invKey = String(r.invoice_number || '').trim().toLowerCase();
      const linked = invKey ? invoiceMap.get(invKey) || null : null;
      return {
        ...r,
        linked_order: linked
          ? {
              order_id: linked.order_id,
              mo_number: linked.mo_number,
              order_no: linked.order_no,
              workspace: linked.workspace,
            }
          : null,
      };
    });

    res.json({
      data: enriched,
      total,
      masterTotal,
      byTransport,
      page: Number(page) || 1,
      limit: String(limit).toLowerCase() === 'all' ? total : Number(limit) || 50,
    });
  } catch (err) {
    next(err);
  }
};

// POST /api/dispatch/entries
const createEntry = async (req, res, next) => {
  try {
    const {
      dispatch_date,
      customer_name,
      weight,
      lr_number,
      destination,
      transport,
      invoice_number,
      lot_boxes,
    } = req.body;

    if (!dispatch_date || !isIsoDate(dispatch_date)) {
      return res.status(400).json({ error: { message: 'Valid Dispatch Date is required.' } });
    }
    if (!customer_name || !String(customer_name).trim()) {
      return res.status(400).json({ error: { message: 'Customer Name is required.' } });
    }
    if (!transport || !String(transport).trim()) {
      return res.status(400).json({ error: { message: 'Transport is required.' } });
    }

    const weightCheck = parseWeightValue(weight);
    if (!weightCheck.valid) {
      return res.status(400).json({ error: { message: 'Weight must be a valid non-negative number (e.g. 25.5).' } });
    }
    const parsedWeight = weightCheck.value;

    const lotCheck = parseLotValue(lot_boxes);
    if (!lotCheck.valid) {
      return res.status(400).json({ error: { message: 'Lot / Boxes must be a whole number >= 0.' } });
    }
    const parsedLot = lotCheck.value;

    const transRes = await pool.query('SELECT name FROM public.transporters');
    const transMap = new Map(transRes.rows.map((t) => [t.name.toLowerCase(), t.name]));
    const canonicalTransport = normalizeTransportName(transport, transMap);
    if (!transMap.has(canonicalTransport.toLowerCase())) {
      await pool.query('INSERT INTO public.transporters (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [canonicalTransport]);
    }

    const result = await pool.query(
      `INSERT INTO public.dispatch_entries
         (dispatch_date, customer_name, weight, lr_number, destination, transport, invoice_number, lot_boxes, entry_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_DATE, $9)
       RETURNING id, TO_CHAR(dispatch_date, 'YYYY-MM-DD') AS dispatch_date, customer_name, weight, lr_number, destination, transport, invoice_number, lot_boxes, TO_CHAR(entry_date, 'YYYY-MM-DD') AS entry_date, created_by, created_at`,
      [
        dispatch_date,
        String(customer_name).trim(),
        parsedWeight,
        lr_number ? String(lr_number).trim() : null,
        destination ? String(destination).trim() : null,
        canonicalTransport,
        invoice_number ? String(invoice_number).trim() : null,
        parsedLot,
        req.user ? req.user.id : null,
      ]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

// PUT /api/dispatch/entries/:id
const updateEntry = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      dispatch_date,
      customer_name,
      weight,
      lr_number,
      destination,
      transport,
      invoice_number,
      lot_boxes,
    } = req.body;

    if (!dispatch_date || !isIsoDate(dispatch_date)) {
      return res.status(400).json({ error: { message: 'Valid Dispatch Date is required.' } });
    }
    if (!customer_name || !String(customer_name).trim()) {
      return res.status(400).json({ error: { message: 'Customer Name is required.' } });
    }
    if (!transport || !String(transport).trim()) {
      return res.status(400).json({ error: { message: 'Transport is required.' } });
    }

    const weightCheck = parseWeightValue(weight);
    if (!weightCheck.valid) {
      return res.status(400).json({ error: { message: 'Weight must be a valid non-negative number (e.g. 25.5).' } });
    }
    const parsedWeight = weightCheck.value;

    const lotCheck = parseLotValue(lot_boxes);
    if (!lotCheck.valid) {
      return res.status(400).json({ error: { message: 'Lot / Boxes must be a whole number >= 0.' } });
    }
    const parsedLot = lotCheck.value;

    const transRes = await pool.query('SELECT name FROM public.transporters');
    const transMap = new Map(transRes.rows.map((t) => [t.name.toLowerCase(), t.name]));
    const canonicalTransport = normalizeTransportName(transport, transMap);
    if (!transMap.has(canonicalTransport.toLowerCase())) {
      await pool.query('INSERT INTO public.transporters (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [canonicalTransport]);
    }

    const result = await pool.query(
      `UPDATE public.dispatch_entries
       SET dispatch_date = $1,
           customer_name = $2,
           weight = $3,
           lr_number = $4,
           destination = $5,
           transport = $6,
           invoice_number = $7,
           lot_boxes = $8,
           updated_at = NOW()
       WHERE id = $9
       RETURNING id, TO_CHAR(dispatch_date, 'YYYY-MM-DD') AS dispatch_date, customer_name, weight, lr_number, destination, transport, invoice_number, lot_boxes, TO_CHAR(entry_date, 'YYYY-MM-DD') AS entry_date, created_by, created_at, updated_at`,
      [
        dispatch_date,
        String(customer_name).trim(),
        parsedWeight,
        lr_number ? String(lr_number).trim() : null,
        destination ? String(destination).trim() : null,
        canonicalTransport,
        invoice_number ? String(invoice_number).trim() : null,
        parsedLot,
        id,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: { message: 'Dispatch entry not found.' } });
    }

    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

// DELETE /api/dispatch/entries/:id (Admin only via dispatch_delete)
const deleteEntry = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM public.dispatch_entries WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: { message: 'Dispatch entry not found.' } });
    }
    res.json({ message: 'Entry deleted successfully.' });
  } catch (err) {
    next(err);
  }
};

// POST /api/dispatch/entries/bulk
const bulkImportEntries = async (req, res, next) => {
  const { entries } = req.body;
  if (!Array.isArray(entries) || entries.length === 0) {
    return res.status(400).json({ error: 'entries array is required and cannot be empty' });
  }
  if (entries.length > 2000) {
    return res.status(400).json({ error: 'Maximum 2000 dispatch entries can be imported at once' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const transRes = await client.query('SELECT name FROM public.transporters');
    const transMap = new Map(transRes.rows.map((t) => [t.name.toLowerCase(), t.name]));

    const rowErrors = [];
    const normalized = [];

    for (let i = 0; i < entries.length; i++) {
      const item = entries[i] || {};
      const rowNum = Number(item.rowNumber) || i + 2;
      const errs = [];

      const dispatchDate = String(item.dispatch_date || '').trim();
      const customerName = String(item.customer_name || '').trim();
      const transport = normalizeTransportName(item.transport, transMap);
      const entryDate = item.entry_date && isIsoDate(item.entry_date) ? String(item.entry_date).trim() : null;

      if (!dispatchDate || !isIsoDate(dispatchDate)) errs.push('Valid Date is required');
      if (!customerName) errs.push('Customer Name is required');
      if (!transport) errs.push('Transport is required');

      let parsedWeight = null;
      if (item.weight !== undefined && item.weight !== null && String(item.weight).trim() !== '') {
        parsedWeight = Number(item.weight);
        if (!Number.isFinite(parsedWeight) || parsedWeight < 0) {
          errs.push('Weight must be a valid non-negative number');
        }
      }

      let parsedLot = null;
      if (item.lot_boxes !== undefined && item.lot_boxes !== null && String(item.lot_boxes).trim() !== '') {
        parsedLot = Number(item.lot_boxes);
        if (!Number.isInteger(parsedLot) || parsedLot < 0) {
          errs.push('Lot / Boxes must be a whole number >= 0');
        }
      }

      if (errs.length > 0) {
        rowErrors.push({ row: rowNum, customer_name: customerName || '(empty)', error: errs.join('; ') });
      } else {
        normalized.push({
          dispatch_date: dispatchDate,
          customer_name: customerName,
          weight: parsedWeight,
          lr_number: item.lr_number ? String(item.lr_number).trim() : null,
          destination: item.destination ? String(item.destination).trim() : null,
          transport,
          invoice_number: item.invoice_number ? String(item.invoice_number).trim() : null,
          lot_boxes: parsedLot,
          entry_date: entryDate,
        });
      }
    }

    if (rowErrors.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `${rowErrors.length} row(s) have validation errors`,
        rowErrors,
      });
    }

    const createdTransports = [];
    for (const r of normalized) {
      if (!transMap.has(r.transport.toLowerCase())) {
        await client.query('INSERT INTO public.transporters (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [r.transport]);
        transMap.set(r.transport.toLowerCase(), r.transport);
        createdTransports.push(r.transport);
      }
    }

    const createdBy = req.user ? req.user.id : null;
    for (const r of normalized) {
      await client.query(
        `INSERT INTO public.dispatch_entries
           (dispatch_date, customer_name, weight, lr_number, destination, transport, invoice_number, lot_boxes, entry_date, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::date, CURRENT_DATE), $10)`,
        [
          r.dispatch_date,
          r.customer_name,
          r.weight,
          r.lr_number,
          r.destination,
          r.transport,
          r.invoice_number,
          r.lot_boxes,
          r.entry_date,
          createdBy,
        ]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({
      message: `${normalized.length} dispatch entry(s) imported successfully`,
      count: normalized.length,
      createdTransports,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

// GET /api/dispatch/pending-invoices — completed New (2027+) Material Out orders not yet in dispatch_entries
const getPendingInvoices = async (req, res, next) => {
  try {
    const paginated = req.query.paginated === 'true';
    const search = String(req.query.search || '').trim();
    const fromDate = String(req.query.from_date || '').trim();
    const toDate = String(req.query.to_date || '').trim();
    const sortDir = String(req.query.sort_order || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

    const conditions = [
      `o.status = 'completed'`,
      `NULLIF(TRIM(o.party_name), '') IS NOT NULL`,
    ];
    const params = [];

    if (paginated) {
      if (search) {
        params.push(`%${search}%`);
        const idx = params.length;
        conditions.push(
          `(c.customer_name ILIKE $${idx} OR COALESCE(o.party_name, '') ILIKE $${idx} OR COALESCE(o.reference_number, '') ILIKE $${idx} OR COALESCE(o.invoice_number, '') ILIKE $${idx} OR COALESCE(c.address, '') ILIKE $${idx})`
        );
      }
      if (fromDate) {
        params.push(fromDate);
        conditions.push(`COALESCE(o.material_out_date, o.order_date) >= $${params.length}::date`);
      }
      if (toDate) {
        params.push(toDate);
        conditions.push(`COALESCE(o.material_out_date, o.order_date) <= $${params.length}::date`);
      }
    }

    const limitClause = paginated ? '' : 'LIMIT 60';
    const sql = `${ORDER_LOOKUP_SQL}
      WHERE ${conditions.join(' AND ')}
      ORDER BY COALESCE(o.material_out_date, o.order_date) ${sortDir}, o.created_at ${sortDir}
      ${limitClause}`;

    const [newRes, dispRes] = await Promise.all([
      queryWorkspaceSafe(pool.newPool, sql, params),
      pool.query(
        `SELECT DISTINCT LOWER(TRIM(invoice_number)) AS inv
         FROM public.dispatch_entries
         WHERE NULLIF(TRIM(invoice_number), '') IS NOT NULL`
      ),
    ]);

    const dispatchedSet = new Set(dispRes.rows.map((r) => r.inv));
    const seen = new Set();
    const pending = [];

    for (const r of newRes.rows) {
      const key = String(r.invoice_number || '').trim().toLowerCase();
      if (!key || dispatchedSet.has(key) || seen.has(key)) continue;
      seen.add(key);
      pending.push({
        order_id: r.order_id,
        mo_number: r.mo_number,
        order_no: r.order_no,
        invoice_number: r.invoice_number,
        customer_name: r.customer_name,
        material_out_date: r.material_out_date,
        destination: r.destination || '',
        lot_boxes: r.lot_boxes > 0 ? r.lot_boxes : '',
        workspace: 'new',
      });
    }

    if (!paginated) {
      return res.json(pending.slice(0, 30));
    }

    const total = pending.length;
    if (String(req.query.limit || '').toLowerCase() === 'all') {
      return res.json({ data: pending, total, page: 1, limit: total });
    }
    const lim = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const pg = Math.max(1, parseInt(req.query.page, 10) || 1);
    const offset = (pg - 1) * lim;
    res.json({
      data: pending.slice(offset, offset + lim),
      total,
      page: pg,
      limit: lim,
    });
  } catch (err) {
    next(err);
  }
};

// GET /api/dispatch/lookup-invoice?invoice_number=... (New 2027+ workspace only)
const lookupInvoice = async (req, res, next) => {
  try {
    const rawInvoice = String(req.query.invoice_number || '').trim();
    if (!rawInvoice) {
      return res.json({ found: false });
    }

    const sql = `${ORDER_LOOKUP_SQL}
      WHERE o.status NOT IN ('cancelled', 'expired')
        AND NULLIF(TRIM(o.party_name), '') IS NOT NULL
        AND LOWER(TRIM(o.party_name)) = LOWER($1)
      ORDER BY o.created_at DESC
      LIMIT 1`;

    const orderRes = await queryWorkspaceSafe(pool.newPool, sql, [rawInvoice]);
    if (orderRes.rows.length === 0) {
      return res.json({ found: false });
    }

    const order = orderRes.rows[0];
    const [itemsRes, dispRes] = await Promise.all([
      queryWorkspaceSafe(
        pool.newPool,
        `SELECT p.product_name, SUM(oi.quantity)::int AS quantity, p.unit, p.sub_unit, p.qty_per_box
         FROM order_items oi
         JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id = $1
         GROUP BY oi.product_id, p.product_name, p.unit, p.sub_unit, p.qty_per_box
         ORDER BY p.product_name ASC`,
        [order.order_id]
      ),
      pool.query(
        `SELECT id, TO_CHAR(dispatch_date, 'YYYY-MM-DD') AS dispatch_date, transport, lr_number
         FROM public.dispatch_entries
         WHERE LOWER(TRIM(invoice_number)) = LOWER($1)
         ORDER BY dispatch_date DESC, created_at DESC`,
        [rawInvoice]
      ),
    ]);

    res.json({
      found: true,
      order: {
        order_id: order.order_id,
        mo_number: order.mo_number,
        order_no: order.order_no,
        invoice_number: order.invoice_number,
        customer_name: order.customer_name,
        material_out_date: order.material_out_date,
        destination: order.destination || '',
        lot_boxes: order.lot_boxes > 0 ? order.lot_boxes : '',
        workspace: 'new',
        items: itemsRes.rows,
      },
      existingDispatches: dispRes.rows,
    });
  } catch (err) {
    next(err);
  }
};

// POST /api/dispatch/transporters/bulk (Admin)
const bulkCreateTransporters = async (req, res, next) => {
  const { transporters } = req.body;
  if (!Array.isArray(transporters) || transporters.length === 0) {
    return res.status(400).json({ error: { message: 'Transporters list is required and cannot be empty.' } });
  }
  if (transporters.length > 1000) {
    return res.status(400).json({ error: { message: 'Maximum 1000 transporters can be uploaded at once.' } });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingRes = await client.query('SELECT LOWER(TRIM(name)) AS name_lower FROM public.transporters');
    const existingNames = new Set(existingRes.rows.map((r) => r.name_lower).filter(Boolean));

    const rowErrors = [];
    const seenNames = new Set();
    const toInsert = [];
    let skippedCount = 0;

    for (let i = 0; i < transporters.length; i++) {
      const item = transporters[i] || {};
      const rowNum = Number(item.rowNumber) || i + 2;
      const name = String(item.name || '').trim();

      if (!name) {
        rowErrors.push({ row: rowNum, name: '(empty)', error: 'Transporter name is required' });
        continue;
      }
      if (name.length > 100) {
        rowErrors.push({ row: rowNum, name, error: 'Transporter name must be <= 100 characters' });
        continue;
      }

      const lower = name.toLowerCase();
      if (seenNames.has(lower)) {
        rowErrors.push({ row: rowNum, name, error: `Duplicate transporter "${name}" in sheet` });
        continue;
      }
      seenNames.add(lower);

      if (existingNames.has(lower)) {
        skippedCount += 1;
        continue;
      }

      const showOnHome = typeof item.show_on_home === 'boolean' ? item.show_on_home : false;
      toInsert.push({ name, show_on_home: showOnHome });
    }

    if (rowErrors.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: { message: `${rowErrors.length} row(s) have validation errors.` },
        rowErrors,
      });
    }

    const inserted = [];
    for (const t of toInsert) {
      const ins = await client.query(
        'INSERT INTO public.transporters (name, show_on_home) VALUES ($1, $2) RETURNING *',
        [t.name, t.show_on_home]
      );
      inserted.push(ins.rows[0]);
    }

    await client.query('COMMIT');
    res.status(201).json({
      message:
        skippedCount > 0
          ? `${inserted.length} transporter(s) added (${skippedCount} already existed, skipped)`
          : `${inserted.length} transporter(s) uploaded successfully`,
      insertedCount: inserted.length,
      skippedCount,
      transporters: inserted,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

module.exports = {
  getTransporters,
  createTransporter,
  bulkCreateTransporters,
  updateTransporter,
  deleteTransporter,
  getCustomerSuggestions,
  getPendingInvoices,
  lookupInvoice,
  getEntries,
  createEntry,
  updateEntry,
  deleteEntry,
  bulkImportEntries,
};
