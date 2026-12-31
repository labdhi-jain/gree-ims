import { fmtDate } from './date';

export const IMS_CAPABILITIES = [
  'dashboard',
  'products',
  'categories',
  'customers',
  'material_in',
  'movements',
  'material_out',
  'reports',
  'user_management',
  'role_management',
  'unit_management',
];

export const DISPATCH_CAPABILITIES = [
  'dispatch_view',
  'dispatch_entry',
  'dispatch_delete',
];

export const hasImsAccess = (user) => {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const caps = user.capabilities || [];
  return caps.some((c) => IMS_CAPABILITIES.includes(c));
};

export const hasDispatchAccess = (user) => {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const caps = user.capabilities || [];
  return caps.some((c) => DISPATCH_CAPABILITIES.includes(c));
};

export const canDispatchEdit = (user) => {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const caps = user.capabilities || [];
  return caps.includes('dispatch_entry') || caps.includes('dispatch_delete');
};

export const canDispatchDelete = (user) => {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const caps = user.capabilities || [];
  return caps.includes('dispatch_delete');
};

export const formatWhatsappMessage = (entry) => {
  const invoice = entry.invoice_number || '';
  const dateStr = entry.dispatch_date ? fmtDate(entry.dispatch_date) : '';
  const transport = entry.transport || '';
  const lr = entry.lr_number || '';
  return `Dear Customer,\n\nInvoice : *${invoice}*\nDate : *${dateStr}*\nTransport : *${transport}*\nLR Number : *${lr}*`;
};
