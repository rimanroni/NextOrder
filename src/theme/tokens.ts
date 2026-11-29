/**
 * NextOrder design tokens — derived from the approved ShopFlow reference.
 * Keep every screen on these values so the visual language never drifts.
 */

export const colors = {
  primary: '#29A9E8',
  primaryDark: '#1B75C2',
  secondary: '#57C7F5',
  sky: '#D5F8FF',
  background: '#EAF8FF',
  card: '#DDF4FF',
  ice: '#B7F3FE',
  panel: '#EEF9FF',
  text: '#172B3A',
  textStrong: '#0A0B10',
  muted: '#718797',
  mutedLight: '#9BB2C0',
  white: '#FFFFFF',

  success: '#1E9E63',
  successBg: '#D7F5E6',
  warning: '#D9890A',
  warningBg: '#FFF0D2',
  danger: '#E25050',
  dangerBg: '#FFE0E0',
  info: '#2F86D6',
  infoBg: '#DCEEFF',
  violet: '#8364D6',
  violetBg: '#EEE8FF',

  lavender: '#E5EEFF',
  pink: '#FFDFFC',
  cyanBlock: '#DFF5FF',

  border: '#DDEEF8',
  divider: '#E3F2FA',
  offline: '#BAA880',
} as const;

export const radius = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 28,
  pill: 999,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const typography = {
  h1: { fontSize: 24, fontWeight: '800' as const, letterSpacing: -0.8, lineHeight: 30 },
  h2: { fontSize: 20, fontWeight: '800' as const, letterSpacing: -0.5, lineHeight: 26 },
  h3: { fontSize: 16, fontWeight: '800' as const, letterSpacing: -0.3, lineHeight: 22 },
  body: { fontSize: 14, fontWeight: '500' as const, lineHeight: 20 },
  label: { fontSize: 12, fontWeight: '700' as const, lineHeight: 16 },
  caption: { fontSize: 11, fontWeight: '600' as const, lineHeight: 15 },
  tiny: { fontSize: 10, fontWeight: '700' as const, lineHeight: 13 },
  amount: { fontSize: 22, fontWeight: '800' as const, letterSpacing: -0.8, lineHeight: 28 },
} as const;

export const gradients = {
  primary: [colors.secondary, colors.primary] as const,
  primaryWide: [colors.sky, colors.primary, colors.primaryDark] as const,
  screen: [colors.panel, colors.ice, colors.background] as const,
  brand: ['#58C0C7', '#2296C4'] as const,
  iconBlue: ['#8FD9FA', '#3AAEE6'] as const,
  iconGreen: ['#A9EBC8', '#43BE88'] as const,
  iconAmber: ['#FFE0A8', '#F5B34D'] as const,
  iconViolet: ['#B7A7F4', '#8364D6'] as const,
  iconPink: ['#FFC9DE', '#F58CB4'] as const,
  iconCyan: ['#B7EEFC', '#4FC5EF'] as const,
  iconRed: ['#FFC8C8', '#EA6A6A'] as const,
} as const;

export const FONT = {
  regular: 'Poppins_400Regular',
  medium: 'Poppins_500Medium',
  semibold: 'Poppins_600SemiBold',
  bold: 'Poppins_700Bold',
  extraBold: 'Poppins_800ExtraBold',
} as const;

export const layout = {
  screenPadding: 20,
  navHeight: 78,
  navBottom: 14,
  cardGap: 12,
  tabBarRadius: 24,
} as const;
