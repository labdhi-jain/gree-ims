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
    if (!name) {
      return res.status(400).json({ error: { message: 'Transporter name is required.' } });
    }
    const existing = await pool.query('SELECT id FROM public.transporters WHERE LOWER(name) = LOWER($1)', [name]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ error: { message: 'Transporter already exists.' } });
    }
    const result = await pool.query(
      'INSERT INTO public.transporters (name) VALUES ($1) RETURNING *',
      [name]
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
    const { name, is_active } = req.body;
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

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        'UPDATE public.transporters SET name = $1, is_active = $2 WHERE id = $3 RETURNING *',
        [nextName, nextActive, id]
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

// GET /api/dispatch/customers-suggest
const getCustomerSuggestions = async (req, res, next) => {
  try {
    const result = await pool.query(`
      SELECT DISTINCT ON (LOWER(TRIM(name))) TRIM(name) AS customer_name
      FROM (
        SELECT customer_name AS name FROM public.customers WHERE customer_name IS NOT NULL AND TRIM(customer_name) != ''
        UNION ALL
        SELECT customer_name AS name FROM public.dispatch_entries WHERE customer_name IS NOT NULL AND TRIM(customer_name) != ''
      ) combined
      ORDER BY LOWER(TRIM(name)), TRIM(name)
    `);
    res.json(result.rows.map((r) => r.customer_name));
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

    res.json({
      data: rowsRes.rows,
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

    let parsedWeight = null;
    if (weight !== undefined && weight !== null && String(weight).trim() !== '') {
      parsedWeight = Number(weight);
      if (!Number.isFinite(parsedWeight) || parsedWeight < 0) {
        return res.status(400).json({ error: { message: 'Weight must be a valid non-negative number.' } });
      }
    }

    let parsedLot = null;
    if (lot_boxes !== undefined && lot_boxes !== null && String(lot_boxes).trim() !== '') {
      parsedLot = Number(lot_boxes);
      if (!Number.isInteger(parsedLot) || parsedLot < 0) {
        return res.status(400).json({ error: { message: 'Lot / Boxes must be a whole number >= 0.' } });
      }
    }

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

    let parsedWeight = null;
    if (weight !== undefined && weight !== null && String(weight).trim() !== '') {
      parsedWeight = Number(weight);
      if (!Number.isFinite(parsedWeight) || parsedWeight < 0) {
        return res.status(400).json({ error: { message: 'Weight must be a valid non-negative number.' } });
      }
    }

    let parsedLot = null;
    if (lot_boxes !== undefined && lot_boxes !== null && String(lot_boxes).trim() !== '') {
      parsedLot = Number(lot_boxes);
      if (!Number.isInteger(parsedLot) || parsedLot < 0) {
        return res.status(400).json({ error: { message: 'Lot / Boxes must be a whole number >= 0.' } });
      }
    }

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

module.exports = {
  getTransporters,
  createTransporter,
  updateTransporter,
  deleteTransporter,
  getCustomerSuggestions,
  getEntries,
  createEntry,
  updateEntry,
  deleteEntry,
  bulkImportEntries,
};
