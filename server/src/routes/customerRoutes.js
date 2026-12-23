const express = require('express');
const router = express.Router();
const {
  createCustomer,
  bulkCreateCustomers,
  getAllCustomers,
  getCustomerById,
  updateCustomer,
  deleteCustomer,
} = require('../controllers/customerController');

router.post('/', createCustomer);
router.post('/bulk', bulkCreateCustomers);
router.get('/', getAllCustomers);
router.get('/:id', getCustomerById);
router.put('/:id', updateCustomer);
router.delete('/:id', deleteCustomer);

module.exports = router;
