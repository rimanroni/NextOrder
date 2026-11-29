export async function openBrowserAsync(url: string): Promise<{ type: string }> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('Unsupported website address.');
  window.open(parsed.href, '_blank', 'noopener,noreferrer');
  return { type: 'opened' };
}

