import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path, Defs, LinearGradient as SvgLinearGradient, Stop } from 'react-native-svg';
import { colors, FONT, gradients, shadows, typography } from '@/theme';

interface LogoProps {
  size?: number;
  showWordmark?: boolean;
  tile?: boolean;
  light?: boolean;
}

/** The NextOrder mark — a shopping bag with a confirmation check. */
export function Logo({ size = 40, showWordmark = false, tile = true, light = false }: LogoProps) {
  const stroke = light ? '#FFFFFF' : 'url(#logoGradient)';
  const tileColors = light ? [colors.white, colors.sky] as const : gradients.primary;

  const glyph = (
    <Svg width={size * 0.66} height={size * 0.66} viewBox="0 0 120 120">
      <Defs>
        <SvgLinearGradient id="logoGradient" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor={light ? '#FFFFFF' : '#58C0C7'} />
          <Stop offset="100%" stopColor={light ? '#FFFFFF' : '#1B75C2'} />
        </SvgLinearGradient>
      </Defs>
      <Path d="M30 47h60l-5 51H35L30 47Z" fill="none" stroke={stroke} strokeWidth={8} strokeLinejoin="round" />
      <Path d="M48 47V37a12 12 0 0 1 24 0v10" fill="none" stroke={stroke} strokeWidth={8} strokeLinecap="round" />
      <Path d="m50 73 8 8 15-18" fill="none" stroke={stroke} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );

  return (
    <View style={styles.row}>
      <View
        style={[
          styles.mark,
          { width: size, height: size, borderRadius: size * 0.3 },
          !tile && styles.plainMark,
        ]}
      >
        {tile ? (
          <LinearGradient
            colors={[...tileColors]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[styles.fill, { borderRadius: size * 0.3 }]}
          >
            <View style={styles.logoGloss} pointerEvents="none" />
            {glyph}
          </LinearGradient>
        ) : (
          <View style={[styles.fill, { borderRadius: size * 0.3 }]}>{glyph}</View>
        )}
      </View>
      {showWordmark && (
        <Text style={[styles.wordmark, { ...typography.h1, fontSize: size * 0.52, color: light ? colors.white : colors.textStrong }]}>
          NextOrder
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.55)',
    ...shadows.icon,
  },
  plainMark: { backgroundColor: 'transparent', borderColor: colors.border, ...shadows.sm },
  fill: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  logoGloss: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '46%',
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderBottomLeftRadius: 999,
    borderBottomRightRadius: 999,
  },
  wordmark: { fontFamily: FONT.extraBold, letterSpacing: -0.8 },
});
