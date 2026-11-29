import React, { forwardRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

type Point = { x: number; y: number };
type Props = ViewProps & {
  colors: readonly string[];
  locations?: readonly number[];
  start?: Point;
  end?: Point;
  style?: StyleProp<ViewStyle>;
};

/** The original gradient API rendered as a browser-native CSS gradient. */
export const LinearGradient = forwardRef<React.ElementRef<typeof View>, Props>(function LinearGradient(
  { colors, locations, start = { x: 0.5, y: 0 }, end = { x: 0.5, y: 1 }, style, ...props }, ref,
) {
  const angle = Math.atan2(end.x - start.x, -(end.y - start.y)) * 180 / Math.PI;
  const stops = colors.map((color, index) =>
    locations?.[index] === undefined ? color : color + ' ' + locations[index] * 100 + '%',
  ).join(', ');
  const gradient = {
    backgroundImage: 'linear-gradient(' + angle + 'deg, ' + stops + ')',
  } as ViewStyle;
  return <View {...props} ref={ref} style={[StyleSheet.flatten(style), gradient]} />;
});

