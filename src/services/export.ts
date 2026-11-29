import { Capacitor } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { Order } from '@/types';
import { buildOrdersCsv } from './exportShared';
export { buildOrdersCsv, orderSummaryText } from './exportShared';

export async function shareOrdersCsv(orders: Order[], name = 'nextorder-orders.csv'): Promise<boolean> {
  try {
    const csv = '\uFEFF' + buildOrdersCsv(orders);
    const filename = name.replace(/[^a-zA-Z0-9._-]/g, '_');
    if (Capacitor.isNativePlatform()) {
      const file = await Filesystem.writeFile({
        path: filename, data: csv, directory: Directory.Cache, encoding: Encoding.UTF8,
      });
      if (!(await Share.canShare()).value) return false;
      await Share.share({ title: 'Export orders', files: [file.uri], dialogTitle: 'Export orders' });
      return true;
    }
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const anchor = document.createElement('a');
    anchor.href = url; anchor.download = filename; anchor.style.display = 'none';
    document.body.appendChild(anchor); anchor.click(); anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch { return false; }
}
export async function copyText(text: string): Promise<void> {
  if (Capacitor.isNativePlatform()) await Clipboard.write({ string: text });
  else await navigator.clipboard.writeText(text);
}
