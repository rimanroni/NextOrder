import React from 'react';
import { Image as NativeImage, type ImageProps as NativeImageProps } from 'react-native';

type Props = Omit<NativeImageProps, 'source'> & {
  source?: NativeImageProps['source'] | string;
  contentFit?: 'contain' | 'cover' | 'fill' | 'none' | 'scale-down';
  transition?: number;
  cachePolicy?: string;
};
export function Image({ source, contentFit = 'cover', transition: _transition, cachePolicy: _cachePolicy, ...props }: Props) {
  const resizeMode = contentFit === 'contain' || contentFit === 'scale-down' ? 'contain' : contentFit === 'fill' ? 'stretch' : contentFit === 'none' ? 'center' : 'cover';
  return <NativeImage {...props} source={typeof source === 'string' ? { uri: source } : source} resizeMode={resizeMode} />;
}

