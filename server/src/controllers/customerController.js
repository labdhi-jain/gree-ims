const pool = require('../config/db');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^\d{7,15}$/;

// POST /api/customers
const createCustomer = async (req, res, next) => {
  try {
    const { customer_name, address, phone, email } = req.body;

    if (!customer_name || !customer_name.trim()) {
      return res.status(400).json({ error: 'customer_name is required' });
    }

    if (email && !EMAIL_REGEX.test(email.trim())) {
      return res.status(400).json({ error: 'Invalid email format' });
    }

    if (phone && !PHONE_REGEX.test(phone.trim())) {
      return res.status(400).json({ error: 'Phone must be 7-15 digits' });
    }

    const created_by = req.user ? req.user.id : null;

    const result = await pool.query(
      `INSERT INTO customers (customer_name, address, phone, email, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        customer_name.trim(),
        address?.trim() || null,
        phone?.trim() || null,
        email?.trim() || null,
        created_by,
      ]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

// GET /api/customers
const getAllCustomers = async (req, res, next) => {
  try {
    const { search } = req.query;
    const params = [];
    let conditions = [];

    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      conditions.push(`(c.customer_name ILIKE $${idx} OR c.email ILIKE $${idx} OR c.phone ILIKE $${idx})`);
    }

    let query = `SELECT c.*, u.name as created_by_name FROM customers c LEFT JOIN users u ON c.created_by = u.id`;
    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }
    query += ' ORDER BY c.created_at DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    next(err);
  }
};

// GET /api/customers/:id
const getCustomerById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `SELECT c.*, u.name as created_by_name FROM customers c LEFT JOIN users u ON c.created_by = u.id WHERE c.id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

// PUT /api/customers/:id
const updateCustomer = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { customer_name, address, phone, email } = req.body;

    if (customer_name !== undefined && !customer_name.trim()) {
      return res.status(400).json({ error: 'customer_name is required' });
    }

    if (email && !EMAIL_REGEX.test(email.trim())) {
      return res.status(400).json({ error: 'Invalid email format' });
    }

    if (phone && !PHONE_REGEX.test(phone.trim())) {
      return res.status(400).json({ error: 'Phone must be 7-15 digits' });
    }

    const result = await pool.query(
      `UPDATE customers
       SET customer_name = COALESCE($1, customer_name),
           address = COALESCE($2, address),
           phone = COALESCE($3, phone),
           email = COALESCE($4, email)
       WHERE id = $5
       RETURNING *`,
      [
        customer_name?.trim(),
        address?.trim(),
        phone?.trim(),
        email?.trim(),
        id,
      ]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    res.json(result.rows[0]);
  } catch (err) {
    next(err);
  }
};

// DELETE /api/customers/:id
const deleteCustomer = async (req, res, next) => {
  try {
    const { id } = req.params;

    const customer = await pool.query('SELECT id FROM customers WHERE id = $1', [id]);
    if (customer.rows.length === 0) {
      return res.status(404).json({ error: 'Customer not found' });
    }

    const orders = await pool.query(
      'SELECT id FROM orders WHERE customer_id = $1 LIMIT 1',
      [id]
    );
    if (orders.rows.length > 0) {
      return res.status(400).json({ error: 'Cannot delete customer with associated orders' });
    }

    await pool.query('DELETE FROM customers WHERE id = $1', [id]);

    res.json({ message: 'Customer deleted' });
  } catch (err) {
    next(err);
  }
};

// POST /api/customers/bulk
const bulkCreateCustomers = async (req, res, next) => {
  const { customers } = req.body;
  if (!Array.isArray(customers) || customers.length === 0) {
    return res.status(400).json({ error: 'customers array is required and cannot be empty' });
  }
  if (customers.length > 1000) {
    return res.status(400).json({ error: 'Maximum 1000 customers can be uploaded at once' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existingRes = await client.query('SELECT LOWER(TRIM(customer_name)) AS name_lower FROM customers');
    const existingNames = new Set(existingRes.rows.filter((r) => r.name_lower).map((r) => r.name_lower));

    const rowErrors = [];
    const seenNames = new Set();
    const normalizedRows = [];

    for (let i = 0; i < customers.length; i++) {
      const item = customers[i] || {};
      const rowNum = Number(item.rowNumber) || i + 2;
      const errs = [];

      const customerName = String(item.customer_name || '').trim();
      const phone = item.phone !== undefined && item.phone !== null ? String(item.phone).trim() : '';
      const email = item.email !== undefined && item.email !== null ? String(item.email).trim() : '';
      const address = item.address !== undefined && item.address !== null ? String(item.address).trim() : '';

      if (!customerName) {
        errs.push('Customer Name is required');
      } else {
        const lower = customerName.toLowerCase();
        if (existingNames.has(lower)) {
          errs.push(`Customer "${customerName}" already exists`);
        } else if (seenNames.has(lower)) {
          errs.push(`Duplicate Customer Name "${customerName}" in sheet`);
        } else {
          seenNames.add(lower);
        }
      }

      if (email && !EMAIL_REGEX.test(email)) {
        errs.push('Invalid email format');
      }
      if (phone && !PHONE_REGEX.test(phone)) {
        errs.push('Phone must be 7-15 digits');
      }

      if (errs.length > 0) {
        rowErrors.push({ row: rowNum, customer_name: customerName || '(empty)', error: errs.join('; ') });
      } else {
        normalizedRows.push({
          customer_name: customerName,
          phone: phone || null,
          email: email || null,
          address: address || null,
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

    const createdBy = req.user ? req.user.id : null;
    const inserted = [];
    for (const r of normalizedRows) {
      const ins = await client.query(
        `INSERT INTO customers (customer_name, address, phone, email, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [r.customer_name, r.address, r.phone, r.email, createdBy]
      );
      inserted.push(ins.rows[0]);
    }

    await client.query('COMMIT');
    res.status(201).json({
      message: `${inserted.length} customer(s) uploaded successfully`,
      count: inserted.length,
      customers: inserted,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

module.exports = {
  createCustomer,
  bulkCreateCustomers,
  getAllCustomers,
  getCustomerById,
  updateCustomer,
  deleteCustomer,
};
