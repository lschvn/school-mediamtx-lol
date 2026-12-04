import { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { c, f, r, t } from '../theme';
import { Icon, IconName, Mark } from './Icon';
import { riftXml } from './riftXml';

type Variant = 'pri' | 'sec' | 'ghost' | 'line';
type Size = 'sm' | 'md' | 'lg' | 'xl';

const variantStyle: Record<Variant, { bg: string; fg: string; border?: string }> = {
  pri: { bg: c.t1, fg: c.inv },
  sec: { bg: c.s3, fg: c.t1, border: c.line2 },
  ghost: { bg: 'transparent', fg: c.t2 },
  line: { bg: 'transparent', fg: c.t1, border: c.line2 },
};

const sizeStyle: Record<Size, { h: number; px: number; fs: number; radius: number }> = {
  sm: { h: 28, px: 10, fs: 12, radius: r.r2 },
  md: { h: 36, px: 14, fs: 13, radius: r.r2 },
  lg: { h: 44, px: 20, fs: 14, radius: r.r2 },
  xl: { h: 52, px: 24, fs: 15, radius: 8 },
};

export function Button({
  label, onPress, variant = 'pri', size = 'md', icon, full, disabled, loading, color, style,
}: {
  label?: string; onPress?: () => void; variant?: Variant; size?: Size; icon?: IconName;
  full?: boolean; disabled?: boolean; loading?: boolean; color?: string; style?: StyleProp<ViewStyle>;
}) {
  const v = variantStyle[variant];
  const s = sizeStyle[size];
  const fg = color ?? v.fg;
  const iconOnly = !label;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        {
          height: s.h, borderRadius: s.radius, backgroundColor: v.bg,
          paddingHorizontal: iconOnly ? 0 : s.px, width: iconOnly ? s.h : full ? '100%' : undefined,
          borderWidth: v.border ? 1 : 0, borderColor: v.border,
          opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
        },
        style,
      ]}>
      {loading ? <ActivityIndicator color={fg} size="small" /> : icon ? <Icon name={icon} size={size === 'sm' ? 14 : 18} color={fg} /> : null}
      {label ? <Text style={{ color: fg, fontFamily: f.medium, fontSize: s.fs }}>{label}</Text> : null}
    </Pressable>
  );
}

export function Logo({ size = 14 }: { size?: number }) {
  return (
    <View style={styles.row}>
      <Mark size={size + 8} color={c.t1} />
      <Text style={{ color: c.t1, fontFamily: f.semibold, fontSize: size, letterSpacing: size * 0.2 }}>WARD</Text>
    </View>
  );
}

export function LiveTag() {
  return (
    <View style={[styles.chip, { backgroundColor: c.live }]}>
      <View style={styles.liveDot} />
      <Text style={styles.liveText}>LIVE</Text>
    </View>
  );
}

export function Tag({ children, icon, mono }: { children: ReactNode; icon?: IconName; mono?: boolean }) {
  return (
    <View style={[styles.chip, { backgroundColor: 'rgba(8,8,10,0.82)' }]}>
      {icon ? <Icon name={icon} size={12} color={c.t1} /> : null}
      <Text style={{ color: c.t1, fontFamily: mono ? f.mono : f.medium, fontSize: 11 }}>{children}</Text>
    </View>
  );
}

const badgeTone = {
  neutral: { bg: c.s3, fg: c.t2 },
  ok: { bg: 'rgba(61,214,140,0.12)', fg: c.ok },
  warn: { bg: 'rgba(245,181,68,0.14)', fg: c.warn },
  err: { bg: 'rgba(255,102,112,0.13)', fg: c.red },
};

export function Badge({ label, tone = 'neutral', dot }: { label: string; tone?: keyof typeof badgeTone; dot?: boolean }) {
  const b = badgeTone[tone];
  return (
    <View style={[styles.chip, { backgroundColor: b.bg, paddingHorizontal: 7 }]}>
      {dot ? <View style={[styles.dot, { backgroundColor: b.fg }]} /> : null}
      <Text style={{ color: b.fg, fontFamily: f.medium, fontSize: 11 }}>{label}</Text>
    </View>
  );
}

export function Panel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.panel, style]}>{children}</View>;
}

export function Hr({ inset = 0 }: { inset?: number }) {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.line2, marginLeft: inset }} />;
}

// One label/value line inside a Panel, like the mockup's settings and stats rows.
export function Row({ icon, label, value, mono, valueColor }: { icon?: IconName; label: string; value: string; mono?: boolean; valueColor?: string }) {
  return (
    <View style={styles.mrow}>
      {icon ? <Icon name={icon} size={16} color={c.t3} /> : null}
      <Text style={[t.s, { color: c.t2, flex: 1 }]}>{label}</Text>
      <Text numberOfLines={1} style={[mono ? { fontFamily: f.mono, fontSize: 12 } : t.s, { color: valueColor ?? c.t1, flexShrink: 1 }]}>
        {value}
      </Text>
    </View>
  );
}

// The map backdrop the mockup uses behind the welcome hero and empty players.
export function Rift({ opacity = 1, scale = 1 }: { opacity?: number; scale?: number }) {
  return (
    <View style={[StyleSheet.absoluteFill, { opacity, overflow: 'hidden' }]} pointerEvents="none">
      <View style={[StyleSheet.absoluteFill, { transform: [{ scale }] }]}>
        <SvgXml xml={riftXml} width="100%" height="100%" preserveAspectRatio="xMidYMid slice" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 20, paddingHorizontal: 6, borderRadius: r.r1, alignSelf: 'flex-start' },
  liveDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#fff' },
  liveText: { color: '#fff', fontFamily: f.monoBold, fontSize: 10.5, letterSpacing: 0.6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  panel: { backgroundColor: c.s1, borderRadius: r.r3, borderWidth: 1, borderColor: c.line },
  mrow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingHorizontal: 14 },
});
