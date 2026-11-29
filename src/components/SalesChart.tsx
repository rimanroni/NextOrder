import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Defs, LinearGradient, Stop, Circle } from 'react-native-svg';
import type { AnalyticsPoint } from '@/types';
import { colors, FONT, radius, shadows } from '@/theme';
import { formatMoney } from '@/utils/format';

interface Point { x: number; y: number }

function buildPath(pts: Point[]): string {
  if (!pts.length) return '';
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    const mid = (prev.x + cur.x) / 2;
    d += ` C ${mid} ${prev.y}, ${mid} ${cur.y}, ${cur.x} ${cur.y}`;
  }
  return d;
}

export function SalesChart({
  points, currencySymbol = '৳', showTooltip = true, compact = false,
}: {
  points: AnalyticsPoint[];
  currencySymbol?: string;
  showTooltip?: boolean;
  compact?: boolean;
}) {
  const values = points.length ? points.map((p) => p.value) : [0, 0, 0, 0, 0, 0, 0];
  const peakValue = Math.max(...values, 0);
  const max = Math.max(peakValue, 1);
  const width = 320;
  const height = compact ? 110 : 150;
  const padX = 6;
  const padTop = 14;
  const padBottom = 8;
  const step = values.length > 1 ? (width - padX * 2) / (values.length - 1) : 0;
  const pts: Point[] = values.map((v, i) => ({
    x: padX + i * step,
    y: padTop + (1 - v / max) * (height - padTop - padBottom),
  }));
  const line = buildPath(pts);
  const area = `${line} L ${pts[pts.length - 1]?.x ?? width} ${height} L ${pts[0]?.x ?? 0} ${height} Z`;
  const peakIndex = values.indexOf(peakValue);
  const peak = pts[peakIndex] ?? pts[0];
  const tooltipLeft = `${Math.min(Math.max((peak?.x ?? 0) / width, 0.12), 0.88) * 100}%`;
  const labelIndexes = points.length <= 7
    ? points.map((_, index) => index)
    : Array.from({ length: 6 }, (_, index) => Math.round(index * (points.length - 1) / 5));

  return (
    <View style={styles.wrap}>
      <View style={styles.yLabels}>
        <Text style={styles.yLabel}>{Math.round(max)}</Text>
        <Text style={styles.yLabel}>{Math.round(max / 2)}</Text>
        <Text style={styles.yLabel}>0</Text>
      </View>
      <View style={styles.chartBox}>
        <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
          <Defs>
            <LinearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={colors.primary} stopOpacity="0.32" />
              <Stop offset="100%" stopColor={colors.primary} stopOpacity="0.01" />
            </LinearGradient>
          </Defs>
          {[0.25, 0.5, 0.75].map((r) => (
            <Path key={r} d={`M 0 ${height * r} L ${width} ${height * r}`} stroke="#E6F5FD" strokeWidth={1} fill="none" />
          ))}
          <Path d={area} fill="url(#chartFill)" />
          <Path d={line} fill="none" stroke={colors.primary} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
          {peak && <Circle cx={peak.x} cy={peak.y} r={4.5} fill={colors.white} stroke={colors.primary} strokeWidth={2.5} />}
        </Svg>
        {showTooltip && (
          <View style={[styles.tooltip, { left: tooltipLeft }]}>
            <Text style={styles.tooltipText}>{formatMoney(peakValue, currencySymbol)}</Text>
          </View>
        )}
      </View>
      <View style={styles.xLabels}>
        {labelIndexes.map((index) => (
          <Text key={`${points[index].label}-${index}`} style={styles.xLabel} numberOfLines={1}>{points[index].label}</Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 8 },
  yLabels: { position: 'absolute', left: 0, top: 10, bottom: 22, justifyContent: 'space-between', zIndex: 2 },
  yLabel: { fontFamily: FONT.medium, fontSize: 9, color: colors.muted },
  chartBox: { marginLeft: 26, position: 'relative' },
  tooltip: {
    position: 'absolute', top: 0, transform: [{ translateX: '-50%' }],
    backgroundColor: colors.text, borderRadius: radius.sm, paddingHorizontal: 8, paddingVertical: 4,
    ...shadows.sm,
  },
  tooltipText: { fontFamily: FONT.bold, fontSize: 10, color: colors.white },
  xLabels: { flexDirection: 'row', justifyContent: 'space-between', marginLeft: 26, marginTop: 2 },
  xLabel: { fontFamily: FONT.medium, fontSize: 9, color: colors.muted, flex: 1, textAlign: 'center' },
});
