import { LinearGradient } from 'expo-linear-gradient';
import { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient as SvgLinear, Polygon, RadialGradient, Rect, Stop } from 'react-native-svg';
import { c, f, g, r, t } from '../theme';
import { Icon, IconName } from './Icon';

// pri = the green gem, one per screen · sec = a glass key · ghost = text only
type Variant = 'pri' | 'sec' | 'ghost';
type Size = 'sm' | 'md' | 'lg' | 'xl';

const sizeStyle: Record<Size, { h: number; px: number; fs: number; radius: number }> = {
  sm: { h: 30, px: 10, fs: 13, radius: r.ctl },
  md: { h: 36, px: 14, fs: 14, radius: r.ctl },
  lg: { h: 44, px: 18, fs: 15, radius: r.ctl },
  xl: { h: 50, px: 22, fs: 16, radius: 10 },
};

export function Button({
  label, onPress, variant = 'pri', size = 'md', icon, full, disabled, loading, color, style,
}: {
  label?: string; onPress?: () => void; variant?: Variant; size?: Size; icon?: IconName;
  full?: boolean; disabled?: boolean; loading?: boolean; color?: string; style?: StyleProp<ViewStyle>;
}) {
  const s = sizeStyle[size];
  const iconOnly = !label;
  // An icon-only button is always a glass key, even when asked as ghost.
  if (iconOnly && variant === 'ghost') variant = 'sec';
  const fg = color ?? (variant === 'pri' ? c.onBrand : variant === 'ghost' ? c.t2 : c.t1);
  const fill =
    variant === 'pri' ? <LinearGradient colors={g.primary} style={StyleSheet.absoluteFill} />
      : variant === 'sec' ? <LinearGradient colors={g.key} start={{ x: 0.2, y: 0 }} end={{ x: 0.35, y: 1 }} style={StyleSheet.absoluteFill} />
        : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        {
          height: s.h, borderRadius: s.radius,
          paddingHorizontal: iconOnly ? 0 : s.px, width: iconOnly ? s.h : full ? '100%' : undefined,
          opacity: disabled ? 0.45 : 1,
          transform: [{ scale: pressed ? 0.97 : 1 }],
        },
        variant === 'sec' && styles.key,
        variant === 'pri' && styles.gem,
        variant === 'ghost' && pressed && { backgroundColor: 'rgba(255,255,255,0.07)' },
        style,
      ]}>
      {fill}
      {loading ? <ActivityIndicator color={fg} size="small" /> : icon ? <View><Icon name={icon} size={size === 'sm' ? 15 : 18} color={fg} /></View> : null}
      {label ? <Text style={{ color: fg, fontFamily: f.semibold, fontSize: s.fs }}>{label}</Text> : null}
    </Pressable>
  );
}

// The Invade mark (a cut gem) and the product name.
export function Logo({ size = 18 }: { size?: number }) {
  const m = size + 4;
  return (
    <View style={styles.row}>
      <Svg width={m} height={m} viewBox="0 0 22 22">
        <Defs>
          <SvgLinear id="gem" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.gemTop} />
            <Stop offset="1" stopColor={c.gemBottom} />
          </SvgLinear>
        </Defs>
        <Polygon points="0,0 22,4 22,22 0,18" fill="url(#gem)" />
      </Svg>
      <Text style={{ color: c.t1, fontFamily: f.bold, fontSize: size, letterSpacing: -0.4 }}>LoL Watch</Text>
    </View>
  );
}

// The ground: ink lit by one soft light from the top right.
export function Ground({ children, style }: { children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flex: 1, backgroundColor: c.bg }, style]}>
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <RadialGradient id="light" cx="80%" cy="-14%" r="85%" fx="80%" fy="-14%">
            <Stop offset="0" stopColor={c.brand} stopOpacity={0.21} />
            <Stop offset="0.25" stopColor={c.brand} stopOpacity={0.15} />
            <Stop offset="0.56" stopColor={c.brand} stopOpacity={0.055} />
            <Stop offset="0.88" stopColor={c.brand} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#light)" />
      </Svg>
      {children}
    </View>
  );
}

export function LiveTag() {
  return (
    <View style={[styles.chip, { backgroundColor: c.brand }]}>
      <View style={[styles.dot, { backgroundColor: c.onBrand }]} />
      <Text style={{ color: c.onBrand, fontFamily: f.bold, fontSize: 12 }}>En direct</Text>
    </View>
  );
}

export function Tag({ children, icon, mono }: { children: ReactNode; icon?: IconName; mono?: boolean }) {
  return (
    <View style={[styles.chip, { backgroundColor: g.float }]}>
      {icon ? <Icon name={icon} size={12} color={c.t1} /> : null}
      <Text style={{ color: c.t1, fontFamily: mono ? f.mono : f.semibold, fontSize: 11.5 }}>{children}</Text>
    </View>
  );
}

const badgeTone = {
  neutral: { bg: c.s3, fg: c.t2 },
  ok: { bg: c.brandA16, fg: c.brandHi },
  warn: { bg: c.warnA12, fg: c.warn },
  err: { bg: c.lossA12, fg: c.loss },
};

export function Badge({ label, tone = 'neutral', dot }: { label: string; tone?: keyof typeof badgeTone; dot?: boolean }) {
  const b = badgeTone[tone];
  return (
    <View style={[styles.chip, { backgroundColor: b.bg, paddingHorizontal: 8 }]}>
      {dot ? <View style={[styles.dot, { backgroundColor: b.fg }]} /> : null}
      <Text style={{ color: b.fg, fontFamily: f.semibold, fontSize: 12 }}>{label}</Text>
    </View>
  );
}

// A sheet: translucent surface, lit top edge, 12 px radius. Never nest sheets.
export function Panel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.panel, style]}>{children}</View>;
}

// A pressed-in well, for inputs and read-only values.
export const well: ViewStyle = { backgroundColor: c.inset, borderRadius: r.ctl, borderWidth: 1, borderColor: c.line, borderTopColor: 'rgba(0,0,0,0.5)' };

export function Hr({ inset = 0 }: { inset?: number }) {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line2, marginLeft: inset }} />;
}

// One label/value line inside a Panel.
export function Row({ icon, label, value, mono, valueColor }: { icon?: IconName; label: string; value: string; mono?: boolean; valueColor?: string }) {
  return (
    <View style={styles.mrow}>
      {icon ? <Icon name={icon} size={16} color={c.t3} /> : null}
      <Text style={[t.s, { flex: 1 }]}>{label}</Text>
      <Text numberOfLines={1} style={[mono ? { fontFamily: f.mono, fontSize: 12 } : [t.s, { fontFamily: f.semibold }], { color: valueColor ?? c.t1, flexShrink: 1, fontVariant: ['tabular-nums'] }]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, overflow: 'hidden' },
  key: { backgroundColor: g.keyBase, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)', borderTopColor: g.keyRim, borderLeftColor: 'rgba(255,255,255,0.1)' },
  gem: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.35)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 22, paddingHorizontal: 7, borderRadius: r.sm, alignSelf: 'flex-start' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  panel: { backgroundColor: c.s1, borderRadius: r.md, borderTopWidth: 1, borderTopColor: c.hi },
  mrow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingHorizontal: 14 },
});
