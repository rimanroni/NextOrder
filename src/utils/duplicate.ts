import type { Order } from '@/types';
import { normalizePhone } from './format';

export interface DuplicateWarning {
  matches: number[];
  reasons: string[];
}

/**
 * Heuristic duplicate / repeat detection for landing-page sellers.
 * Never cancels or mutates orders — surfaces a warning only.
 */
export function detectDuplicate(order: Order, recent: Order[]): DuplicateWarning | null {
  const reasons: string[] = [];
  const matches = new Set<number>();
  const day = 24 * 60 * 60 * 1000;
  const windowStart = order.dateCreated - day;

  const phone = normalizePhone(order.customerPhone);
  const email = order.customerEmail.trim().toLowerCase();
  const name = order.customerName.trim().toLowerCase();

  for (const other of recent) {
    if (other.id === order.id) continue;
    if (other.dateCreated < windowStart || other.dateCreated > order.dateCreated + day) continue;

    let score = 0;
    const otherPhone = normalizePhone(other.customerPhone);
    if (phone && phone === otherPhone) {
      score += 3;
      reasons.push('Same phone used within 24h');
    }
    if (email && other.customerEmail.trim().toLowerCase() === email) {
      score += 2;
      reasons.push('Same email address');
    }
    if (name && other.customerName.trim().toLowerCase() === name) {
      score += 1;
      reasons.push('Same customer name');
    }
    const sameLines = order.lineItems.some((li) =>
      other.lineItems.some((oli) => oli.productId && oli.productId === li.productId && oli.quantity === li.quantity),
    );
    if (sameLines) {
      score += 1;
      reasons.push('Same product and quantity');
    }
    if (score >= 3) matches.add(other.id);
  }

  if (matches.size === 0) return null;
  return { matches: [...matches].slice(0, 5), reasons: [...new Set(reasons)] };
}

export function repeatCustomerInfo(email: string, phone: string, all: Order[]): { count: number; spent: number } {
  const e = email.trim().toLowerCase();
  const p = normalizePhone(phone);
  let count = 0;
  let spent = 0;
  for (const o of all) {
    const sameEmail = e && o.customerEmail.trim().toLowerCase() === e;
    const samePhone = p && normalizePhone(o.customerPhone) === p;
    if (sameEmail || samePhone) {
      count += 1;
      spent += Number(o.total || 0);
    }
  }
  return { count, spent };
}
