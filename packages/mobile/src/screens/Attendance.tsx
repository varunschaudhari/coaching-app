import { ATTENDANCE_LABELS, type AttendanceStatus, type MyAttendance } from '@coaching/types';
import { View } from 'react-native';
import { ChildSwitcher, useForChild, useGet } from '../hooks';
import { attendanceHeadroom, attendanceTone, formatTime, relativeDay, todayIst } from '../logic';
import { space, tones, type Tone } from '../theme';
import {
  Badge,
  Card,
  Divider,
  Empty,
  ErrorNote,
  Progress,
  Ring,
  Row,
  Screen,
  Section,
  Skeleton,
  Stat,
  T,
} from '../ui';

const STATUS_TONE: Record<AttendanceStatus, Tone> = {
  present: 'good',
  late: 'warn',
  absent: 'bad',
  excused: 'info',
};

/** The limit is the institute's; 75% is the usual rule until settings say otherwise. */
const LIMIT = 75;

export function AttendanceScreen() {
  const q = useGet<MyAttendance>('/me/attendance');
  const me = useForChild(q.data?.students);
  const today = todayIst();

  return (
    <Screen
      title="Attendance"
      subtitle="The last 30 days"
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
    >
      <ChildSwitcher />
      {q.isError ? (
        <ErrorNote message="Couldn't load attendance." onRetry={() => void q.refetch()} />
      ) : null}
      {q.isPending ? (
        <Skeleton height={180} />
      ) : !me ? (
        <Empty
          icon="calendar-outline"
          title="No classes yet"
          body="Attendance shows here once classes start."
        />
      ) : (
        <>
          <AttendanceSummary counts={me.counts} />
          {me.bySubject.length ? (
            <Section title="By subject">
              <Card>
                {me.bySubject.map((s, i) => {
                  const tone = attendanceTone(s, LIMIT);
                  return (
                    <View key={s.subjectId}>
                      {i ? <Divider /> : null}
                      <Row style={{ justifyContent: 'space-between' }}>
                        <T v="body" style={{ fontWeight: '600' }}>
                          {s.subjectName}
                        </T>
                        <T v="small" color={tones[tone].fg} style={{ fontWeight: '700' }}>
                          {s.percent === null ? '—' : `${s.percent}%`}
                        </T>
                      </Row>
                      <View style={{ marginTop: 6 }}>
                        <Progress value={s.percent ?? 0} color={tones[tone].solid} height={6} />
                      </View>
                      <T v="caption" style={{ marginTop: 4 }}>
                        {s.present + s.late} of {s.total} classes
                        {s.absent ? ` · ${s.absent} missed` : ''}
                      </T>
                    </View>
                  );
                })}
              </Card>
            </Section>
          ) : null}
          <Section title="Recent classes">
            <Card padded={false}>
              {me.recent.length ? (
                me.recent.slice(0, 20).map((r, i) => (
                  <View key={r.sessionId}>
                    {i ? <Divider /> : null}
                    <Row style={{ paddingHorizontal: space.lg, paddingVertical: i ? 0 : space.md }}>
                      <View style={{ flex: 1 }}>
                        <T v="body" style={{ fontWeight: '600' }}>
                          {r.subjectName}
                        </T>
                        <T v="caption">
                          {relativeDay(r.date, today)} · {formatTime(r.startTime)}
                          {r.note ? ` · ${r.note}` : ''}
                        </T>
                      </View>
                      <Badge label={ATTENDANCE_LABELS[r.status]} tone={STATUS_TONE[r.status]} />
                    </Row>
                  </View>
                ))
              ) : (
                <Empty icon="checkmark-done-outline" title="Nothing marked yet" />
              )}
              <View style={{ height: space.md }} />
            </Card>
          </Section>
        </>
      )}
    </Screen>
  );
}

export function AttendanceSummary({
  counts,
  compact = false,
}: {
  counts: MyAttendance['students'][number]['counts'];
  compact?: boolean;
}) {
  const tone = attendanceTone(counts, LIMIT);
  const room = attendanceHeadroom(counts, LIMIT);
  return (
    <Card>
      <Row gap={space.lg}>
        <Ring percent={counts.percent} color={tones[tone].solid} size={compact ? 72 : 92} />
        <View style={{ flex: 1, gap: space.sm }}>
          <Row>
            <Stat label="Present" value={String(counts.present)} tone="good" />
            <Stat label="Late" value={String(counts.late)} tone="warn" />
            <Stat label="Absent" value={String(counts.absent)} tone="bad" />
          </Row>
          {counts.total ? (
            <T v="small" color={tones[tone].fg}>
              {'canMiss' in room
                ? room.canMiss
                  ? `Above ${LIMIT}%. Can miss ${room.canMiss} more ${room.canMiss === 1 ? 'class' : 'classes'} and stay there.`
                  : `Right at ${LIMIT}%. Missing the next class drops below it.`
                : `Below ${LIMIT}%. Needs ${room.mustAttend} classes in a row to get back.`}
            </T>
          ) : (
            <T v="small">No classes counted yet.</T>
          )}
        </View>
      </Row>
    </Card>
  );
}
