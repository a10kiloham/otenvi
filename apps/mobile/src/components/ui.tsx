import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardVisible } from '@/hooks/useKeyboardVisible';
import { radius, space, useTheme } from '@/lib/theme';

export function Screen({ children, style, padded = true }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const t = useTheme();
  return <View style={[{ flex: 1, backgroundColor: t.bg }, padded && { paddingHorizontal: space.lg }, style]}>{children}</View>;
}

export function Txt({ children, muted, size = 15, weight, style, numberOfLines, mono, color, ellipsizeMode }: { children: React.ReactNode; muted?: boolean; size?: number; weight?: TextStyle['fontWeight']; style?: StyleProp<TextStyle>; numberOfLines?: number; mono?: boolean; color?: string; /** where a one-line text is cut when it does not fit: `head` keeps the end */ ellipsizeMode?: 'head' | 'tail' }) {
  const t = useTheme();
  return (
    <Text numberOfLines={numberOfLines} ellipsizeMode={ellipsizeMode} style={[{ color: color ?? (muted ? t.muted : t.text), fontSize: size, fontWeight: weight, fontFamily: mono ? 'Menlo' : undefined, flexShrink: 1 }, style]}>
      {children}
    </Text>
  );
}

/**
 * A container's name as lists show it: the code on its label first, in the accent colour (the colour
 * of the "Add item" button), then the name: "US-B001 - Teal 64L Box". One line; when it does not fit,
 * the end of the name is cut. Without a code it is just the name.
 */
export function CodedName({ code, name }: { code?: string | null; name: string }) {
  const t = useTheme();
  return (
    <Txt size={16} weight="600" numberOfLines={1}>
      {code ? <Text style={{ color: t.accent }}>{code}</Text> : null}
      {code ? ' - ' : null}
      {name}
    </Txt>
  );
}

export function Title({ children, style, large }: { children: React.ReactNode; style?: StyleProp<TextStyle>; large?: boolean }) {
  return <Txt size={large ? 30 : 22} weight={large ? '800' : '700'} numberOfLines={1} style={style}>{children}</Txt>;
}

export function Section({ title, children, right, style }: { title?: string; children?: React.ReactNode; right?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[{ marginTop: space.xl }, style]}>
      {(title || right) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, marginBottom: space.sm, paddingHorizontal: 4 }}>
          {title ? <Txt size={13} weight="600" numberOfLines={1} style={{ color: t.muted, textTransform: 'uppercase', letterSpacing: 0.6 }}>{title}</Txt> : <View />}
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

/** `destructive`: an ordinary button with red wording, for a delete that still asks before it does anything; `danger`: solid red, the delete itself. */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'destructive';

export function Button({ title, icon, variant = 'secondary', loading, disabled, style, small, ...rest }: PressableProps & { title?: string; icon?: keyof typeof Ionicons.glyphMap; variant?: ButtonVariant; loading?: boolean; style?: StyleProp<ViewStyle>; small?: boolean }) {
  const t = useTheme();
  const bg = variant === 'primary' ? t.accent : variant === 'danger' ? t.danger : variant === 'ghost' ? 'transparent' : t.elevated;
  const fg = variant === 'primary' ? t.accentText : variant === 'danger' ? '#fff' : variant === 'destructive' ? t.danger : t.text;
  return (
    <Pressable
      disabled={disabled || loading}
      {...rest}
      style={({ pressed }) => [
        { backgroundColor: bg, borderRadius: small ? radius.md : 12, minHeight: small ? 34 : 48, paddingVertical: small ? 6 : 10, paddingHorizontal: small ? 12 : 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: disabled ? 0.5 : pressed ? 0.75 : 1 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={small ? 16 : 18} color={fg} /> : null}
      {title ? <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color: fg, fontWeight: '600', fontSize: small ? 14 : 16, flexShrink: 1 }}>{title}</Text> : null}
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
        { backgroundColor: selected ? t.chipSelected : t.chip, borderRadius: radius.pill, paddingVertical: small ? 6 : 8, paddingHorizontal: small ? 11 : 13, flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: selected ? t.accent : 'transparent', opacity: pressed ? 0.7 : 1, maxWidth: '100%' },
        style,
      ]}
    >
      {icon ? <Ionicons name={icon} size={14} color={selected ? t.accent : t.muted} /> : null}
      <Txt size={small ? 13 : 15} weight={selected ? '600' : '400'} muted={muted && !selected} numberOfLines={1}>{label}</Txt>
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
      <Txt weight="600" style={{ textAlign: 'center' }}>{title}</Txt>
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

