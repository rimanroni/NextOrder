import { Capacitor } from '@capacitor/core';
import { Network } from '@capacitor/network';

export async function isOnline(): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    try { return (await Network.getStatus()).connected; } catch { /* Requests remain authoritative. */ }
  }
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}
export type NetworkKind = 'wifi' | 'cellular' | 'ethernet' | 'none' | 'unknown';
export async function networkKind(): Promise<NetworkKind> {
  if (!(await isOnline())) return 'none';
  if (Capacitor.isNativePlatform()) {
    try {
      const type = (await Network.getStatus()).connectionType;
      return type === 'wifi' || type === 'cellular' ? type : 'unknown';
    } catch { return 'unknown'; }
  }
  return 'unknown';
}
