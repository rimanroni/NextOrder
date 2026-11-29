export interface UrlValidation {
  ok: boolean;
  url?: string;
  error?: string;
}

/** Validate and normalize a WooCommerce site URL. Never allow plaintext HTTP for real credentials. */
export function validateSiteUrl(input: string): UrlValidation {
  const raw = input.trim();
  if (!raw) return { ok: false, error: 'Website URL is required.' };

  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) candidate = `https://${candidate}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: 'Enter a valid website URL, e.g. https://yourstore.com' };
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { ok: false, error: 'Only http:// or https:// URLs are supported.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'HTTPS is required to protect your credentials. Use https://…' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Do not include credentials inside the URL.' };
  }
  if (!parsed.hostname.includes('.') && !isLocalHost(parsed.hostname)) {
    return { ok: false, error: 'Enter a full domain name.' };
  }

  return { ok: true, url: `${parsed.origin}${parsed.pathname.replace(/\/$/, '')}` };
}

function isLocalHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '10.0.2.2';
}

export function apiBase(siteUrl: string): string {
  return `${siteUrl.replace(/\/$/, '')}/wp-json/wc/v3`;
}

export function wpBase(siteUrl: string): string {
  return `${siteUrl.replace(/\/$/, '')}/wp-json/wp/v2`;
}

export function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 8) return '••••••••';
  return `${secret.slice(0, 3)}••••••••${secret.slice(-3)}`;
}