/** Square tinted tile holding an icon: the leading element of a list row. */
export function IconTile({ name, size = 40, tone = 'accent' }: { name: keyof typeof Ionicons.glyphMap; size?: number; tone?: 'accent' | 'muted' | 'danger' }) {
  const t = useTheme();
  const color = tone === 'accent' ? t.accent : tone === 'danger' ? t.danger : t.muted;
  return (
    <View style={{ width: size, height: size, borderRadius: 10, backgroundColor: tone === 'accent' ? t.chipSelected : t.elevated, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={name} size={Math.round(size * 0.5)} color={color} />
    </View>
  );
}

/**
 * One list row: a bold one-line title and at most one muted line under it. The text block takes the
 * free width and truncates; whatever sits on the right keeps its own width, so nothing can overlap.
 */
export function Cell({ title, code, subtitle, left, right, chevron, onPress, onPressIn, onLongPress, destructive, titleLines = 1, subtitleLines = 1, subtitleKeepsEnd, flat, selected }: { title: string; /** a container's code, shown in the accent colour in front of the title (the title is then one line) */ code?: string | null; subtitle?: string | null; left?: React.ReactNode; right?: React.ReactNode; chevron?: boolean; onPress?: () => void; onPressIn?: () => void; onLongPress?: () => void; destructive?: boolean; titleLines?: number; subtitleLines?: number; /** when the muted line is too long, cut its start, not its end (a path: the last part matters most) */ subtitleKeepsEnd?: boolean; /** full-width row on the screen background (not inside a Group) */ flat?: boolean; /** the list is in select mode: a tick box leads the row, ticked or not (leave undefined otherwise) */ selected?: boolean }) {
  const t = useTheme();
  const selecting = selected !== undefined;
  const showChevron = !selecting && (chevron ?? !!onPress);
  return (
    <Pressable onPress={onPress} onPressIn={onPressIn} onLongPress={onLongPress} disabled={!onPress && !onLongPress} accessibilityState={selecting ? { selected } : undefined} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 58, paddingVertical: 10, paddingHorizontal: flat ? space.lg : 14, backgroundColor: pressed ? t.elevated : flat ? t.bg : t.card })}>
      {selecting ? <SelectMark on={!!selected} /> : null}
      {left}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        {code ? <CodedName code={code} name={title} /> : <Txt size={16} weight="600" numberOfLines={titleLines} color={destructive ? t.danger : undefined}>{title}</Txt>}
        {subtitle ? <Txt muted size={13} numberOfLines={subtitleLines} ellipsizeMode={subtitleKeepsEnd && subtitleLines === 1 ? 'head' : undefined}>{subtitle}</Txt> : null}
      </View>
      {right ? <View style={{ flexShrink: 0, maxWidth: '40%', alignItems: 'flex-end' }}>{right}</View> : null}
      {showChevron && !destructive ? <Ionicons name="chevron-forward" size={16} color={t.muted} style={{ opacity: 0.55 }} /> : null}
    </Pressable>
  );
}

/** Width a select-mode tick box adds in front of a row (the mark plus the gap after it). */
export const SELECT_MARK_SPACE = 24 + space.md;

/** The tick box that leads a row in select mode. */
export function SelectMark({ on }: { on: boolean }) {
  const t = useTheme();
  return <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? t.accent : t.muted} style={{ width: 24 }} />;
}

/** A short text action, e.g. "Select" at the right of a section heading. */
export function LinkButton({ title, onPress, hitSlop = 10 }: { title: string; onPress?: () => void; /** how far around the words a touch still counts */ hitSlop?: number }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} hitSlop={hitSlop} accessibilityRole="button" style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, flexShrink: 0 })}>
      <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: t.accent, fontSize: 14, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
}

