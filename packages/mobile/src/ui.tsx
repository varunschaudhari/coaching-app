import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode, Ref } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputInstance,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { initials } from './logic';
import { useInStack } from './nav';
import { ink, radius, shadow, space, tones, useTheme, type Tone } from './theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export function Icon({
  name,
  size = 20,
  color = ink[600],
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  return <Ionicons name={name} size={size} color={color} />;
}

// ---------------- Text ----------------

type Variant = 'display' | 'title' | 'heading' | 'body' | 'small' | 'label' | 'caption';
const textStyles: Record<Variant, TextStyle> = {
  display: { fontSize: 28, fontWeight: '700', letterSpacing: -0.5, color: ink[900] },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.3, color: ink[900] },
  heading: { fontSize: 17, fontWeight: '600', color: ink[900] },
  body: { fontSize: 15, lineHeight: 22, color: ink[800] },
  small: { fontSize: 13, lineHeight: 18, color: ink[600] },
  label: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: ink[500],
  },
  caption: { fontSize: 12, color: ink[500] },
};

export function T({
  v = 'body',
  style,
  children,
  numberOfLines,
  color,
}: {
  v?: Variant;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  numberOfLines?: number;
  color?: string;
}) {
  return (
    <Text
      style={[textStyles[v], color ? { color } : null, style]}
      numberOfLines={numberOfLines}
      maxFontSizeMultiplier={1.4}
    >
      {children}
    </Text>
  );
}

// ---------------- Layout ----------------

export function Screen({
  title,
  subtitle,
  right,
  children,
  onRefresh,
  refreshing = false,
  scroll = true,
  header,
  footer,
}: {
  title?: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  scroll?: boolean;
  /** Replaces the plain title, for a coloured hero. */
  header?: ReactNode;
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const inStack = useInStack();
  const theme = useTheme();
  const head =
    header ??
    (title ? (
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <T v="title">{title}</T>
          {subtitle ? <T v="small">{subtitle}</T> : null}
        </View>
        {right}
      </View>
    ) : null);
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[styles.scroll, { paddingBottom: space.xxl }]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={theme.brand[600]}
            colors={[theme.brand[600]]}
          />
        ) : undefined
      }
    >
      {head}
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.scroll, { flex: 1 }]}>
      {head}
      {children}
    </View>
  );
  return (
    <View style={[styles.screen, { paddingTop: header || inStack ? 0 : insets.top }]}>
      {body}
      {footer ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
          {footer}
        </View>
      ) : null}
    </View>
  );
}

export function Card({
  children,
  style,
  onPress,
  padded = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  padded?: boolean;
}) {
  const content = <View style={[styles.card, padded && styles.cardPad, style]}>{children}</View>;
  if (!onPress) return content;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] }]}
    >
      {content}
    </Pressable>
  );
}

