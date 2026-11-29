import React, { useCallback, useEffect, useState } from 'react';
import {
  Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  Check, CheckCircle2, Copy, Database, FileText, MapPin, MessageCircle, Package,
  Phone, Plus, RefreshCw, Send, Share2, StickyNote, Tag, Truck, X,
} from 'lucide-react-native';
import {
  Button, Card, IconBadge, LoadingState, OfflineBanner, StatusChip, TopBar, useDialog, useHapticFeedback,
} from '@/components';
import { useApp } from '@/context/AppContext';
import { useTheme } from '@/context/ThemeContext';
import { useSafeBack } from '@/hooks/useSafeBack';
import {
  addTag, getChecklist, getNotes, getOrder, getTags, removeTag, saveChecklist,
} from '@/database/repositories';
import { changeOrderStatus, submitOrderNote } from '@/services/actions';
import {
  getEnabledCouriers, getOrderDispatch, sendOrderToCourier,
  type CourierDispatchRecord, type CourierProvider,
} from '@/services/courier';
import { copyText, orderSummaryText, shareOrdersCsv } from '@/services/export';
import { flushPendingOps, refreshOrderDetails, syncOrderNotes } from '@/services/sync';
import { useRouter } from '@/adapters/router';
import { ORDER_STATUSES, WORKFLOW_TAGS, type ChecklistItem, type Order, type OrderAddress, type OrderNote } from '@/types';
import { colors, FONT, radius, shadows, spacing, typography } from '@/theme';
import { formatDateTime, formatMoney, initials, whatsappUrl } from '@/utils/format';
import { titleCase } from '@/utils/status';
import * as Crypto from 'expo-crypto';

