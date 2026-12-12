import type { ClassSession } from '@coaching/types';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useGet } from '../hooks';
import {
  addDays,
  formatDay,
  formatTime,
  groupByDay,
  relativeDay,
  todayIst,
  weekStart,
} from '../logic';
import { ink, radius, space, useTheme } from '../theme';
import { Badge, Card, Empty, ErrorNote, Icon, Row, Screen, Skeleton, T } from '../ui';
import { LiveJoinButton } from './Live';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function SessionCard({
  s,
  right,
  onPress,
}: {
  s: ClassSession;
  right?: ReactNode;
  onPress?: () => void;
}) {
  const cancelled = s.status === 'cancelled';
  return (
    <Card onPress={onPress} padded={false}>
      <View style={styles.session}>
        <View style={[styles.bar, { backgroundColor: s.subjectColor ?? ink[300] }]} />
        <View style={styles.time}>
          <T v="body" style={{ fontWeight: '700' }}>
            {formatTime(s.startTime)}
          </T>
          <T v="caption">{formatTime(s.endTime)}</T>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <T
            v="heading"
            numberOfLines={1}
            style={cancelled ? { textDecorationLine: 'line-through', color: ink[400] } : undefined}
          >
            {s.subjectName}
          </T>
          <T v="small" numberOfLines={1}>
            {[s.batchName, s.teacherName, s.roomName].filter(Boolean).join(' · ')}
          </T>
          {s.topicName ? (
            <T v="caption" numberOfLines={1}>
              Topic: {s.topicName}
            </T>
          ) : null}
          {cancelled && s.cancelReason ? (
            <T v="caption" color="#b91c1c" numberOfLines={2}>
              {s.cancelReason}
            </T>
          ) : null}
        </View>
        {right ??
          (cancelled ? (
            <Badge label="Cancelled" tone="bad" />
          ) : s.live ? (
            <Badge label="Online" tone="info" />
          ) : null)}
      </View>
      {s.live && !cancelled ? (
        <View style={{ paddingHorizontal: space.md, paddingBottom: space.md }}>
          <LiveJoinButton session={s} compact />
        </View>
      ) : null}
    </Card>
  );
}

export function TimetableScreen({
  title = 'Timetable',
  renderRight,
  onOpen,
}: {
  title?: string;
  renderRight?: (s: ClassSession) => ReactNode;
  onOpen?: (s: ClassSession) => void;
}) {
  const theme = useTheme();
  const today = todayIst();
  const [monday, setMonday] = useState(weekStart(today));
  const [day, setDay] = useState(today);
  const sunday = addDays(monday, 6);
  const q = useGet<{ items: ClassSession[] }>(`/me/sessions?from=${monday}&to=${sunday}`);
  const byDay = useMemo(
    () => new Map(groupByDay(q.data?.items ?? []).map((g) => [g.date, g.items])),
    [q.data],
  );
  const items = byDay.get(day) ?? [];

  const move = (weeks: number) => {
    const m = weeks === 0 ? weekStart(today) : addDays(monday, weeks * 7);
    setMonday(m);
    setDay(weeks === 0 ? today : m);
  };

  return (
    <Screen title={title} onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Pressable onPress={() => move(-1)} hitSlop={10} accessibilityLabel="Previous week">
          <Icon name="chevron-back" color={theme.brand[700]} />
        </Pressable>
        <Pressable onPress={() => move(0)} accessibilityLabel="Back to this week">
          <T v="small" style={{ fontWeight: '600' }}>
            {monday === weekStart(today) ? 'This week' : `Week of ${formatDay(monday)}`}
          </T>
        </Pressable>
        <Pressable onPress={() => move(1)} hitSlop={10} accessibilityLabel="Next week">
          <Icon name="chevron-forward" color={theme.brand[700]} />
        </Pressable>
      </Row>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: space.sm }}
      >
        {WEEKDAYS.map((w, i) => {
          const d = addDays(monday, i);
          const on = d === day;
          const count = (byDay.get(d) ?? []).filter((s) => s.status !== 'cancelled').length;
          return (
            <Pressable
              key={d}
              onPress={() => setDay(d)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              style={[
                styles.day,
                on && { backgroundColor: theme.brand[600], borderColor: theme.brand[600] },
                d === today && !on && { borderColor: theme.brand[300] },
              ]}
            >
              <T v="caption" color={on ? theme.onBrand : ink[500]}>
                {w}
              </T>
              <T v="heading" color={on ? theme.onBrand : ink[900]}>
                {d.slice(8)}
              </T>
              <View
                style={[
                  styles.pip,
                  {
                    backgroundColor: count
                      ? on
                        ? theme.onBrand
                        : theme.brand[400]
                      : 'transparent',
                  },
                ]}
              />
            </Pressable>
          );
        })}
      </ScrollView>
      <T v="label" style={{ marginTop: space.sm }}>
        {relativeDay(day, today)}
      </T>
      {q.isError ? (
        <ErrorNote message="Couldn't load the timetable." onRetry={() => void q.refetch()} />
      ) : null}
      {q.isPending ? (
        <>
          <Skeleton />
          <Skeleton />
        </>
      ) : items.length ? (
        items.map((s) => (
          <SessionCard
            key={s.id}
            s={s}
            right={renderRight?.(s)}
            onPress={onOpen ? () => onOpen(s) : undefined}
          />
        ))
      ) : (
        <Empty icon="cafe-outline" title="No classes" body="Nothing is scheduled for this day." />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  session: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingRight: space.lg,
    paddingVertical: space.md,
  },
  bar: {
    width: 4,
    alignSelf: 'stretch',
    borderTopLeftRadius: radius.lg,
    borderBottomLeftRadius: radius.lg,
  },
  time: { width: 72, paddingLeft: space.sm },
  day: {
    width: 52,
    paddingVertical: space.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: ink[200],
    backgroundColor: '#fff',
    alignItems: 'center',
    gap: 2,
  },
  pip: { width: 5, height: 5, borderRadius: 3, marginTop: 2 },
});
