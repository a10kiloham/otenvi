import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { radius, space, useTheme } from '@/lib/theme';

export function Screen({ children, style, padded = true }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const t = useTheme();
  return <View style={[{ flex: 1, backgroundColor: t.bg }, padded && { paddingHorizontal: space.lg }, style]}>{children}</View>;
}

export function Txt({ children, muted, size = 15, weight, style, numberOfLines, mono, color }: { children: React.ReactNode; muted?: boolean; size?: number; weight?: TextStyle['fontWeight']; style?: StyleProp<TextStyle>; numberOfLines?: number; mono?: boolean; color?: string }) {
  const t = useTheme();
  return (
    <Text numberOfLines={numberOfLines} style={[{ color: color ?? (muted ? t.muted : t.text), fontSize: size, fontWeight: weight, fontFamily: mono ? 'Menlo' : undefined }, style]}>
      {children}
    </Text>
  );
}

export function Title({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Txt size={22} weight="700" style={style}>{children}</Txt>;
}

export function Section({ title, children, right, style }: { title?: string; children?: React.ReactNode; right?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[{ marginTop: space.lg }, style]}>
      {(title || right) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm }}>
          {title ? <Txt size={13} weight="600" style={{ color: t.muted, textTransform: 'uppercase', letterSpacing: 0.6 }}>{title}</Txt> : <View />}
          {right}
        </View>
      )}
      {children}
    </View>
  );
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const t = useTheme();
  const base: ViewStyle = { backgroundColor: t.card, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, padding: space.md };
  if (onPress) {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [base, pressed && { opacity: 0.7 }, style]}>
        {children}
      </Pressable>
    );
  }
  return <View style={[base, style]}>{children}</View>;
}

export function Row({ children, style, gap = space.sm, align = 'center' }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; gap?: number; align?: ViewStyle['alignItems'] }) {
  return <View style={[{ flexDirection: 'row', alignItems: align, gap }, style]}>{children}</View>;
}

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({ title, icon, variant = 'secondary', loading, disabled, style, small, ...rest }: PressableProps & { title?: string; icon?: keyof typeof Ionicons.glyphMap; variant?: ButtonVariant; loading?: boolean; style?: StyleProp<ViewStyle>; small?: boolean }) {
  const t = useTheme();
  const bg = variant === 'primary' ? t.accent : variant === 'danger' ? t.danger : variant === 'ghost' ? 'transparent' : t.elevated;
  const fg = variant === 'primary' ? t.accentText : variant === 'danger' ? '#fff' : t.text;
  return (
    <Pressable
      disabled={disabled || loading}
      {...rest}
      style={({ pressed }) => [
        { backgroundColor: bg, borderRadius: radius.md, paddingVertical: small ? 6 : 12, paddingHorizontal: small ? 10 : 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: disabled ? 0.5 : pressed ? 0.75 : 1 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={small ? 16 : 18} color={fg} /> : null}
      {title ? <Txt weight="600" size={small ? 14 : 16} color={fg}>{title}</Txt> : null}
    </Pressable>
  );
}

export function IconButton({ name, onPress, size = 22, color, style, bg }: { name: keyof typeof Ionicons.glyphMap; onPress?: () => void; size?: number; color?: string; style?: StyleProp<ViewStyle>; bg?: string }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={8} style={({ pressed }) => [{ padding: 8, borderRadius: radius.pill, backgroundColor: bg, opacity: pressed ? 0.6 : 1 }, style]}>
      <Ionicons name={name} size={size} color={color ?? t.text} />
    </Pressable>
  );
}

export function Chip({ label, selected, onPress, icon, style, small, muted }: { label: string; selected?: boolean; onPress?: () => void; icon?: keyof typeof Ionicons.glyphMap; style?: StyleProp<ViewStyle>; small?: boolean; muted?: boolean }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        { backgroundColor: selected ? t.chipSelected : t.chip, borderRadius: radius.pill, paddingVertical: small ? 5 : 8, paddingHorizontal: small ? 10 : 13, flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: selected ? t.accent : 'transparent', opacity: pressed ? 0.7 : 1 },
        style,
      ]}
    >
      {icon ? <Ionicons name={icon} size={14} color={selected ? t.accent : t.muted} /> : null}
      <Txt size={small ? 13 : 15} weight={selected ? '600' : '400'} muted={muted && !selected}>{label}</Txt>
    </Pressable>
  );
}

export function Input(props: TextInputProps & { style?: StyleProp<TextStyle>; ref?: React.Ref<React.ComponentRef<typeof TextInput>> }) {
  const t = useTheme();
  return (
    <TextInput
      placeholderTextColor={t.muted}
      {...props}
      style={[{ backgroundColor: t.elevated, color: t.text, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, borderWidth: 1, borderColor: t.border }, props.style]}
    />
  );
}

export function Divider() {
  const t = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border, marginVertical: space.sm }} />;
}

export function Empty({ icon = 'cube-outline', title, hint }: { icon?: keyof typeof Ionicons.glyphMap; title: string; hint?: string }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', padding: space.xl, gap: space.sm }}>
      <Ionicons name={icon} size={40} color={t.muted} />
      <Txt weight="600">{title}</Txt>
      {hint ? <Txt muted size={13} style={{ textAlign: 'center' }}>{hint}</Txt> : null}
    </View>
  );
}

export function Loading({ text }: { text?: string }) {
  return (
    <View style={{ alignItems: 'center', padding: space.xl, gap: space.sm }}>
      <ActivityIndicator />
      {text ? <Txt muted size={13}>{text}</Txt> : null}
    </View>
  );
}

export function ListRow({ title, subtitle, right, left, onPress, onPressIn, onLongPress }: { title: string; subtitle?: string; right?: React.ReactNode; left?: React.ReactNode; onPress?: () => void; onPressIn?: () => void; onLongPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} onPressIn={onPressIn} onLongPress={onLongPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingHorizontal: space.lg, backgroundColor: pressed ? t.elevated : 'transparent' })}>
      {left}
      <View style={{ flex: 1 }}>
        <Txt weight="600" numberOfLines={1}>{title}</Txt>
        {subtitle ? <Txt muted size={13} numberOfLines={1}>{subtitle}</Txt> : null}
      </View>
      {right}
    </Pressable>
  );
}

export function Badge({ text, tone = 'muted' }: { text: string; tone?: 'muted' | 'accent' | 'success' | 'danger' }) {
  const t = useTheme();
  const color = tone === 'accent' ? t.accent : tone === 'success' ? t.success : tone === 'danger' ? t.danger : t.muted;
  return (
    <View style={{ borderRadius: radius.sm, borderWidth: 1, borderColor: color, paddingHorizontal: 6, paddingVertical: 1 }}>
      <Txt size={11} weight="600" color={color}>{text}</Txt>
    </View>
  );
}

export function KV({ k, v }: { k: string; v: string }) {
  return (
    <Row style={{ justifyContent: 'space-between', paddingVertical: 6 }}>
      <Txt muted size={14}>{k}</Txt>
      <Txt size={14} weight="500" style={{ flexShrink: 1, textAlign: 'right' }} numberOfLines={2}>{v}</Txt>
    </Row>
  );
}
