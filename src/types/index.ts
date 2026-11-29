export type SyncStatus = 'synced' | 'pending' | 'failed';

export interface Store {
  id: string;
  siteUrl: string;
  name: string;
  description?: string;
  currency: string;
  currencySymbol: string;
  locale?: string;
  avatarUrl?: string;
  authType: 'app_password' | 'basic' | 'guided';
  username?: string;
  bridgeSecret: string;
  pushEnabled: boolean;
  isActive: boolean;
  wcVersion?: string;
  createdAt: number;
  lastSyncOrders: number | null;
  lastSyncProducts: number | null;
  lastSyncCustomers: number | null;
}

export interface OrderLineItem {
  id: number;
  name: string;
  productId?: number;
  variationId?: number;
  sku?: string;
  quantity: number;
  price: string;
  subtotal: string;
  total: string;
  image?: string;
  metaData?: { key: string; value: string }[];
}

export interface OrderAddress {
  firstName: string;
  lastName: string;
  company?: string;
  address1: string;
  address2?: string;
  city: string;
  state?: string;
  postcode?: string;
  country: string;
  phone?: string;
  email?: string;
}

export interface OrderNote {
  id: number;
  orderId: number;
  author: string;
  authorEmail?: string;
  content: string;
  dateCreated: number;
  isLocal: boolean;
}

export interface Order {
  storeId: string;
  id: number;
  number: string;
  status: string;
  dateCreated: number;
  dateModified: number;
  currency: string;
  currencySymbol: string;
  total: string;
  subtotal: string;
  shippingTotal: string;
  discountTotal: string;
  taxTotal: string;
  paymentMethod: string;
  paymentMethodTitle: string;
  paymentStatus: string;
  customerId: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  billing: OrderAddress;
  shipping: OrderAddress;
  customerNote: string;
  lineItems: OrderLineItem[];
  shippingLines: { methodTitle: string; total: string }[];

  /** Extra WooCommerce order fields kept so no order data is lost. */
  orderKey?: string;
  parentId?: number;
  version?: string;
  createdVia?: string;
  datePaid?: number | null;
  dateCompleted?: number | null;
  pricesIncludeTax?: boolean;
  shippingTax?: string;
  cartTax?: string;
  feeLines?: any[];
  couponLines?: any[];
  taxLines?: any[];
  refunds?: any[];
  metaData?: { key: string; value: any }[];
  links?: Record<string, any>;
  customerIpAddress?: string;
  customerUserAgent?: string;
  /** The complete order object exactly as returned by the WooCommerce REST API. */
  raw?: Record<string, any>;

  statusLabel?: string;
  syncStatus: SyncStatus;
  syncedAt: number;
}

export interface ProductImage {
  id: number;
  src: string;
  alt?: string;
}

export interface ProductVariation {
  id: number;
  attributes: { name: string; option: string }[];
  price: string;
  sku?: string;
  stockStatus: string;
  stockQuantity: number | null;
}

export interface Product {
  storeId: string;
  id: number;
  name: string;
  slug: string;
  sku: string;
  status: string;
  description: string;
  shortDescription: string;
  price: string;
  regularPrice: string;
  salePrice: string;
  stockStatus: string;
  stockQuantity: number | null;
  manageStock: boolean;
  categories: { id: number; name: string; slug: string }[];
  images: ProductImage[];
  variations: ProductVariation[];
  totalSales: number;
  syncStatus: SyncStatus;
  syncedAt: number;
}

export interface Customer {
  storeId: string;
  id: number;
  name: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  role?: string;
  email: string;
  phone: string;
  avatarUrl?: string;
  billing: OrderAddress;
  shipping: OrderAddress;
  ordersCount: number;
  totalSpent: string;
  dateRegistered: number;
  dateModified?: number;
  locale?: string;
  metaData?: { key: string; value: any }[];
  links?: Record<string, any>;
  /** Complete customer object exactly as returned by the WooCommerce REST API. */
  raw?: Record<string, any>;
  syncedAt: number;
}

export interface Category {
  storeId: string;
  id: number;
  name: string;
  slug: string;
  parentId: number;
  count: number;
  syncedAt: number;
}

export type PendingOpAction =
  | 'update_order_status'
  | 'add_order_note'
  | 'update_product_stock'
  | 'update_product_price'
  | 'update_product';

export interface PendingOp {
  id: string;
  storeId: string;
  resource: 'order' | 'product';
  resourceId: number;
  action: PendingOpAction;
  payload: Record<string, unknown>;
  status: 'pending' | 'processing' | 'failed' | 'success';
  attempts: number;
  lastError?: string;
  createdAt: number;
  updatedAt: number;
}

export interface NotificationRecord {
  id: string;
  storeId: string;
  title: string;
  body: string;
  type: 'new_order' | 'status_change' | 'sync' | 'connection' | 'reminder';
  orderId?: number;
  read: boolean;
  createdAt: number;
}

export interface AnalyticsPoint {
  label: string;
  value: number;
}

export interface AnalyticsSnapshot {
  storeId: string;
  period: string;
  totalSales: number;
  netSales: number;
  totalOrders: number;
  averageOrderValue: number;
  productsSold: number;
  pendingOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  points: AnalyticsPoint[];
  topProducts: { name: string; quantity: number; revenue: number }[];
  basedOnCache: boolean;
  computedAt: number;
}

export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface OrderTag {
  storeId: string;
  orderId: number;
  tag: string;
}

export type OrderWorkflowTag = 'Urgent' | 'Call first' | 'Payment verification' | 'Packing' | 'Special handling';

export const ORDER_STATUSES = [
  'all',
  'pending',
  'processing',
  'on-hold',
  'completed',
  'cancelled',
  'refunded',
  'failed',
] as const;

export const WORKFLOW_TAGS: OrderWorkflowTag[] = [
  'Urgent',
  'Call first',
  'Payment verification',
  'Packing',
  'Special handling',
];
