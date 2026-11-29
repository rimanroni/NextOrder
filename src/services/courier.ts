import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { getCourierConfigs, getSetting, saveCourierConfig, setSetting } from '@/database/repositories';
import type { Order } from '@/types';

export type CourierProvider = 'steadfast' | 'pathao' | 'redx';

export interface SteadfastConfig {
  enabled: boolean;
  apiKey: string;
  secretKey: string;
}

export interface PathaoConfig {
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  username: string;
  password: string;
  storeId: string;
}

export interface RedxConfig {
  enabled: boolean;
  accessToken: string;
  defaultAreaName: string;
  defaultAreaId: string;
}

export interface CourierSettings {
  steadfast: SteadfastConfig;
  pathao: PathaoConfig;
  redx: RedxConfig;
}

export interface CourierDispatchRecord {
  provider: CourierProvider;
  consignmentId: string;
  trackingCode: string;
  status: string;
  codAmount: number;
  dispatchedAt: number;
}

export const DEFAULT_COURIER_SETTINGS: CourierSettings = {
  steadfast: { enabled: false, apiKey: '', secretKey: '' },
  pathao: { enabled: false, clientId: '', clientSecret: '', username: '', password: '', storeId: '' },
  redx: { enabled: false, accessToken: '', defaultAreaName: 'Dhaka', defaultAreaId: '1' },
};

const courierSettingsKey = (storeId: string) => `courier.settings.v1.${storeId}`;
const courierDispatchKey = (storeId: string, orderId: number) => `courier.dispatch.v1.${storeId}.${orderId}`;

export async function getCourierSettings(storeId: string): Promise<CourierSettings> {
  const saved = await getSetting<Partial<CourierSettings>>(courierSettingsKey(storeId), {});
  return {
    steadfast: { ...DEFAULT_COURIER_SETTINGS.steadfast, ...saved.steadfast },
    pathao: { ...DEFAULT_COURIER_SETTINGS.pathao, ...saved.pathao },
    redx: { ...DEFAULT_COURIER_SETTINGS.redx, ...saved.redx },
  };
}

export async function saveCourierSettings(storeId: string, next: CourierSettings): Promise<void> {
  await setSetting(courierSettingsKey(storeId), next);
  await Promise.all([
    saveCourierConfig(storeId, 'steadfast', next.steadfast.enabled, 'local'),
    saveCourierConfig(storeId, 'pathao', next.pathao.enabled, 'local'),
    saveCourierConfig(storeId, 'redx', next.redx.enabled, 'local'),
  ]);
}

export async function getEnabledCouriers(storeId: string): Promise<CourierProvider[]> {
  const [settings, configs] = await Promise.all([getCourierSettings(storeId), getCourierConfigs(storeId)]);
  const enabled: CourierProvider[] = [];
  if (settings.steadfast.enabled && settings.steadfast.apiKey && settings.steadfast.secretKey) enabled.push('steadfast');
  if (settings.pathao.enabled && settings.pathao.clientId && settings.pathao.clientSecret && settings.pathao.username && settings.pathao.password && settings.pathao.storeId) enabled.push('pathao');
  if (settings.redx.enabled && settings.redx.accessToken) enabled.push('redx');
  if (enabled.length) return enabled;
  return configs.filter((c) => c.enabled).map((c) => c.provider as CourierProvider);
}

export async function getOrderDispatch(storeId: string, orderId: number): Promise<CourierDispatchRecord | null> {
  return getSetting<CourierDispatchRecord | null>(courierDispatchKey(storeId, orderId), null);
}

async function postCourierJson(url: string, headers: Record<string, string>, body: Record<string, unknown>): Promise<any> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      url,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
      data: JSON.stringify(body),
      responseType: 'text',
      connectTimeout: 25000,
      readTimeout: 25000,
    });
    const parsed = typeof res.data === 'string' ? (() => { try { return JSON.parse(res.data); } catch { return { message: res.data }; } })() : res.data;
    if (res.status < 200 || res.status >= 300) {
      throw new Error(parsed?.message || parsed?.errors?.[0] || `Courier API returned ${res.status}`);
    }
    return parsed;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.toLowerCase().includes('fetch') || msg.toLowerCase().includes('network')) {
      throw new Error('Could not reach the courier API directly from the browser (CORS or network restriction). On the Android APK this works directly.');
    }
    throw err;
  }
  const parsed = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(parsed?.message || `Courier API returned ${response.status}`);
  }
  return parsed;
}

export interface DispatchInput {
  recipientName: string;
  recipientPhone: string;
  recipientAddress: string;
  codAmount: number;
  note?: string;
}

function normalizeBdPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length === 13) return '0' + digits.slice(3);
  return digits;
}

