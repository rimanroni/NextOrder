export interface CachedPage<T> { items: T[]; total: number }

/** Build the visible list with bounded SQL pages, optionally appending to an unchanged window. */
export async function readQueryWindow<T>(
  query: (offset: number, limit: number) => Promise<CachedPage<T>>,
  limit: number,
  previous?: CachedPage<T>,
  cancelled: () => boolean = () => false,
): Promise<CachedPage<T>> {
  const wanted = Math.max(1, Math.floor(limit));
  const items = previous ? previous.items.slice(0, wanted) : [];
  let total = previous?.total ?? Number.POSITIVE_INFINITY;
  while (items.length < wanted && items.length < total && !cancelled()) {
    const page = await query(items.length, Math.min(100, wanted - items.length));
    total = page.total;
    items.push(...page.items);
    if (!page.items.length) break;
  }
  return { items, total: Number.isFinite(total) ? total : 0 };
}