export function Section({
  title,
  action,
  onAction,
  children,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  children: ReactNode;
}) {
  const theme = useTheme();
  return (
    <View style={{ marginTop: space.xl }}>
      <View style={styles.sectionHead}>
        <T v="label">{title}</T>
        {action && onAction ? (
          <Pressable onPress={onAction} hitSlop={8} accessibilityRole="button">
            <T v="small" color={theme.brand[700]} style={{ fontWeight: '600' }}>
              {action}
            </T>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function Row({
  children,
  style,
  gap = space.md,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  gap?: number;
}) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>
  );
}

export function Divider() {
  return (
    <View
      style={{
        height: StyleSheet.hairlineWidth,
        backgroundColor: ink[200],
        marginVertical: space.md,
      }}
    />
  );
}

// ---------------- Controls ----------------

export function Button({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  icon,
  size = 'lg',
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
  size?: 'md' | 'lg';
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const palette = {
    primary: { bg: theme.brand[600], fg: theme.onBrand, border: theme.brand[600] },
    secondary: { bg: '#fff', fg: ink[800], border: ink[200] },
    ghost: { bg: 'transparent', fg: theme.brand[700], border: 'transparent' },
    danger: { bg: tones.bad.bg, fg: tones.bad.fg, border: '#fecaca' },
  }[variant];
  const off = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        size === 'md' && { height: 42, paddingHorizontal: space.lg },
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
          opacity: off ? 0.55 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={palette.fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} size={18} color={palette.fg} /> : null}
          <Text style={[styles.buttonText, { color: palette.fg }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  error,
  style,
  ref,
  ...props
}: TextInputProps & {
  label?: string;
  hint?: string;
  error?: string | null;
  ref?: Ref<TextInputInstance>;
}) {
  const theme = useTheme();
  return (
    <View style={{ gap: 6 }}>
      {label ? (
        <T v="small" style={{ fontWeight: '600', color: ink[700] }}>
          {label}
        </T>
      ) : null}
      <TextInput
        ref={ref}
        placeholderTextColor={ink[400]}
        selectionColor={theme.brand[500]}
        style={[styles.input, error ? { borderColor: tones.bad.solid } : null, style]}
        {...props}
      />
      {error ? (
        <T v="caption" color={tones.bad.fg}>
          {error}
        </T>
      ) : hint ? (
        <T v="caption">{hint}</T>
      ) : null}
    </View>
  );
}

export function Chip({
  label,
  active,
  onPress,
  tone,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
  tone?: Tone;
}) {
  const theme = useTheme();
  const bg = active ? theme.brand[600] : tone ? tones[tone].bg : '#fff';
  const fg = active ? theme.onBrand : tone ? tones[tone].fg : ink[700];
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={{ selected: active }}
      style={[
        styles.chip,
        { backgroundColor: bg, borderColor: active ? theme.brand[600] : ink[200] },
      ]}
    >
      <Text style={{ color: fg, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** Two to four choices in a pill, for switching views. */
export function Segmented<V extends string>({
  value,
  onChange,
  options,
}: {
  value: V;
  onChange: (v: V) => void;
  options: Array<{ value: V; label: string }>;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[styles.segment, on && styles.segmentOn]}
          >
            <Text style={{ fontSize: 13, fontWeight: '600', color: on ? ink[900] : ink[500] }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Badge({ label, tone = 'none' }: { label: string; tone?: Tone }) {
  return (
    <View style={[styles.badge, { backgroundColor: tones[tone].bg }]}>
      <Text style={{ color: tones[tone].fg, fontSize: 12, fontWeight: '600' }}>{label}</Text>
    </View>
  );
}

export function Progress({
  value,
  color,
  height = 8,
}: {
  value: number;
  color?: string;
  height?: number;
}) {
  const theme = useTheme();
  return (
    <View style={{ height, borderRadius: height, backgroundColor: ink[100], overflow: 'hidden' }}>
      <View
        style={{
          width: `${Math.max(0, Math.min(100, value))}%`,
          height,
          borderRadius: height,
          backgroundColor: color ?? theme.brand[600],
        }}
      />
    </View>
  );
}

/** A round badge with a percentage, its border in the colour that matches how good it is. */
export function Ring({
  percent,
  size = 84,
  color,
  label,
}: {
  percent: number | null;
  size?: number;
  color?: string;
  label?: string;
}) {
  const theme = useTheme();
  return (
    <View
      accessibilityLabel={percent === null ? 'No data yet' : `${Math.round(percent)} percent`}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: Math.round(size / 11),
        borderColor: color ?? theme.brand[500],
        backgroundColor: '#fff',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ fontSize: size / 4.4, fontWeight: '700', color: ink[900] }}>
        {percent === null ? '—' : `${Math.round(percent)}%`}
      </Text>
      {label ? <Text style={{ fontSize: 10, color: ink[500] }}>{label}</Text> : null}
    </View>
  );
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const theme = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: theme.brand[100],
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: theme.brand[700], fontWeight: '700', fontSize: size / 2.6 }}>
        {initials(name)}
      </Text>
    </View>
  );
}

export function ListItem({
  title,
  subtitle,
  left,
  right,
  onPress,
  chevron = !!onPress,
}: {
  title: string;
  subtitle?: string;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  chevron?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [styles.listItem, pressed && { backgroundColor: ink[50] }]}
    >
      {left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="body" style={{ fontWeight: '600' }} numberOfLines={1}>
          {title}
        </T>
        {subtitle ? (
          <T v="small" numberOfLines={2}>
            {subtitle}
          </T>
        ) : null}
      </View>
      {right}
      {chevron ? <Icon name="chevron-forward" size={18} color={ink[300]} /> : null}
    </Pressable>
  );
}

export function IconTile({
  name,
  tone = 'info',
  size = 40,
}: {
  name: IconName;
  tone?: Tone | 'brand';
  size?: number;
}) {
  const theme = useTheme();
  const bg = tone === 'brand' ? theme.brand[50] : tones[tone].bg;
  const fg = tone === 'brand' ? theme.brand[600] : tones[tone].fg;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius.md,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={name} size={size / 2} color={fg} />
    </View>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: Tone }) {
  return (
    <View style={{ flex: 1 }}>
      <T v="caption">{label}</T>
      <T v="heading" color={tone ? tones[tone].fg : undefined} style={{ marginTop: 2 }}>
        {value}
      </T>
    </View>
  );
}

// ---------------- States ----------------

export function Loading() {
  const theme = useTheme();
  return (
    <View style={{ paddingVertical: 48, alignItems: 'center' }}>
      <ActivityIndicator color={theme.brand[600]} size="large" />
    </View>
  );
}

export function Skeleton({ height = 72 }: { height?: number }) {
  return (
    <View
      style={{ height, borderRadius: radius.lg, backgroundColor: ink[100], marginBottom: space.md }}
    />
  );
}

export function Empty({ icon, title, body }: { icon: IconName; title: string; body?: string }) {
  return (
    <View style={styles.empty}>
      <IconTile name={icon} tone="brand" size={56} />
      <T v="heading" style={{ marginTop: space.md, textAlign: 'center' }}>
        {title}
      </T>
      {body ? (
        <T v="small" style={{ textAlign: 'center', marginTop: 4 }}>
          {body}
        </T>
      ) : null}
    </View>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Card style={{ backgroundColor: tones.bad.bg, borderColor: '#fecaca' }}>
      <Row>
        <Icon name="alert-circle" color={tones.bad.fg} />
        <T v="small" color={tones.bad.fg} style={{ flex: 1 }}>
          {message}
        </T>
      </Row>
      {onRetry ? (
        <Button
          label="Try again"
          variant="secondary"
          size="md"
          onPress={onRetry}
          style={{ marginTop: space.md }}
        />
      ) : null}
    </Card>
  );
}

export function Notice({
  tone = 'info',
  icon = 'information-circle',
  children,
}: {
  tone?: Tone;
  icon?: IconName;
  children: ReactNode;
}) {
  return (
    <View style={[styles.note, { backgroundColor: tones[tone].bg }]}>
      <Icon name={icon} size={18} color={tones[tone].fg} />
      <T v="small" color={tones[tone].fg} style={{ flex: 1 }}>
        {children}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ink[50] },
  scroll: { padding: space.lg, gap: space.md },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginBottom: space.sm,
    marginTop: space.sm,
  },
  footer: {
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    backgroundColor: '#fff',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: ink[200],
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: ink[200],
    ...shadow,
  },
  cardPad: { padding: space.lg },
  sectionHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: space.sm,
  },
  button: {
    height: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: space.xl,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
  },
  buttonText: { fontSize: 16, fontWeight: '600' },
  input: {
    height: 52,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: ink[200],
    backgroundColor: '#fff',
    paddingHorizontal: space.lg,
    fontSize: 16,
    color: ink[900],
  },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.full, borderWidth: 1 },
  segmented: {
    flexDirection: 'row',
    backgroundColor: ink[100],
    borderRadius: radius.md,
    padding: 4,
  },
  segment: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: radius.sm },
  segmentOn: { backgroundColor: '#fff', ...shadow },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    alignSelf: 'flex-start',
  },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
  },
  empty: { alignItems: 'center', paddingVertical: 40, paddingHorizontal: space.xl },
  note: {
    flexDirection: 'row',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    alignItems: 'flex-start',
  },
});