export async function sendOrderToCourier(
  storeId: string,
  provider: CourierProvider,
  order: Order,
  input: DispatchInput,
): Promise<CourierDispatchRecord> {
  const settings = await getCourierSettings(storeId);
  const phone = normalizeBdPhone(input.recipientPhone);
  if (!phone || phone.length < 10) throw new Error('Enter a valid recipient phone number.');
  if (!input.recipientAddress.trim()) throw new Error('Enter the recipient delivery address.');

  let record: CourierDispatchRecord;

  if (provider === 'steadfast') {
    const cfg = settings.steadfast;
    if (!cfg.apiKey.trim() || !cfg.secretKey.trim()) {
      throw new Error('Steadfast API Key and Secret Key are required. Set them in Courier Setup.');
    }
    const data = await postCourierJson(
      'https://portal.steadfast.com.bd/api/v1/create_order',
      { 'Api-Key': cfg.apiKey.trim(), 'Secret-Key': cfg.secretKey.trim() },
      {
        invoice: String(order.number || order.id).replace('#', ''),
        recipient_name: input.recipientName.trim() || 'Customer',
        recipient_phone: phone,
        recipient_address: input.recipientAddress.trim(),
        cod_amount: Math.max(0, Math.round(input.codAmount)),
        note: input.note?.trim() || order.customerNote || '',
      },
    );
    const consignment = data?.consignment;
    if (!consignment && data?.status !== 200) {
      throw new Error(data?.message || 'Steadfast did not return a consignment ID.');
    }
    record = {
      provider: 'steadfast',
      consignmentId: String(consignment?.consignment_id ?? ''),
      trackingCode: String(consignment?.tracking_code ?? consignment?.consignment_id ?? ''),
      status: String(consignment?.status ?? 'in_review'),
      codAmount: Math.max(0, Math.round(input.codAmount)),
      dispatchedAt: Date.now(),
    };
  } else if (provider === 'pathao') {
    const cfg = settings.pathao;
    if (!cfg.clientId.trim() || !cfg.clientSecret.trim() || !cfg.username.trim() || !cfg.password.trim() || !cfg.storeId.trim()) {
      throw new Error('Complete Pathao credentials (Client ID, Secret, Username, Password, Store ID) in Courier Setup.');
    }
    const tokenRes = await postCourierJson(
      'https://api-hermes.pathao.com/aladdin/api/v1/issue-token',
      {},
      {
        client_id: cfg.clientId.trim(),
        client_secret: cfg.clientSecret.trim(),
        grant_type: 'password',
        username: cfg.username.trim(),
        password: cfg.password,
      },
    );
    const accessToken = tokenRes?.access_token;
    if (!accessToken) throw new Error('Pathao authentication failed. Check your credentials.');

    const itemDesc = order.lineItems.map((i) => `${i.name} x${i.quantity}`).join(', ').slice(0, 200) || 'Parcel';
    const orderRes = await postCourierJson(
      'https://api-hermes.pathao.com/aladdin/api/v1/orders',
      { Authorization: `Bearer ${accessToken}` },
      {
        store_id: Number(cfg.storeId.trim()),
        merchant_order_id: String(order.number || order.id).replace('#', ''),
        recipient_name: input.recipientName.trim() || 'Customer',
        recipient_phone: phone,
        recipient_address: input.recipientAddress.trim(),
        delivery_type: 48,
        item_type: 2,
        special_instruction: input.note?.trim() || order.customerNote || '',
        item_quantity: Math.max(1, order.lineItems.reduce((s, i) => s + i.quantity, 0)),
        item_weight: 0.5,
        amount_to_collect: Math.max(0, Math.round(input.codAmount)),
        item_description: itemDesc,
      },
    );
    const d = orderRes?.data ?? orderRes;
    record = {
      provider: 'pathao',
      consignmentId: String(d?.consignment_id ?? ''),
      trackingCode: String(d?.consignment_id ?? d?.merchant_order_id ?? ''),
      status: String(d?.order_status ?? 'Pending'),
      codAmount: Math.max(0, Math.round(input.codAmount)),
      dispatchedAt: Date.now(),
    };
  } else {
    const cfg = settings.redx;
    if (!cfg.accessToken.trim()) {
      throw new Error('RedX API Access Token is required. Set it in Courier Setup.');
    }
    const data = await postCourierJson(
      'https://openapi.redx.com.bd/v1.0.0-beta/parcel',
      { 'API-ACCESS-TOKEN': `Bearer ${cfg.accessToken.trim()}` },
      {
        customer_name: input.recipientName.trim() || 'Customer',
        customer_phone: phone,
        delivery_area: cfg.defaultAreaName.trim() || 'Dhaka',
        delivery_area_id: Number(cfg.defaultAreaId.trim()) || 1,
        customer_address: input.recipientAddress.trim(),
        merchant_invoice_id: String(order.number || order.id).replace('#', ''),
        cash_collection_amount: Math.max(0, Math.round(input.codAmount)),
        parcel_weight: 500,
        instruction: input.note?.trim() || order.customerNote || '',
      },
    );
    record = {
      provider: 'redx',
      consignmentId: String(data?.tracking_id ?? ''),
      trackingCode: String(data?.tracking_id ?? ''),
      status: 'pickup-pending',
      codAmount: Math.max(0, Math.round(input.codAmount)),
      dispatchedAt: Date.now(),
    };
  }

  await setSetting(courierDispatchKey(storeId, order.id), record);
  return record;
}
