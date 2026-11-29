import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Copy, X } from 'lucide-react-native';
import { colors, FONT, gradients, radius, shadows, spacing } from '@/theme';
import { copyText } from '@/services/export';

/** Polished full-response viewer for any WooCommerce record. */
export function RawJsonSheet({
  visible, title, data, onClose,
}: {
  visible: boolean;
  title: string;
  data: unknown;
  onClose: () => void;
}) {
  const json = JSON.stringify(data ?? {}, null, 2);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => undefined}>
          <LinearGradient colors={[...gradients.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.header}>
            <Text style={styles.headerTitle}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <X size={17} color={colors.white} strokeWidth={2.4} />
            </Pressable>
          </LinearGradient>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} showsVerticalScrollIndicator>
            <Text style={styles.json}>{json}</Text>
          </ScrollView>
          <Pressable onPress={() => void copyText(json)} style={styles.copyBtn}>
            <Copy size={15} color={colors.white} strokeWidth={2.3} />
            <Text style={styles.copyText}>Copy full JSON</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(10,30,45,0.5)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '86%', backgroundColor: colors.white, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, overflow: 'hidden', ...shadows.lg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.md },
  headerTitle: { flex: 1, fontFamily: FONT.bold, fontSize: 14, color: colors.white },
  closeBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' },
  body: { padding: spacing.md },
  bodyContent: { paddingBottom: spacing.md },
  json: { fontFamily: 'monospace', fontSize: 10.5, color: colors.text, lineHeight: 16 },
  copyBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, margin: spacing.md, backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: 13 },
  copyText: { fontFamily: FONT.bold, fontSize: 12, color: colors.white },
});
