/**
 * Label preview: Labelary PNG from the server; falls back to the local SVG render when the PNG
 * route is unavailable (503 when Labelary is unreachable, or 404 while the label milestone lands).
 */
import { Image } from 'expo-image';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { api } from '@/api/client';
import { imageHeaders, labelPreviewUrl } from '@/api/endpoints';
import { svgForNative } from '@/lib/svg-text';
import { radius, useTheme } from '@/lib/theme';
import { Loading, Txt } from './ui';

export function LabelPreview({ kind, id, sizeId, width = 240, aspect }: { kind: 'item' | 'container'; id: string; sizeId?: string | null; width?: number; aspect?: number }) {
  const t = useTheme();
  const [svg, setSvg] = useState<string | null>(null);
  const [state, setState] = useState<'png' | 'svg' | 'none' | 'loading'>('png');
  const png = labelPreviewUrl(kind, id, sizeId, 'png');
  const h = width / (aspect ?? 1);

  useEffect(() => {
    setState('png');
    setSvg(null);
  }, [png]);

  const loadSvg = async () => {
    setState('loading');
    try {
      const text = await api<string>(`/api/labels/${kind}/${id}.svg${sizeId ? `?size=${encodeURIComponent(sizeId)}` : ''}`, { headers: { Accept: 'image/svg+xml' } });
      if (typeof text === 'string' && text.includes('<svg')) {
        setSvg(svgForNative(text));
        setState('svg');
      } else setState('none');
    } catch {
      setState('none');
    }
  };

  return (
    <View style={{ width, height: h, borderRadius: radius.sm, backgroundColor: '#fff', borderWidth: 1, borderColor: t.border, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      {state === 'png' ? <Image source={{ uri: png, headers: imageHeaders() }} style={{ width, height: h }} contentFit="contain" cachePolicy="none" onError={loadSvg} /> : null}
      {state === 'loading' ? <Loading /> : null}
      {state === 'svg' && svg ? <SvgXml xml={svg} width={width} height={h} /> : null}
      {state === 'none' ? <Txt muted size={12}>Preview unavailable</Txt> : null}
    </View>
  );
}