export default function OrderDetailScreen() {
  const router = useRouter();
  const safeBack = useSafeBack('/(tabs)/orders');
  const params = useLocalSearchParams<{ id: string }>();
  const { activeStore, online, refreshPendingCount } = useApp();
  const { theme } = useTheme();
  const { showPrompt, showAlert } = useDialog();
  const orderId = Number(params.id);
  const feedback = useHapticFeedback();

  const [order, setOrder] = useState<Order | null>(null);
  const [notes, setNotes] = useState<OrderNote[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [noteText, setNoteText] = useState('');
  const [showStatus, setShowStatus] = useState(false);
  const [showTag, setShowTag] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [enabledCouriers, setEnabledCouriers] = useState<CourierProvider[]>([]);
  const [dispatch, setDispatch] = useState<CourierDispatchRecord | null>(null);
  const [showCourier, setShowCourier] = useState(false);
  const [selectedCourier, setSelectedCourier] = useState<CourierProvider>('steadfast');
  const [courierName, setCourierName] = useState('');
  const [courierPhone, setCourierPhone] = useState('');
  const [courierAddress, setCourierAddress] = useState('');
  const [courierCod, setCourierCod] = useState('');
  const [courierNote, setCourierNote] = useState('');
  const [sendingCourier, setSendingCourier] = useState(false);

  const load = useCallback(async () => {
    if (!activeStore || !Number.isFinite(orderId)) { setLoading(false); return; }
    const [found, orderNotes, orderTags, items, couriers, existingDispatch] = await Promise.all([
      getOrder(activeStore.id, orderId),
      getNotes(activeStore.id, orderId),
      getTags(activeStore.id, orderId),
      getChecklist(activeStore.id, orderId),
      getEnabledCouriers(activeStore.id),
      getOrderDispatch(activeStore.id, orderId),
    ]);
    setOrder(found);
    setNotes(orderNotes.sort((a, b) => b.dateCreated - a.dateCreated));
    setTags(orderTags);
    setChecklist(items);
    setEnabledCouriers(couriers);
    if (couriers.length) setSelectedCourier(couriers[0]);
    setDispatch(existingDispatch);
    setLoading(false);
  }, [activeStore, orderId]);

  const refreshFull = useCallback(async () => {
    if (!activeStore || !Number.isFinite(orderId)) return;
    setRefreshing(true);
    const updated = await refreshOrderDetails(activeStore.id, orderId);
    if (updated) await load();
    setRefreshing(false);
  }, [activeStore, orderId, load]);

  // Always refresh the full WooCommerce response when the order opens online.
  useFocusEffect(useCallback(() => {
    void load();
    if (activeStore && online) void refreshFull();
  }, [load, activeStore, online, refreshFull]));

  useEffect(() => {
    if (!activeStore || !online || !Number.isSafeInteger(orderId)) return;
    syncOrderNotes(activeStore.id, orderId).then(async (count) => {
      if (count > 0) await load();
    }).catch(() => undefined);
    // Only fetch notes when this specific order first opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStore?.id, orderId, online]);

  const onStatus = async (status: string) => {
    if (!activeStore || !order) return;
    setSaving(true);
    try {
      const outcome = await changeOrderStatus(activeStore.id, order.id, status);
      await refreshPendingCount();
      await load();
      setShowStatus(false);
      feedback('success');
      if (outcome.synced) {
        showAlert('Status updated', `Order ${order.number} is now ${titleCase(status)} on your WooCommerce store.`);
      } else {
        showAlert('Saved locally (pending sync)', outcome.error || 'Could not reach your store right now. It will sync automatically.');
      }
    } catch (error: unknown) {
      showAlert('Could not update order', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const openCourierModal = () => {
    if (!order) return;
    if (enabledCouriers.length === 0) {
      router.push('/settings/courier');
      return;
    }
    const addr = hasAddress(order.shipping) ? order.shipping : order.billing;
    setCourierName(order.customerName || '');
    setCourierPhone(order.customerPhone || '');
    setCourierAddress(addressText(addr) || '');
    const isCod = order.paymentMethod === 'cod' || order.paymentMethodTitle.toLowerCase().includes('cash');
    setCourierCod(isCod ? String(Math.round(Number(order.total) || 0)) : '0');
    setCourierNote(order.customerNote || '');
    setShowCourier(true);
  };

  const submitCourier = async () => {
    if (!activeStore || !order) return;
    setSendingCourier(true);
    try {
      const record = await sendOrderToCourier(activeStore.id, selectedCourier, order, {
        recipientName: courierName,
        recipientPhone: courierPhone,
        recipientAddress: courierAddress,
        codAmount: Number(courierCod) || 0,
        note: courierNote,
      });
      setDispatch(record);
      setShowCourier(false);
      feedback('success');
      showAlert(
        'Parcel created!',
        `Sent via ${titleCase(record.provider)}.\nTracking Code: ${record.trackingCode}`,
      );
    } catch (error: unknown) {
      showAlert('Courier entry failed', error instanceof Error ? error.message : 'Please check your courier API settings.');
    } finally {
      setSendingCourier(false);
    }
  };

  const onAddNote = async () => {
    if (!activeStore || !order || !noteText.trim()) return;
    setSaving(true);
    try {
      await submitOrderNote(activeStore.id, order.id, noteText.trim());
      setNoteText('');
      feedback('success');
      await refreshPendingCount();
      await load();
    } catch (error: unknown) {
      showAlert('Could not save note', error instanceof Error ? error.message : 'Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const onAddTag = async (tag: string) => {
    if (!activeStore || !order) return;
    try {
      await addTag({ storeId: activeStore.id, orderId: order.id, tag });
      setShowTag(false);
      await load();
    } catch (error: unknown) {
      showAlert('Could not save tag', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const onToggleCheck = async (id: string) => {
    if (!activeStore || !order) return;
    const next = checklist.map((item) => item.id === id ? { ...item, done: !item.done } : item);
    setChecklist(next);
    try {
      await saveChecklist(activeStore.id, order.id, next);
      feedback();
    } catch (error: unknown) {
      setChecklist(checklist);
      showAlert('Could not save checklist', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const onAddCheck = async () => {
    if (!activeStore || !order) return;
    showPrompt(
      'Add checklist task',
      'What needs to be done for this order?',
      async (value) => {
        if (!value?.trim()) return;
        const next = [...checklist, { id: Crypto.randomUUID(), label: value.trim(), done: false }];
        await saveChecklist(activeStore.id, order.id, next);
        setChecklist(next);
        feedback('success');
      },
      { placeholder: 'e.g. Confirm payment', confirmText: 'Add' },
    );
  };

  if (loading) return <LoadingState label="Opening order…" />;
  if (!order || !activeStore) {
    return (
      <View style={styles.missing}>
        <TopBar title="Order" onBack={safeBack} />
        <Text style={styles.missingText}>This order is not saved on this device. Refresh your orders and try again.</Text>
        <Button title="Back to orders" onPress={safeBack} />
      </View>
    );
  }

  const symbol = order.currencySymbol;
  const local = order.syncStatus === 'pending';
  const deliveryAddress = hasAddress(order.shipping) ? order.shipping : order.billing;

  return (
    <View style={[styles.root, { backgroundColor: theme.colors.background }]}>
      <TopBar
        title={`Order ${order.number}`}
        onBack={safeBack}
        right={
          <Pressable onPress={async () => { await shareOrdersCsv([order], `order-${order.number.replace('#', '')}.csv`); }} hitSlop={8} style={[styles.topIconBtn, { backgroundColor: theme.colors.surface }]}>
            <Share2 size={17} color={theme.colors.primaryDark} strokeWidth={2.3} />
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        <OfflineBanner visible={!online} />

        <Card style={styles.summaryCard}>
          <View style={styles.summaryHead}>
            <IconBadge icon={Package} tone="blue" size={22} />
            <View style={styles.summaryTitle}>
              <Text style={[styles.orderNumber, { color: theme.colors.textStrong }]}>{order.number}</Text>
              <Text style={[styles.orderDate, { color: theme.colors.muted }]}>{formatDateTime(order.dateCreated)}</Text>
            </View>
            <StatusChip status={order.status} />
          </View>
          <View style={styles.summaryStats}>
            <Stat label="Total" value={formatMoney(order.total, symbol)} accent />
            <Stat label="Items" value={String(order.lineItems.reduce((n, li) => n + li.quantity, 0))} />
            <Stat label="Payment" value={order.paymentMethodTitle || '—'} compact />
          </View>
          {local && (
            <View style={[styles.pendingNote, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}>
              <Text style={[styles.pendingText, { flex: 1 }]}>Saved locally · waiting to sync with WooCommerce</Text>
              <Pressable
                onPress={async () => {
                  setSaving(true);
                  await flushPendingOps(activeStore.id);
                  await refreshPendingCount();
                  await load();
                  setSaving(false);
                }}
                style={{ paddingHorizontal: 8, paddingVertical: 4, backgroundColor: theme.colors.surface, borderRadius: radius.xs }}
              >
                <Text style={{ fontFamily: FONT.bold, fontSize: 10.5, color: theme.colors.primaryDark }}>Sync now</Text>
              </Pressable>
            </View>
          )}
          <View style={styles.summaryBtns}>
            <Button
              title="Change status"
              variant="secondary"
              icon={CheckCircle2}
              onPress={() => setShowStatus(true)}
              style={[styles.statusBtn, { flex: 1 }]}
              disabled={saving}
            />
            <Button
              title={enabledCouriers.length ? 'Send Courier' : 'Courier Setup'}
              variant="primary"
              icon={Truck}
              onPress={openCourierModal}
              style={[styles.statusBtn, { flex: 1 }]}
              disabled={saving || sendingCourier}
            />
          </View>
          {dispatch && (
            <View style={[styles.dispatchBanner, { backgroundColor: theme.colors.successBg }]}>
              <Truck size={15} color={theme.colors.success} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.dispatchTitle, { color: theme.colors.success }]}>
                  {titleCase(dispatch.provider)} · {dispatch.status}
                </Text>
                <Text style={[styles.dispatchCode, { color: theme.colors.text }]}>
                  Tracking: {dispatch.trackingCode}
                </Text>
              </View>
              <Pressable onPress={() => copyText(dispatch.trackingCode)} style={styles.dispatchCopy}>
                <Copy size={14} color={theme.colors.primaryDark} />
              </Pressable>
            </View>
          )}
        </Card>

        <Section title="Customer">
          <Card>
            <View style={styles.customerRow}>
              <View style={[styles.avatar, { backgroundColor: theme.colors.sky }]}><Text style={[styles.avatarText, { color: theme.colors.primaryDark }]}>{initials(order.customerName)}</Text></View>
              <View style={styles.customerInfo}>
                <Text style={[styles.customerName, { color: theme.colors.textStrong }]}>{order.customerName}</Text>
                <Text style={[styles.customerMeta, { color: theme.colors.muted }]}>Phone: {order.customerPhone || 'No phone number provided'}</Text>
                <Text style={[styles.customerMeta, { color: theme.colors.muted }]}>Location: {locationText(deliveryAddress) || 'No location provided'}</Text>
              </View>
            </View>
            {!!order.customerPhone && (
              <View style={styles.actions}>
                <Action icon={Phone} label="Call" onPress={() => Linking.openURL(`tel:${order.customerPhone}`)} />
                <Action
                  icon={MessageCircle}
                  label="WhatsApp"
                  onPress={() => {
                    const url = whatsappUrl(order.customerPhone);
                    if (url) void Linking.openURL(url);
                  }}
                />
                <Action icon={Copy} label="Copy" onPress={() => copyText(order.customerPhone)} />
              </View>
            )}
            <View style={styles.address}>
              <MapPin size={14} color={colors.primary} />
              <Text style={styles.addressText}>
                {addressText(deliveryAddress) || 'No address provided'}
              </Text>
            </View>
          </Card>
        </Section>

        <Section title={`Items (${order.lineItems.length})`}>
          <Card padded={false}>
            {order.lineItems.map((item, index) => (
              <View key={`${item.id}-${index}`} style={styles.lineRow}>
                <View style={styles.lineIcon}><Package size={17} color={colors.primaryDark} strokeWidth={2.1} /></View>
                <View style={styles.lineInfo}>
                  <Text style={styles.lineName} numberOfLines={2}>{item.name}</Text>
                  <Text style={styles.lineMeta}>Qty {item.quantity} · {formatMoney(item.price, symbol)} each</Text>
                  {!!item.sku && <Text style={styles.lineSku}>SKU: {item.sku}</Text>}
                </View>
                <Text style={styles.lineTotal}>{formatMoney(item.total, symbol)}</Text>
              </View>
            ))}
            {order.lineItems.length === 0 && <Text style={styles.noItems}>No line items available.</Text>}
          </Card>
        </Section>

        <Section title="Totals">
          <Card>
            <TotalRow label="Subtotal" value={formatMoney(order.subtotal, symbol)} />
            <TotalRow label="Shipping" value={formatMoney(order.shippingTotal, symbol)} />
            <TotalRow label="Discount" value={formatMoney(order.discountTotal, symbol)} />
            <TotalRow label="Tax" value={formatMoney(order.taxTotal, symbol)} />
            <View style={styles.totalDivider} />
            <TotalRow label="Order total" value={formatMoney(order.total, symbol)} bold />
            <View style={styles.paymentRow}>
              <Text style={styles.paymentLabel}>Payment method</Text>
              <Text style={styles.paymentValue}>
                {order.paymentMethodTitle || titleCase(order.paymentMethod || 'Unknown')}
                {order.paymentStatus ? ` · ${titleCase(order.paymentStatus)}` : ''}
              </Text>
            </View>
            {order.shippingLines.map((line, index) => (
              <Text key={index} style={styles.shippingLine}>{line.methodTitle}: {formatMoney(line.total, symbol)}</Text>
            ))}
          </Card>
        </Section>

        {!!order.customerNote && (
          <Section title="Customer note">
            <Card><Text style={styles.customerNote}>{order.customerNote}</Text></Card>
          </Section>
        )}

        <Section title="Checklist">
          <Card>
            {checklist.map((item) => (
              <Pressable key={item.id} onPress={() => onToggleCheck(item.id)} style={styles.checkRow}>
                <View style={[styles.checkBox, item.done && styles.checkBoxDone]}>
                  {item.done && <Check size={12} color={colors.white} strokeWidth={3} />}
                </View>
                <Text style={[styles.checkLabel, item.done && styles.checkLabelDone]}>{item.label}</Text>
              </Pressable>
            ))}
            {checklist.length === 0 && <Text style={styles.hintText}>A private task list for this order — stays on this device.</Text>}
            <Pressable onPress={onAddCheck} style={styles.addLink}>
              <Plus size={14} color={colors.primary} /><Text style={styles.addLinkText}>Add a task</Text>
            </Pressable>
          </Card>
        </Section>

        <Section title="Tags">
          <Card>
            <View style={styles.tagRow}>
              {tags.map((tag) => (
                <Pressable key={tag} onPress={() => { void removeTag(activeStore.id, order.id, tag).then(load).catch((error: unknown) => { showAlert('Could not remove tag', error instanceof Error ? error.message : 'Please try again.'); }); }} style={styles.tag}>
                  <Tag size={11} color={colors.primaryDark} />
                  <Text style={styles.tagText}>{tag}</Text>
                  <X size={11} color={colors.muted} />
                </Pressable>
              ))}
              {tags.length === 0 && <Text style={styles.hintText}>No tags yet. Tags are private to this device.</Text>}
            </View>
            <Pressable onPress={() => setShowTag(true)} style={styles.addLink}>
              <Plus size={14} color={colors.primary} /><Text style={styles.addLinkText}>Add a tag</Text>
            </Pressable>
          </Card>
        </Section>

        <Section title={`Order notes (${notes.length})`}>
          <Card>
            {notes.map((note) => (
              <View key={note.id} style={styles.noteRow}>
                <View style={styles.noteHead}>
                  <StickyNote size={13} color={note.isLocal ? colors.warning : colors.primary} />
                  <Text style={styles.noteAuthor}>{note.author}</Text>
                  {note.isLocal && <Text style={styles.localPill}>Local</Text>}
                  <Text style={styles.noteDate}>{formatDateTime(note.dateCreated)}</Text>
                </View>
                <Text style={styles.noteContent}>{note.content}</Text>
              </View>
            ))}
            {notes.length === 0 && <Text style={styles.hintText}>No notes on this order yet.</Text>}
            <View style={styles.noteInputRow}>
              <TextInput
                value={noteText}
                onChangeText={setNoteText}
                placeholder="Write a note…"
                placeholderTextColor={colors.mutedLight}
                multiline
                style={styles.noteInput}
              />
              <Pressable onPress={onAddNote} disabled={saving || !noteText.trim()} style={styles.sendBtn}>
                <Send size={16} color={colors.white} />
              </Pressable>
            </View>
          </Card>
        </Section>

        <Section title="WooCommerce details">
          <Card>
            <DetailRow label="Order key" value={order.orderKey || '—'} />
            <DetailRow label="Created via" value={order.createdVia || '—'} />
            <DetailRow label="Date paid" value={order.datePaid ? formatDateTime(order.datePaid) : '—'} />
            <DetailRow label="Date completed" value={order.dateCompleted ? formatDateTime(order.dateCompleted) : '—'} />
            <DetailRow label="Prices include tax" value={order.pricesIncludeTax ? 'Yes' : 'No'} />
            <DetailRow label="Cart tax" value={formatMoney(order.cartTax || '0', symbol)} />
            <DetailRow label="Shipping tax" value={formatMoney(order.shippingTax || '0', symbol)} />
            {!!order.customerIpAddress && <DetailRow label="Customer IP" value={order.customerIpAddress} />}
            {!!order.customerUserAgent && <DetailRow label="User agent" value={order.customerUserAgent} compact />}
          </Card>
        </Section>

        <MetaDataSection items={order.metaData} />
        <DynamicRows title="Coupons" items={order.couponLines} />
        <DynamicRows title="Fees" items={order.feeLines} />
        <DynamicRows title="Tax lines" items={order.taxLines} />
        <DynamicRows title="Refunds" items={order.refunds} />

        <Pressable onPress={() => setShowRaw(true)} style={styles.copySummary}>
          <Database size={15} color={colors.primaryDark} />
          <Text style={styles.copySummaryText}>View full WooCommerce response</Text>
        </Pressable>

        <Pressable onPress={() => void refreshFull()} disabled={refreshing} style={styles.copySummary}>
          <RefreshCw size={15} color={colors.primaryDark} />
          <Text style={styles.copySummaryText}>{refreshing ? 'Refreshing full data…' : 'Refresh full order data'}</Text>
        </Pressable>

        <Pressable onPress={async () => { await copyText(orderSummaryText(order)); }} style={styles.copySummary}>
          <FileText size={15} color={colors.primaryDark} />
          <Text style={styles.copySummaryText}>Copy order summary</Text>
        </Pressable>
      </ScrollView>

      <Modal visible={showStatus} transparent animationType="fade" onRequestClose={() => setShowStatus(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setShowStatus(false)}>
          <Pressable style={styles.sheet} onPress={(event) => event.stopPropagation()} accessible={false}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>Change order status</Text>
              <Pressable onPress={() => setShowStatus(false)}><X size={18} color={colors.muted} /></Pressable>
            </View>
            <Text style={styles.sheetHint}>Saved on this device first, then sent to WooCommerce when you are online.</Text>
            {ORDER_STATUSES.filter((s) => s !== 'all').map((status) => (
              <Pressable
                key={status}
                onPress={() => onStatus(status)}
                style={[styles.statusOption, order.status === status && styles.statusOptionActive]}
              >
                <StatusChip status={status} small />
                {order.status === status && <Check size={16} color={colors.primary} />}
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={showTag} transparent animationType="fade" onRequestClose={() => setShowTag(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setShowTag(false)}>
          <Pressable style={styles.sheet} onPress={(event) => event.stopPropagation()} accessible={false}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>Add a workflow tag</Text>
              <Pressable onPress={() => setShowTag(false)}><X size={18} color={colors.muted} /></Pressable>
            </View>
            {WORKFLOW_TAGS.map((tag) => (
              <Pressable key={tag} onPress={() => onAddTag(tag)} style={styles.statusOption}>
                <Text style={styles.statusOptionText}>{tag}</Text>
                <Plus size={16} color={colors.primary} />
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={showRaw} transparent animationType="fade" onRequestClose={() => setShowRaw(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setShowRaw(false)}>
          <Pressable style={[styles.sheet, styles.rawSheet]} onPress={(event) => event.stopPropagation()} accessible={false}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>Full WooCommerce response</Text>
              <Pressable onPress={() => setShowRaw(false)}><X size={18} color={colors.muted} /></Pressable>
            </View>
            <ScrollView style={styles.rawScroll}>
              <Text style={styles.rawText}>{JSON.stringify(order.raw ?? order, null, 2)}</Text>
            </ScrollView>
            <Pressable onPress={async () => { await copyText(JSON.stringify(order.raw ?? order, null, 2)); }} style={styles.rawCopy}>
              <Copy size={14} color={colors.primaryDark} />
              <Text style={styles.rawCopyText}>Copy JSON</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      <Modal visible={showCourier} transparent animationType="fade" onRequestClose={() => setShowCourier(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setShowCourier(false)}>
          <Pressable style={[styles.sheet, { backgroundColor: theme.colors.surface }]} onPress={(event) => event.stopPropagation()} accessible={false}>
            <View style={styles.sheetHead}>
              <Text style={[styles.sheetTitle, { color: theme.colors.textStrong }]}>Send to Courier</Text>
              <Pressable onPress={() => setShowCourier(false)}><X size={18} color={theme.colors.muted} /></Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={styles.courierPills}>
                {enabledCouriers.map((p) => (
                  <Pressable
                    key={p}
                    onPress={() => setSelectedCourier(p)}
                    style={[
                      styles.courierPill,
                      { borderColor: selectedCourier === p ? theme.colors.primary : theme.colors.border, backgroundColor: selectedCourier === p ? theme.colors.sky : theme.colors.panel },
                    ]}
                  >
                    <Text style={[styles.courierPillText, { color: selectedCourier === p ? theme.colors.primaryDark : theme.colors.muted }]}>{titleCase(p)}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={[styles.courierLabel, { color: theme.colors.muted }]}>Recipient Name</Text>
              <TextInput value={courierName} onChangeText={setCourierName} style={[styles.courierInput, { backgroundColor: theme.colors.panel, color: theme.colors.text }]} />
              <Text style={[styles.courierLabel, { color: theme.colors.muted }]}>Phone</Text>
              <TextInput value={courierPhone} onChangeText={setCourierPhone} keyboardType="phone-pad" style={[styles.courierInput, { backgroundColor: theme.colors.panel, color: theme.colors.text }]} />
              <Text style={[styles.courierLabel, { color: theme.colors.muted }]}>Delivery Address</Text>
              <TextInput value={courierAddress} onChangeText={setCourierAddress} multiline style={[styles.courierInput, { backgroundColor: theme.colors.panel, color: theme.colors.text, minHeight: 54 }]} />
              <Text style={[styles.courierLabel, { color: theme.colors.muted }]}>COD Amount</Text>
              <TextInput value={courierCod} onChangeText={setCourierCod} keyboardType="numeric" style={[styles.courierInput, { backgroundColor: theme.colors.panel, color: theme.colors.text }]} />
              <Text style={[styles.courierLabel, { color: theme.colors.muted }]}>Note (optional)</Text>
              <TextInput value={courierNote} onChangeText={setCourierNote} style={[styles.courierInput, { backgroundColor: theme.colors.panel, color: theme.colors.text }]} />
              <Button title={sendingCourier ? 'Sending parcel…' : `Create ${titleCase(selectedCourier)} Parcel`} onPress={() => { void submitCourier(); }} loading={sendingCourier} style={{ marginTop: spacing.md }} />
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function hasAddress(address?: OrderAddress): boolean {
  return !!address && !!(address.address1 || address.address2 || address.city || address.state || address.postcode || address.country);
}

function addressText(address?: OrderAddress): string {
  if (!address) return '';
  return [
    [address.address1, address.address2].filter(Boolean).join(', '),
    [address.city, address.state, address.postcode].filter(Boolean).join(' '),
    address.country,
  ].filter(Boolean).join(', ');
}

function locationText(address?: OrderAddress): string {
  return [address?.city, address?.state, address?.country].filter(Boolean).join(', ');
}

function Stat({ label, value, accent, compact }: { label: string; value: string; accent?: boolean; compact?: boolean }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, accent && styles.statAccent, compact && styles.statCompact]} numberOfLines={1}>{value}</Text>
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

function Action({ icon: Icon, label, onPress }: { icon: any; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.action}>
      <View style={styles.actionIcon}><Icon size={14} color={colors.primaryDark} strokeWidth={2.3} /></View>
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

function TotalRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.totalRow}>
      <Text style={[styles.totalLabel, bold && styles.totalLabelBold]}>{label}</Text>
      <Text style={[styles.totalValue, bold && styles.totalValueBold]}>{value}</Text>
    </View>
  );
}

function DetailRow({ label, value, compact }: { label: string; value: string; compact?: boolean }) {
  return (
    <View style={styles.totalRow}>
      <Text style={styles.totalLabel}>{label}</Text>
      <Text style={[styles.totalValue, compact && styles.statCompact]} numberOfLines={compact ? 2 : 1}>{value}</Text>
    </View>
  );
}

function dynamicValue(value: any): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

const META_LABELS: Record<string, string> = {
  _billing_size: 'Size',
  billing_size: 'Size',
  size: 'Size',
  _billing_color: 'Color',
  billing_color: 'Color',
  color: 'Color',
  _wc_order_attribution_source_type: 'Source',
  _wc_order_attribution_utm_source: 'UTM Source',
  _wc_order_attribution_utm_medium: 'Medium',
  _wc_order_attribution_utm_campaign: 'Campaign',
  _wc_order_attribution_device_type: 'Device',
};

const HIDDEN_META_PREFIXES = [
  '_pys_',
  '_wc_order_attribution_session_',
  '_wc_order_attribution_user_agent',
  '_wc_order_attribution_referrer',
  '_wc_order_attribution_utm_id',
  '_wc_order_attribution_utm_content',
  '_edit_',
  '_wp_',
];

function MetaDataSection({ items }: { items?: any[] }) {
  const [showTech, setShowTech] = useState(false);
  const { theme } = useTheme();
  if (!items?.length) return null;

  const cleanItems: { label: string; value: string }[] = [];
  const techItems: { label: string; value: string }[] = [];

  for (const item of items) {
    const rawKey = String(item?.key ?? '');
    if (!rawKey) continue;
    const lower = rawKey.toLowerCase();
    const mappedLabel = META_LABELS[lower];
    const isNoisy = HIDDEN_META_PREFIXES.some((prefix) => lower.startsWith(prefix)) || (rawKey.startsWith('_') && !mappedLabel);
    const entry = {
      label: mappedLabel || rawKey.replace(/^_+/, '').replace(/_/g, ' '),
      value: dynamicValue(item?.value),
    };
    if (isNoisy) techItems.push(entry);
    else cleanItems.push(entry);
  }

  const visible = showTech ? [...cleanItems, ...techItems] : cleanItems;
  if (visible.length === 0 && techItems.length === 0) return null;

  return (
    <Section title={`Order Details & Meta (${cleanItems.length})`}>
      <Card padded={false}>
        {visible.length === 0 ? (
          <Text style={[styles.hintText, { paddingHorizontal: spacing.md }]}>No customer-facing meta fields.</Text>
        ) : (
          visible.map((entry, index) => (
            <View key={`${entry.label}-${index}`} style={styles.metaRow}>
              <Text style={[styles.metaKey, { color: theme.colors.text }]} numberOfLines={1}>{entry.label}</Text>
              <Text style={[styles.metaValue, { color: theme.colors.muted }]} numberOfLines={2}>{entry.value}</Text>
            </View>
          ))
        )}
        {techItems.length > 0 && (
          <Pressable onPress={() => setShowTech((v) => !v)} style={styles.techToggle}>
            <Text style={[styles.techToggleText, { color: theme.colors.primaryDark }]}>
              {showTech ? 'Hide technical meta' : `Show technical meta (${techItems.length})`}
            </Text>
          </Pressable>
        )}
      </Card>
    </Section>
  );
}

function DynamicRows({ title, items }: { title: string; items?: any[] }) {
  if (!items?.length) return null;
  return (
    <Section title={`${title} (${items.length})`}>
      <Card padded={false}>
        {items.map((item, index) => {
          const label = item?.key ?? item?.code ?? item?.method_title ?? item?.reason ?? item?.name ?? `Entry ${index + 1}`;
          const value = item?.value ?? item?.amount ?? item?.total ?? item?.description ?? item;
          return (
            <View key={index} style={styles.metaRow}>
              <Text style={styles.metaKey} numberOfLines={2}>{String(label)}</Text>
              <Text style={styles.metaValue} numberOfLines={3}>{dynamicValue(value)}</Text>
            </View>
          );
        })}
      </Card>
    </Section>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  topIconBtn: { width: 38, height: 38, borderRadius: radius.sm, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  missing: { flex: 1, backgroundColor: colors.background, padding: spacing.lg, justifyContent: 'center' },
  missingText: { fontFamily: FONT.medium, fontSize: 12, color: colors.muted, textAlign: 'center', marginBottom: spacing.lg },
  content: { paddingHorizontal: spacing.lg, paddingBottom: 60 },

  summaryCard: { marginBottom: spacing.sm },
  summaryHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  summaryTitle: { flex: 1 },
  orderNumber: { ...typography.h3, fontFamily: FONT.extraBold, color: colors.textStrong },
  orderDate: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, marginTop: 2 },
  summaryStats: { flexDirection: 'row', marginTop: spacing.lg, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  stat: { flex: 1 },
  statLabel: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted },
  statValue: { fontFamily: FONT.bold, fontSize: 14, color: colors.text, marginTop: 3 },
  statAccent: { color: colors.primaryDark, fontSize: 17, fontFamily: FONT.extraBold },
  statCompact: { fontSize: 10.5 },
  pendingNote: { backgroundColor: colors.warningBg, borderRadius: radius.xs, padding: spacing.sm, marginTop: spacing.md },
  pendingText: { fontFamily: FONT.medium, fontSize: 10, color: '#A96A05' },
  statusBtn: { marginTop: spacing.md, height: 44 },
  summaryBtns: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xs },
  dispatchBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.sm, padding: spacing.sm, marginTop: spacing.md },
  dispatchTitle: { fontFamily: FONT.bold, fontSize: 11.5 },
  dispatchCode: { fontFamily: FONT.medium, fontSize: 11, marginTop: 1 },
  dispatchCopy: { padding: 6 },
  courierPills: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  courierPill: { flex: 1, paddingVertical: 9, borderRadius: radius.sm, borderWidth: 1.5, alignItems: 'center' },
  courierPillText: { fontFamily: FONT.bold, fontSize: 12 },
  courierLabel: { fontFamily: FONT.semibold, fontSize: 11, marginTop: spacing.sm, marginBottom: 4 },
  courierInput: { borderRadius: radius.sm, paddingHorizontal: spacing.md, paddingVertical: 10, fontFamily: FONT.medium, fontSize: 13 },
  techToggle: { paddingVertical: 10, alignItems: 'center' },
  techToggleText: { fontFamily: FONT.semibold, fontSize: 11 },

  section: { marginTop: spacing.lg },
  sectionTitle: { fontFamily: FONT.bold, fontSize: 13, color: colors.text, marginBottom: spacing.sm, marginLeft: 3 },

  customerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.sky, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: FONT.bold, fontSize: 14, color: colors.primaryDark },
  customerInfo: { flex: 1, minWidth: 0 },
  customerName: { fontFamily: FONT.bold, fontSize: 13, color: colors.text },
  customerMeta: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 7, marginTop: spacing.md },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.panel, borderRadius: radius.xs, paddingVertical: 7 },
  actionIcon: { width: 23, height: 23, borderRadius: 12, backgroundColor: colors.sky, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontFamily: FONT.bold, fontSize: 10.5, color: colors.primaryDark },
  address: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  addressText: { flex: 1, fontFamily: FONT.regular, fontSize: 10.5, color: '#4B6B80', lineHeight: 15 },

  lineRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  lineIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: colors.cyanBlock, alignItems: 'center', justifyContent: 'center' },
  lineInfo: { flex: 1, minWidth: 0 },
  lineName: { fontFamily: FONT.semibold, fontSize: 11.5, color: colors.text },
  lineMeta: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 2 },
  lineSku: { fontFamily: FONT.regular, fontSize: 9.5, color: colors.mutedLight, marginTop: 1 },
  lineTotal: { fontFamily: FONT.bold, fontSize: 11.5, color: colors.text },
  noItems: { padding: spacing.md, fontFamily: FONT.regular, fontSize: 11, color: colors.muted },

  totalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 },
  totalLabel: { fontFamily: FONT.regular, fontSize: 11.5, color: colors.muted },
  totalValue: { fontFamily: FONT.semibold, fontSize: 11.5, color: colors.text },
  totalLabelBold: { fontFamily: FONT.bold, fontSize: 13, color: colors.text },
  totalValueBold: { fontFamily: FONT.extraBold, fontSize: 16, color: colors.primaryDark },
  totalDivider: { height: 1, backgroundColor: colors.divider, marginVertical: spacing.sm },
  paymentRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  paymentLabel: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted },
  paymentValue: { fontFamily: FONT.semibold, fontSize: 10.5, color: colors.text, flex: 1, textAlign: 'right' },
  shippingLine: { fontFamily: FONT.regular, fontSize: 10, color: colors.muted, marginTop: 6 },
  customerNote: { fontFamily: FONT.regular, fontSize: 11.5, color: '#4B6B80', lineHeight: 17 },

  checkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.divider },
  checkBox: { width: 20, height: 20, borderRadius: 6, borderWidth: 2, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  checkBoxDone: { backgroundColor: colors.primary },
  checkLabel: { flex: 1, fontFamily: FONT.medium, fontSize: 11.5, color: colors.text },
  checkLabelDone: { color: colors.muted, textDecorationLine: 'line-through' },
  hintText: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, paddingVertical: spacing.sm },
  addLink: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingTop: spacing.md },
  addLinkText: { fontFamily: FONT.bold, fontSize: 11, color: colors.primaryDark },

  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: colors.infoBg, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 6 },
  tagText: { fontFamily: FONT.semibold, fontSize: 10.5, color: colors.primaryDark },

  noteRow: { paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  noteHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  noteAuthor: { fontFamily: FONT.bold, fontSize: 10.5, color: colors.text },
  localPill: { fontFamily: FONT.bold, fontSize: 8.5, color: colors.warning, backgroundColor: colors.warningBg, paddingHorizontal: 5, paddingVertical: 2, borderRadius: radius.pill },
  noteDate: { flex: 1, fontFamily: FONT.regular, fontSize: 9.5, color: colors.mutedLight, textAlign: 'right' },
  noteContent: { fontFamily: FONT.regular, fontSize: 11, color: '#4B6B80', lineHeight: 16, marginTop: 6 },
  noteInputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, marginTop: spacing.md },
  noteInput: { flex: 1, minHeight: 42, maxHeight: 100, backgroundColor: colors.panel, borderRadius: radius.sm, padding: spacing.sm, fontFamily: FONT.regular, fontSize: 11.5, color: colors.text },
  sendBtn: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', ...shadows.icon },

  copySummary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.md, marginTop: spacing.lg },
  copySummaryText: { fontFamily: FONT.bold, fontSize: 12, color: colors.primaryDark },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(10,30,45,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: radius.xxl, borderTopRightRadius: radius.xxl, padding: spacing.lg, paddingBottom: spacing.xxxl, maxHeight: '75%' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  sheetTitle: { fontFamily: FONT.extraBold, fontSize: 17, color: colors.textStrong },
  sheetHint: { fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, marginBottom: spacing.md, lineHeight: 15 },
  statusOption: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.divider },
  statusOptionActive: { backgroundColor: colors.panel },
  statusOptionText: { fontFamily: FONT.semibold, fontSize: 12, color: colors.text },

  metaRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: 10, paddingHorizontal: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.divider },
  metaKey: { flex: 1, fontFamily: FONT.semibold, fontSize: 10.5, color: colors.text },
  metaValue: { flex: 1, fontFamily: FONT.regular, fontSize: 10.5, color: colors.muted, textAlign: 'right' },
  rawSheet: { maxHeight: '85%', minHeight: '60%' },
  rawScroll: { flex: 1, backgroundColor: colors.panel, borderRadius: radius.sm, padding: spacing.sm },
  rawText: { fontFamily: FONT.regular, fontSize: 10, color: '#3D5A6C', lineHeight: 15 },
  rawCopy: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: spacing.md },
  rawCopyText: { fontFamily: FONT.bold, fontSize: 11.5, color: colors.primaryDark },
});
