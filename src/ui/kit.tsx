import { MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { BRAND, C, F, R, severityColor } from '../theme';

export type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];
export const Icon = MaterialCommunityIcons;

/** Wide-tracked wordmark, Rods-style, in MMS colours */
export function Wordmark({ size = 18 }: { size?: number }) {
  const [a, b] = BRAND.name.split(' ');
  return (
    <Text style={{ fontFamily: F.display, fontSize: size, letterSpacing: size * 0.28, color: C.text }}>
      {a}
      <Text style={{ color: C.accent }}> {b}</Text>
    </Text>
  );
}

/** small letter-spaced accent label above headings ("PASSENGER FEATURE") */
export function Label({ children, icon, style }: { children: string; icon?: IconName; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 6 }, style]}>
      {icon && <Icon name={icon} size={14} color={C.accent} />}
      <Text style={s.label}>{children.toUpperCase()}</Text>
    </View>
  );
}

/** two-tone condensed heading: "CO-DRIVER MODE" with the last word in accent */
export function H({ a, b, size = 34, style }: { a: string; b?: string; size?: number; style?: StyleProp<TextStyle> }) {
  return (
    <Text style={[{ fontFamily: F.display, fontSize: size, lineHeight: size * 1.02, color: C.text, textTransform: 'uppercase' }, style]}>
      {a}
      {b ? <Text style={{ color: C.accent }}> {b}</Text> : null}
    </Text>
  );
}

export function Body({ children, style, dim }: { children: React.ReactNode; style?: StyleProp<TextStyle>; dim?: boolean }) {
  return <Text style={[s.body, dim && { color: C.text60 }, style]}>{children}</Text>;
}

export function Card({ children, style, onPress }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  if (onPress)
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [s.card, pressed && { backgroundColor: C.surfaceHi }, style]}>
        {children}
      </Pressable>
    );
  return <View style={[s.card, style]}>{children}</View>;
}

/** bronze square icon tile used inside feature cards */
export function IconTile({ name, size = 40 }: { name: IconName; size?: number }) {
  return (
    <View style={[s.tile, { width: size, height: size }]}>
      <Icon name={name} size={size * 0.5} color={C.accent} />
    </View>
  );
}

export function FeatureRow({ icon, title, body, right, onPress }: {
  icon: IconName; title: string; body?: string; right?: React.ReactNode; onPress?: () => void;
}) {
  return (
    <Card onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <IconTile name={icon} />
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle}>{title.toUpperCase()}</Text>
        {body ? <Body dim style={{ fontSize: 13, marginTop: 2 }}>{body}</Body> : null}
      </View>
      {right}
    </Card>
  );
}

type BtnKind = 'accent' | 'bronze' | 'ghost' | 'white' | 'danger';
export function Btn({ title, onPress, kind = 'accent', icon, style, disabled, small }: {
  title: string; onPress?: () => void; kind?: BtnKind; icon?: IconName;
  style?: StyleProp<ViewStyle>; disabled?: boolean; small?: boolean;
}) {
  const bg = { accent: C.accent, bronze: C.bronze, ghost: 'transparent', white: '#fff', danger: C.hard }[kind];
  const fg = { accent: C.onAccent, bronze: C.text, ghost: C.text, white: '#111', danger: '#fff' }[kind];
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.btn,
        small && { paddingVertical: 8, paddingHorizontal: 14 },
        { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.85 : 1 },
        kind === 'ghost' && { borderWidth: 1, borderColor: C.borderHi },
        style,
      ]}
    >
      {icon && <Icon name={icon} size={small ? 16 : 20} color={fg} />}
      {title ? <Text style={[s.btnText, small && { fontSize: 15 }, { color: fg }]}>{title.toUpperCase()}</Text> : null}
    </Pressable>
  );
}

/** "· SPEED BUMPS" style chip from the Rods hero */
export function Chip({ icon, text, color = C.accent, active = true, onPress }: {
  icon?: IconName; text: string; color?: string; active?: boolean; onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} style={[s.chip, !active && { opacity: 0.45 }]}>
      {icon ? <Icon name={icon} size={13} color={color} /> : <View style={[s.dot, { backgroundColor: color }]} />}
      <Text style={s.chipText}>{text.toUpperCase()}</Text>
    </Pressable>
  );
}

/** the solid accent callout pill ("MEDIUM LEFT LONG") */
export function CalloutPill({ text, sev, hazard, size = 26, compact }: { text: string; sev: number | null; hazard?: boolean; size?: number; compact?: boolean }) {
  const bg = hazard ? C.hazard : sev == null ? C.accent : severityColor(sev);
  return (
    <View style={[s.pill, { backgroundColor: bg }, compact && { minWidth: 0, alignSelf: 'stretch', paddingHorizontal: 8, paddingVertical: 10 }]}>
      <Text numberOfLines={2} style={{ fontFamily: F.display, fontSize: size, color: hazard ? '#fff' : C.onAccent, textAlign: 'center', letterSpacing: 0.5 }}>
        {text}
      </Text>
    </View>
  );
}

export function Stat({ value, unit, label, color = C.text }: { value: string | number; unit?: string; label: string; color?: string }) {
  return (
    <View style={{ alignItems: 'flex-start' }}>
      <Text style={{ fontFamily: F.display, fontSize: 28, color }}>
        {value}
        {unit ? <Text style={{ fontSize: 14, color: C.text60 }}> {unit}</Text> : null}
      </Text>
      <Text style={s.statLabel}>{label.toUpperCase()}</Text>
    </View>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: {
  value: T; options: { v: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <View style={s.seg}>
      {options.map((o) => (
        <Pressable key={o.v} onPress={() => onChange(o.v)} style={[s.segItem, value === o.v && { backgroundColor: C.accent }]}>
          <Text style={[s.segText, value === o.v && { color: C.onAccent }]}>{o.label.toUpperCase()}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export const s = StyleSheet.create({
  label: { fontFamily: F.displaySemi, fontSize: 13, letterSpacing: 2.6, color: C.accent },
  body: { fontFamily: F.body, fontSize: 15, lineHeight: 22, color: C.text80 },
  card: { backgroundColor: C.surface, borderRadius: R.md, borderWidth: 1, borderColor: C.border, padding: 16 },
  tile: { backgroundColor: C.bronze, borderRadius: R.sm, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: F.display, fontSize: 18, color: C.text, letterSpacing: 0.4 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 14, paddingHorizontal: 20, borderRadius: R.sm },
  btnText: { fontFamily: F.display, fontSize: 18, letterSpacing: 1 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(20,20,20,0.85)', borderColor: C.border, borderWidth: 1, borderRadius: R.pill, paddingHorizontal: 10, paddingVertical: 6 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  chipText: { fontFamily: F.displaySemi, fontSize: 12, letterSpacing: 1.6, color: C.text },
  pill: { borderRadius: R.md, paddingHorizontal: 22, paddingVertical: 14, minWidth: 220, alignItems: 'center' },
  statLabel: { fontFamily: F.displaySemi, fontSize: 11, letterSpacing: 2, color: C.text60, marginTop: -2 },
  seg: { flexDirection: 'row', backgroundColor: C.surfaceHi, borderRadius: R.sm, padding: 3 },
  segItem: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: R.sm - 2 },
  segText: { fontFamily: F.displaySemi, fontSize: 14, letterSpacing: 1.4, color: C.text80 },
});
