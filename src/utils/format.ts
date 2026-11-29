export function formatMoney(amount: string | number, symbol = '৳'): string {
  const n = Number(amount || 0);
  if (!Number.isFinite(n)) return `${symbol}0`;
  const formatted = n.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${symbol}${formatted}`;
}

export function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateTime(ts: number): string {
  return `${formatDate(ts)}, ${formatTime(ts)}`;
}

export function relativeTime(ts: number | null): string {
  if (!ts) return 'Never synced';
  const diff = Date.now() - ts;
  if (diff < 0) return 'Just now';
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(ts);
}

export function lastSyncLabel(ts: number | null, offline: boolean): string {
  if (offline) return `Offline · cached ${relativeTime(ts).toLowerCase()}`;
  return `Synced ${relativeTime(ts).toLowerCase()}`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function compactNumber(n: number): string {
  if (n >= 100000) return `${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

/** Normalize Bangladesh phone numbers to a comparable set of digits. */
export function normalizePhone(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('880')) digits = digits.slice(3);
  if (digits.startsWith('0')) digits = digits.slice(1);
  return digits.slice(-10);
}

/** Build a wa.me link. Local BD numbers get 880; numbers with a country code are kept as-is. */
export function whatsappUrl(phone: string): string | null {
  let digits = (phone || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0')) {
    digits = `880${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith('1')) {
    digits = `880${digits}`;
  }
  return `https://wa.me/${digits}`;
}

export function wcDateToMs(value: string, assumeUtc = false): number {
  if (!value) return Date.now();
  const input = assumeUtc && !/(Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value + 'Z' : value;
  const parsed = Date.parse(input);
  return Number.isFinite(parsed) ? parsed : Date.now();
}
