import test from 'node:test';
import assert from 'node:assert/strict';
import { readQueryWindow } from '../src/hooks/queryWindow';

test('visible order windows use offsets beyond the database 100-row page limit', async () => {
  const data = Array.from({ length: 151 }, (_, index) => ({ id: 151 - index }));
  const calls: [number, number][] = [];
  const result = await readQueryWindow(async (offset, limit) => {
    calls.push([offset, limit]);
    return { items: data.slice(offset, offset + Math.min(limit, 100)), total: data.length };
  }, 150);
  assert.deepEqual(calls, [[0, 100], [100, 50]]);
  assert.equal(result.items.length, 150);
  assert.equal(new Set(result.items.map((item) => item.id)).size, 150);
  assert.equal(result.total, 151);
});

test('load more appends only the missing page of an unchanged cached window', async () => {
  const items = Array.from({ length: 75 }, (_, index) => index);
  const calls: [number, number][] = [];
  const result = await readQueryWindow(async (offset, limit) => {
    calls.push([offset, limit]);
    return { items: items.slice(offset, offset + limit), total: items.length };
  }, 50, { items: items.slice(0, 25), total: items.length });
  assert.deepEqual(calls, [[25, 25]]);
  assert.deepEqual(result.items, items.slice(0, 50));
});

test('an invalidated query stops loading further pages and an empty page cannot loop', async () => {
  let calls = 0;
  let cancelled = false;
  await readQueryWindow(async () => {
    calls++;
    cancelled = true;
    return { items: Array.from({ length: 100 }, (_, index) => index), total: 1000 };
  }, 300, undefined, () => cancelled);
  assert.equal(calls, 1);
  const empty = await readQueryWindow(async () => ({ items: [], total: 1000 }), 300);
  assert.deepEqual(empty.items, []);
});
