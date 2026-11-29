import type { Order } from '@/types';
import { formatDateTime, formatMoney } from '@/utils/format';
import { titleCase } from '@/utils/status';

function escapeCsv(value: unknown): string {
  const text = String(value ?? '');
  // Quoting alone does not stop spreadsheet programs from evaluating imported formulas.
  // Prefix before any leading whitespace so the marker cannot become the first cell character.
  const formulaLike = /^[\s\u0000-\u001f]*[=+\-@]/.test(text) || /^\s*[\t\r\n]/.test(text);
  const safe = formulaLike ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function buildOrdersCsv(orders: Order[]): string {
  const header = ['Order', 'Date', 'Customer', 'Phone', 'Email', 'Status', 'Payment', 'Items', 'Total'];
  const rows = orders.map((o) => [
    o.number,
    formatDateTime(o.dateCreated),
    o.customerName,
    o.customerPhone,
    o.customerEmail,
    titleCase(o.status),
    o.paymentMethodTitle,
    o.lineItems.map((li) => `${li.name} x${li.quantity}`).join('; '),
    formatMoney(o.total, o.currencySymbol),
  ]);
  return [header, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n');
}

export function orderSummaryText(order: Order): string {
  const lines = [
    `Order ${order.number}`,
    `Status: ${titleCase(order.status)}`,
    `Customer: ${order.customerName}`,
    `Phone: ${order.customerPhone || '-'}`,
    `Date: ${formatDateTime(order.dateCreated)}`,
    '',
    ...order.lineItems.map((li) => `${li.quantity} x ${li.name} — ${formatMoney(li.total, order.currencySymbol)}`),
    '',
    `Subtotal: ${formatMoney(order.subtotal, order.currencySymbol)}`,
    `Shipping: ${formatMoney(order.shippingTotal, order.currencySymbol)}`,
    `Discount: ${formatMoney(order.discountTotal, order.currencySymbol)}`,
    `Total: ${formatMoney(order.total, order.currencySymbol)}`,
    `Payment: ${order.paymentMethodTitle || '-'}`,
  ];
  return lines.join('\n');
}