/** Rounded card that stacks rows with hairline separators (the iOS grouped-list look). */
export function Group({ children, style, inset = 66 }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; /** where the separators start, from the left */ inset?: number }) {
  const t = useTheme();
  const kids = React.Children.toArray(children);
  return (
    <View style={[{ backgroundColor: t.card, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, overflow: 'hidden' }, style]}>
      {kids.map((k, i) => (
        <React.Fragment key={(k as { key?: string | null }).key ?? i}>
          {i > 0 ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.border, marginLeft: inset }} /> : null}
          {k}
        </React.Fragment>
      ))}
    </View>
  );
}

/**
 * Square-ish action with the icon above a short label; a row of these replaces cramped button rows.
 * The label always has room for two lines, so in a row of tiles every icon sits at the same height
 * whether its own label takes one line or two.
 */
export function ActionTile({ icon, label, onPress, loading, disabled }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress?: () => void; loading?: boolean; disabled?: boolean }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled || loading} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ flex: 1, minHeight: 84, borderRadius: radius.lg, backgroundColor: t.card, borderWidth: StyleSheet.hairlineWidth, borderColor: t.border, alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 4, opacity: disabled ? 0.5 : pressed ? 0.6 : 1 })}>
      <View style={{ height: 24, justifyContent: 'center' }}>{loading ? <ActivityIndicator color={t.accent} /> : <Ionicons name={icon} size={22} color={t.accent} />}</View>
      <View style={{ height: 30, justifyContent: 'center' }}>
        <Text numberOfLines={2} maxFontSizeMultiplier={1.2} style={{ color: t.text, fontSize: 12, fontWeight: '600', textAlign: 'center', lineHeight: 15 }}>{label}</Text>
      </View>
    </Pressable>
  );
}

/** A labelled form field: small caption, the control, optional help line. */
export function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Txt size={13} weight="600" muted>{label}</Txt>
      {children}
      {help ? <Txt size={12} muted>{help}</Txt> : null}
    </View>
  );
}

/** Bar of actions pinned to the bottom of a screen; stacks its children, clear of the home indicator. */
export function BottomBar({ children, aboveTabs }: { children: React.ReactNode; /** on a tab page: the tab bar underneath already clears the home indicator */ aboveTabs?: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardVisible(); // with the keyboard up the home-indicator gap is not needed
  return <View style={{ paddingHorizontal: space.lg, paddingTop: 10, paddingBottom: (keyboard || aboveTabs ? 0 : insets.bottom) + 10, backgroundColor: t.card, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.border, gap: space.sm }}>{children}</View>;
}

export function ListRow({ title, subtitle, right, left, onPress, onPressIn, onLongPress }: { title: string; subtitle?: string; right?: React.ReactNode; left?: React.ReactNode; onPress?: () => void; onPressIn?: () => void; onLongPress?: () => void }) {
  return <Cell title={title} subtitle={subtitle} right={right} left={left} onPress={onPress} onPressIn={onPressIn} onLongPress={onLongPress} chevron={false} />;
}

export function Badge({ text, tone = 'muted' }: { text: string; tone?: 'muted' | 'accent' | 'success' | 'danger' }) {
  const t = useTheme();
  const color = tone === 'accent' ? t.accent : tone === 'success' ? t.success : tone === 'danger' ? t.danger : t.muted;
  return (
    <View style={{ borderRadius: radius.sm, borderWidth: 1, borderColor: color, paddingHorizontal: 6, paddingVertical: 1, maxWidth: 180 }}>
      <Txt size={11} weight="600" color={color} numberOfLines={1}>{text}</Txt>
    </View>
  );
}

export function KV({ k, v }: { k: string; v: string }) {
  return (
    <Row align="flex-start" gap={space.md} style={{ paddingVertical: 6 }}>
      <Txt muted size={14} numberOfLines={2} style={{ maxWidth: '45%' }}>{k}</Txt>
      <Txt size={14} weight="500" style={{ flex: 1, textAlign: 'right' }} numberOfLines={3}>{v}</Txt>
    </Row>
  );
}
