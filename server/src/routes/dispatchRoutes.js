const express = require('express');
const router = express.Router();
const {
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
} = require('../controllers/dispatchController');
const { requireCapability } = require('../middleware/auth');

router.get('/transporters', requireCapability('dispatch_view', 'dispatch_entry', 'dispatch_delete'), getTransporters);
router.post('/transporters/bulk', requireCapability('dispatch_delete'), bulkCreateTransporters);
router.post('/transporters', requireCapability('dispatch_delete'), createTransporter);
router.put('/transporters/:id', requireCapability('dispatch_delete'), updateTransporter);
router.delete('/transporters/:id', requireCapability('dispatch_delete'), deleteTransporter);

router.get('/customers-suggest', requireCapability('dispatch_view', 'dispatch_entry', 'dispatch_delete'), getCustomerSuggestions);
router.get('/pending-invoices', requireCapability('dispatch_view', 'dispatch_entry', 'dispatch_delete'), getPendingInvoices);
router.get('/lookup-invoice', requireCapability('dispatch_view', 'dispatch_entry', 'dispatch_delete'), lookupInvoice);

router.get('/entries', requireCapability('dispatch_view', 'dispatch_entry', 'dispatch_delete'), getEntries);
router.post('/entries', requireCapability('dispatch_entry', 'dispatch_delete'), createEntry);
router.post('/entries/bulk', requireCapability('dispatch_entry', 'dispatch_delete'), bulkImportEntries);
router.put('/entries/:id', requireCapability('dispatch_entry', 'dispatch_delete'), updateEntry);
router.delete('/entries/:id', requireCapability('dispatch_delete'), deleteEntry);

module.exports = router;
