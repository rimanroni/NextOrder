import { colors } from '@/theme/tokens';

export interface StatusStyle {
  label: string;
  color: string;
  bg: string;
}

const MAP: Record<string, StatusStyle> = {
  pending: { label: 'Pending', color: colors.warning, bg: colors.warningBg },
  'on-hold': { label: 'On Hold', color: colors.violet, bg: colors.violetBg },
  processing: { label: 'Processing', color: colors.info, bg: colors.infoBg },
  completed: { label: 'Completed', color: colors.success, bg: colors.successBg },
  cancelled: { label: 'Cancelled', color: colors.danger, bg: colors.dangerBg },
  refunded: { label: 'Refunded', color: colors.muted, bg: colors.divider },
  failed: { label: 'Failed', color: colors.danger, bg: colors.dangerBg },
  trash: { label: 'Trash', color: colors.muted, bg: colors.divider },
  draft: { label: 'Draft', color: colors.muted, bg: colors.divider },
};

export function statusStyle(status: string): StatusStyle {
  return MAP[status?.toLowerCase()] ?? { label: titleCase(status || 'Unknown'), color: colors.info, bg: colors.infoBg };
}

export function titleCase(value: string): string {
  return value
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function stockStyle(status: string, quantity: number | null): StatusStyle {
  if (status === 'outofstock' || quantity === 0) {
    return { label: 'Out of stock', color: colors.danger, bg: colors.dangerBg };
  }
  if (quantity !== null && quantity <= 5) {
    return { label: `Low · ${quantity} left`, color: colors.warning, bg: colors.warningBg };
  }
  return { label: quantity !== null ? `In stock · ${quantity}` : 'In stock', color: colors.success, bg: colors.successBg };
}
