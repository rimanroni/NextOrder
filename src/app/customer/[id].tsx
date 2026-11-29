import React, { useCallback, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  AtSign, Braces, Building2, CalendarDays, Copy, Globe, Mail, MapPin,
  MessageCircle, Phone, ShoppingBag, User, type LucideIcon,
} from 'lucide-react-native';
import {
  Button, Card, IconBadge, LoadingState, RawJsonSheet, TopBar, type IconTone,
} from '@/components';
import { useApp } from '@/context/AppContext';
import { getCustomer, getOrdersByCustomer } from '@/database/repositories';
import { useSafeBack } from '@/hooks/useSafeBack';
import { copyText } from '@/services/export';
import type { Customer, Order, OrderAddress } from '@/types';
import { colors, FONT, gradients, radius, shadows, spacing, typography } from '@/theme';
import { formatDate, formatMoney, initials, whatsappUrl } from '@/utils/format';
import { titleCase } from '@/utils/status';
import { LinearGradient } from 'expo-linear-gradient';

export default function CustomerDetailScreen() {
  const router = useRouter();
  const safeBack = useSafeBack('/customers');
  const params = useLocalSearchParams<{ id: string }>();
  const { activeStore } = useApp();
  const customerId = Number(params.id);

  const [customer, setCustomer] = useState<Customer | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [showRaw, setShowRaw] = useState(false);

  const load = useCallback(async () => {
    if (!activeStore || !Number.isFinite(customerId)) { setLoading(false); return; }
    const found = await getCustomer(activeStore.id, customerId);
    const history = await getOrdersByCustomer(activeStore.id, customerId, {
      email: found?.email,
      phone: found?.phone,
      name: found?.name,
    });
    setCustomer(found);
    setOrders(history);
    setLoading(false);
  }, [activeStore, customerId]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (loading) return <LoadingState label="Opening customer…" />;
  if (!customer || !activeStore) {
    return (
      <View style={styles.missing}>
        <TopBar title="Customer" onBack={safeBack} />
        <Text style={styles.missingText}>This customer is not on this device. Refresh your store and try again.</Text>
        <Button title="Back" onPress={safeBack} />
      </View>
    );
  }

  const symbol = activeStore.currencySymbol;
  const whatsappLink = whatsappUrl(customer.phone);
  const address = preferredAddress(customer);
  const location = shortLocation(address);
  const fullAddress = addressLines(address);
  const quickInfo = [
    customer.phone ? `Phone: ${customer.phone}` : '',
    customer.email ? `Email: ${customer.email}` : '',
    location ? `Location: ${location}` : '',
  ].filter(Boolean).join('  ·  ');

  return (
    <View style={styles.root}>
      <TopBar title="Customer" onBack={safeBack} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <LinearGradient colors={[...gradients.primaryWide]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.hero}>
          <View style={styles.avatarRing}>
            <View style={styles.avatar}><Text style={styles.avatarText}>{initials(customer.name || 'C')}</Text></View>
          </View>
          <Text style={styles.name}>{customer.name}</Text>
          {!!customer.username && <Text style={styles.handle}>@{customer.username}</Text>}
          <Text style={styles.memberSince}>Customer since {formatDate(customer.dateRegistered)}</Text>
          {!!quickInfo && <Text style={styles.quickInfo} numberOfLines={2}>{quickInfo}</Text>}
          <View style={styles.heroStats}>
            <HeroStat label="Orders" value={String(customer.ordersCount)} />
            <HeroStat label="Total spent" value={formatMoney(customer.totalSpent, symbol)} />
          </View>
        </LinearGradient>

        <View style={styles.contactCard}>
          <ContactLine icon={Phone} tone="green" label="Phone number" value={customer.phone || 'No phone number provided'} />
          <ContactLine icon={Mail} tone="cyan" label="Email address" value={customer.email || 'No email provided'} />
          <ContactLine icon={MapPin} tone="amber" label="Location" value={location || 'No location provided'} />
          <ContactLine icon={Building2} tone="violet" label="Address" value={fullAddress || 'No address provided'} last />
        </View>

        <View style={styles.actionRow}>
          {!!customer.phone && (
            <>
              <Action icon={Phone} label="Call" onPress={() => Linking.openURL(`tel:${customer.phone}`)} />
              <Action
                icon={MessageCircle}
                label="WhatsApp"
                onPress={() => {
                  if (whatsappLink) void Linking.openURL(whatsappLink);
                }}
              />
              <Action icon={Copy} label="Copy no." onPress={() => copyText(customer.phone)} />
            </>
          )}
          {!!customer.email && (
            <Action icon={Mail} label="Email" onPress={() => Linking.openURL(`mailto:${customer.email}`)} />
          )}
        </View>

        <Section title="Contact details">
          <Card padded={false}>
            <InfoRow icon={User} tone="blue" label="Name" value={customer.name || '—'} />
            <InfoRow icon={AtSign} tone="violet" label="Username" value={customer.username || '—'} />
            <InfoRow icon={Mail} tone="cyan" label="Email" value={customer.email || '—'} />
            <InfoRow icon={Phone} tone="green" label="Phone" value={customer.phone || '—'} />
            <InfoRow icon={User} tone="amber" label="Role" value={customer.role || 'Customer'} />
            <InfoRow icon={Braces} tone="pink" label="Customer ID" value={`#${customer.id}`} last />
          </Card>
          <View style={styles.copyRow}>
            {!!customer.email && (
              <Pressable onPress={() => copyText(customer.email)} style={styles.copyLink}>
                <Copy size={13} color={colors.primaryDark} strokeWidth={2.3} /><Text style={styles.copyLinkText}>Copy email</Text>
              </Pressable>
            )}
            {!!customer.phone && (
              <Pressable onPress={() => copyText(customer.phone)} style={styles.copyLink}>
                <Copy size={13} color={colors.primaryDark} strokeWidth={2.3} /><Text style={styles.copyLinkText}>Copy phone</Text>
              </Pressable>
            )}
          </View>
        </Section>

        <Section title="Billing address">
          <Card padded={false}>
            <InfoRow icon={Building2} tone="blue" label="Name" value={fullName(customer.billing) || customer.name || '—'} />
            <InfoRow icon={Building2} tone="violet" label="Company" value={customer.billing.company || '—'} />
            <InfoRow icon={MapPin} tone="cyan" label="Address" value={addressLines(customer.billing) || '—'} multiline />
            <InfoRow icon={Globe} tone="green" label="Country" value={customer.billing.country || '—'} />
            <InfoRow icon={Phone} tone="amber" label="Phone" value={customer.billing.phone || customer.phone || '—'} />
            <InfoRow icon={Mail} tone="pink" label="Email" value={customer.billing.email || customer.email || '—'} last />
          </Card>
        </Section>

        <Section title="Shipping address">
          <Card padded={false}>
            <InfoRow icon={Building2} tone="blue" label="Name" value={fullName(customer.shipping) || customer.name || '—'} />
            <InfoRow icon={Building2} tone="violet" label="Company" value={customer.shipping.company || '—'} />
            <InfoRow icon={MapPin} tone="cyan" label="Address" value={addressLines(customer.shipping) || '—'} multiline />
            <InfoRow icon={Globe} tone="green" label="Country" value={customer.shipping.country || '—'} />
            <InfoRow icon={Phone} tone="amber" label="Phone" value={customer.shipping.phone || '—'} last />
          </Card>
        </Section>

        <Section title="WooCommerce details">
          <Card padded={false}>
            <InfoRow icon={CalendarDays} tone="blue" label="Registered" value={formatDate(customer.dateRegistered)} />
            <InfoRow icon={CalendarDays} tone="cyan" label="Updated" value={customer.dateModified ? formatDate(customer.dateModified) : '—'} />
            <InfoRow icon={Globe} tone="green" label="Locale" value={customer.locale || '—'} />
            <InfoRow icon={ShoppingBag} tone="amber" label="Lifetime" value={formatMoney(customer.totalSpent, symbol)} last />
          </Card>
          {!!customer.metaData?.length && (
            <Card style={styles.metaCard}>
              <Text style={styles.metaTitle}>Custom fields ({customer.metaData.length})</Text>
              {customer.metaData.slice(0, 8).map((meta, index) => (
                <InfoRow
                  key={`${meta?.key ?? 'meta'}-${index}`}
                  icon={Braces}
                  tone="violet"
                  label={String(meta?.key ?? 'Meta')}
                  value={typeof meta?.value === 'object' ? JSON.stringify(meta.value) : String(meta?.value ?? '—')}
                  last={index === Math.min(customer.metaData!.length, 8) - 1}
                />
              ))}
            </Card>
          )}
          <Pressable onPress={() => setShowRaw(true)} style={styles.rawButton}>
            <IconBadge icon={Braces} tone="violet" size={17} box={32} />
            <Text style={styles.rawButtonText}>View full WooCommerce response</Text>
          </Pressable>
        </Section>

        <Section title={`Order history (${orders.length})`}>
          <Card padded={false}>
            {orders.map((order, index) => (
              <Pressable
                key={order.id}
                onPress={() => router.push(`/order/${order.id}`)}
                style={[styles.orderRow, index === orders.length - 1 && styles.orderRowLast]}
              >
                <IconBadge icon={ShoppingBag} tone="cyan" size={16} box={34} />
                <View style={styles.orderInfo}>
                  <Text style={styles.orderName}>{order.number}</Text>
                  <Text style={styles.orderMeta}>{formatDate(order.dateCreated)} · {titleCase(order.status)}</Text>
                </View>
                <Text style={styles.orderTotal}>{formatMoney(order.total, symbol)}</Text>
              </Pressable>
            ))}
            {orders.length === 0 && <Text style={styles.emptyText}>No orders found for this customer on this device.</Text>}
          </Card>
        </Section>
        <View style={{ height: spacing.md }} />
      </ScrollView>

      <RawJsonSheet
        visible={showRaw}
        title={`Customer #${customer.id} · full response`}
        data={customer.raw ?? customer}
        onClose={() => setShowRaw(false)}
      />
    </View>
  );
}

function fullName(address?: OrderAddress): string {
  return [address?.firstName, address?.lastName].filter(Boolean).join(' ');
}

function shortLocation(address?: OrderAddress): string {
  return [address?.city, address?.state, address?.country].filter(Boolean).join(', ');
}

function addressLines(address?: OrderAddress): string {
  if (!address) return '';
  return [
    [address.address1, address.address2].filter(Boolean).join(', '),
    [address.city, address.state, address.postcode].filter(Boolean).join(' '),
    address.country,
  ].filter(Boolean).join('\n');
}

function preferredAddress(customer: Customer): OrderAddress | undefined {
  const hasDetails = (address?: OrderAddress) => !!address
    && !!(address.address1 || address.address2 || address.city || address.state || address.postcode || address.country);
  return hasDetails(customer.billing) ? customer.billing : customer.shipping;
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.heroStat}>
      <Text style={styles.heroStatLabel}>{label}</Text>
      <Text style={styles.heroStatValue}>{value}</Text>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function ContactLine({
  icon: Icon, tone = 'blue', label, value, last,
}: {
  icon: LucideIcon;
  tone?: IconTone;
  label: string;
  value: string;
  last?: boolean;
}) {
  return (
    <View style={[styles.contactRow, last && styles.contactRowLast]}>
      <IconBadge icon={Icon} tone={tone} size={16} box={34} />
      <View style={styles.contactText}>
        <Text style={styles.contactLabel}>{label}</Text>
        <Text style={styles.contactValue}>{value}</Text>
      </View>
    </View>
  );
}

function InfoRow({
  icon: Icon, tone = 'blue', label, value, last, multiline,
}: {
  icon: LucideIcon;
  tone?: IconTone;
  label: string;
  value: string;
  last?: boolean;
  multiline?: boolean;
}) {
  return (
    <View style={[styles.infoRow, last && styles.infoRowLast]}>
      <IconBadge icon={Icon} tone={tone} size={14} box={30} />
      <Text style={styles.infoLabel} numberOfLines={2}>{label}</Text>
      <Text style={[styles.infoValue, multiline && styles.infoValueMulti]} numberOfLines={multiline ? 4 : 2}>{value}</Text>
    </View>
  );
}

function Action({ icon: Icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.action}>
      <View style={styles.actionIcon}><Icon size={14} color={colors.primaryDark} strokeWidth={2.3} /></View>
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  missing: { flex: 1, backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' },
  missingText: { fontFamily: FONT.medium, fontSize: 12, color: colors.muted, textAlign: 'center', marginBottom: spacing.lg },
  content: { paddingHorizontal: spacing.lg, paddingBottom: 40 },
  hero: { alignItems: 'center', paddingVertical: spacing.xl, borderRadius: radius.xl, ...shadows.primary },
  avatarRing: { padding: 3, borderRadius: 26, backgroundColor: 'rgba(255,255,255,0.35)' },
  avatar: { width: 70, height: 70, borderRadius: 23, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: FONT.extraBold, fontSize: 24, color: colors.primaryDark },
  name: { ...typography.h2, fontFamily: FONT.extraBold, color: colors.white, marginTop: spacing.md, textAlign: 'center' },
  handle: { fontFamily: FONT.medium, fontSize: 11, color: 'rgba(255,255,255,0.9)', marginTop: 2 },
  memberSince: { fontFamily: FONT.regular, fontSize: 10.5, color: 'rgba(255,255,255,0.82)', marginTop: 3 },
  quickInfo: { fontFamily: FONT.medium, fontSize: 10, color: 'rgba(255,255,255,0.95)', marginTop: 5, textAlign: 'center' },
  heroStats: { flexDirection: 'row', marginTop: spacing.lg, width: '100%', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.3)', paddingTop: spacing.md },
  heroStat: { flex: 1, alignItems: 'center' },
  heroStatLabel: { fontFamily: FONT.regular, fontSize: 10, color: 'rgba(255,255,255,0.82)' },
  heroStatValue: { fontFamily: FONT.extraBold, fontSize: 18, color: colors.white, marginTop: 3 },

  contactCard: { marginTop: spacing.sm, backgroundColor: colors.white, borderRadius: radius.md, paddingHorizontal: spacing.md, ...shadows.sm },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  contactRowLast: { borderBottomWidth: 0 },
  contactText: { flex: 1, minWidth: 0 },
  contactLabel: { fontFamily: FONT.medium, fontSize: 10, color: colors.muted },
  contactValue: { fontFamily: FONT.bold, fontSize: 12.5, color: colors.text, marginTop: 2 },

  actionRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.white, borderRadius: radius.md, paddingVertical: 9, ...shadows.sm },
  actionIcon: { width: 23, height: 23, borderRadius: 12, backgroundColor: colors.sky, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: FONT.bold, fontSize: 10, color: colors.primaryDark },

  section: { marginTop: spacing.lg },
  sectionTitle: { fontFamily: FONT.bold, fontSize: 13, color: colors.text, marginBottom: spacing.sm, marginLeft: 3 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  infoRowLast: { borderBottomWidth: 0 },
  infoLabel: { fontFamily: FONT.medium, fontSize: 10.5, color: colors.muted, width: 76 },
  infoValue: { flex: 1, fontFamily: FONT.semibold, fontSize: 10.5, color: colors.text, textAlign: 'right' },
  infoValueMulti: { textAlign: 'right', lineHeight: 15 },
  copyRow: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xl, marginTop: spacing.sm },
  copyLink: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  copyLinkText: { fontFamily: FONT.bold, fontSize: 10.5, color: colors.primaryDark },
  metaCard: { marginTop: spacing.sm, paddingVertical: spacing.sm },
  metaTitle: { fontFamily: FONT.bold, fontSize: 11.5, color: colors.primaryDark, paddingHorizontal: spacing.md, marginBottom: spacing.xs },
  rawButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, backgroundColor: colors.white, borderRadius: radius.md, paddingVertical: 13, marginTop: spacing.sm, ...shadows.sm },
  rawButtonText: { fontFamily: FONT.bold, fontSize: 11.5, color: colors.primaryDark },

  orderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  orderRowLast: { borderBottomWidth: 0 },
  orderInfo: { flex: 1 },
  orderName: { fontFamily: FONT.bold, fontSize: 12, color: colors.text },
  orderMeta: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 2 },
  orderTotal: { fontFamily: FONT.bold, fontSize: 12, color: colors.text },
  emptyText: { padding: spacing.md, fontFamily: FONT.regular, fontSize: 11, color: colors.muted, textAlign: 'center' },
});
