import type { SyllabusProgress, SyllabusSubject } from '@coaching/types';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useApi } from '../api';
import { useGet, useWrite } from '../hooks';
import { formatDate } from '../logic';
import { ink, radius, space, tones, useTheme } from '../theme';
import {
  Card,
  Chip,
  Empty,
  ErrorNote,
  Icon,
  Notice,
  Progress,
  Row,
  Screen,
  Skeleton,
  T,
} from '../ui';

/** A batch's syllabus. Teachers can tick topics off; everyone else reads it. */
export function SyllabusScreen({
  batches,
  canMark,
  title = 'Syllabus',
}: {
  batches: Array<{ id: number; name: string }>;
  canMark: boolean;
  title?: string;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const batchId = batches.some((b) => b.id === picked) ? picked : (batches[0]?.id ?? null);
  return (
    <Screen title={title} scroll={false}>
      {batches.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0, marginBottom: space.md }}
          contentContainerStyle={{ gap: space.sm }}
        >
          {batches.map((b) => (
            <Chip
              key={b.id}
              label={b.name}
              active={b.id === batchId}
              onPress={() => setPicked(b.id)}
            />
          ))}
        </ScrollView>
      ) : null}
      {batchId ? (
        <BatchSyllabus key={batchId} batchId={batchId} canMark={canMark} />
      ) : (
        <Empty icon="library-outline" title="No batch yet" />
      )}
    </Screen>
  );
}

function BatchSyllabus({ batchId, canMark }: { batchId: number; canMark: boolean }) {
  const q = useGet<SyllabusProgress>(`/batches/${batchId}/syllabus`);
  const theme = useTheme();
  const p = q.data;
  const overall =
    p && p.subjects.length
      ? Math.round(p.subjects.reduce((a, s) => a + s.percent, 0) / p.subjects.length)
      : 0;
  return (
    <ScrollView contentContainerStyle={{ gap: space.md, paddingBottom: space.xxl }}>
      {q.isError ? (
        <ErrorNote message="Couldn't load the syllabus." onRetry={() => void q.refetch()} />
      ) : null}
      {!p ? (
        <Skeleton height={200} />
      ) : (
        <>
          <Card style={{ backgroundColor: theme.brand[600], borderColor: theme.brand[600] }}>
            <T v="caption" color={theme.onBrand} style={{ opacity: 0.8 }}>
              {p.batch.courseName}
            </T>
            <Row style={{ justifyContent: 'space-between', marginTop: 4 }}>
              <T v="title" color={theme.onBrand}>
                {overall}% covered
              </T>
              {p.timePercent !== null ? (
                <T v="small" color={theme.onBrand} style={{ opacity: 0.85 }}>
                  {Math.round(p.timePercent)}% of the course time gone
                </T>
              ) : null}
            </Row>
            <View style={{ marginTop: space.md }}>
              <Progress value={overall} color={theme.onBrand} />
            </View>
          </Card>
          {p.timePercent !== null && overall + 10 < p.timePercent ? (
            <Notice tone="warn">The syllabus is behind the calendar for this batch.</Notice>
          ) : null}
          {!p.subjects.length ? (
            <Empty icon="library-outline" title="No syllabus set up for this course" />
          ) : null}
          {p.subjects.map((s) => (
            <SubjectCard key={s.subjectId} s={s} batchId={batchId} canMark={canMark} />
          ))}
        </>
      )}
    </ScrollView>
  );
}

function SubjectCard({
  s,
  batchId,
  canMark,
}: {
  s: SyllabusSubject;
  batchId: number;
  canMark: boolean;
}) {
  const api = useApi();
  const [open, setOpen] = useState<number | null>(null);
  const mark = useWrite(
    (input: { topicId: number; covered: boolean }) =>
      api.post('/syllabus/mark', { batchId, topicIds: [input.topicId], covered: input.covered }),
    { invalidate: [[`/batches/${batchId}/syllabus`]] },
  );
  const color = s.subjectColor ?? ink[500];
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <Row gap={space.sm} style={{ flex: 1 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} />
          <T v="heading" numberOfLines={1} style={{ flex: 1 }}>
            {s.subjectName}
          </T>
        </Row>
        <T v="heading">{Math.round(s.percent)}%</T>
      </Row>
      <View style={{ marginVertical: space.sm }}>
        <Progress value={s.percent} color={color} />
      </View>
      <T v="caption">
        {s.topicsCovered} of {s.topicsTotal} topics · {Math.round(s.hoursTaken)} of{' '}
        {Math.round(s.hoursPlanned)} hours
        {s.teacherName ? ` · ${s.teacherName}` : ''}
        {s.lastTaught ? ` · last class ${formatDate(s.lastTaught)}` : ''}
      </T>
      <View style={{ marginTop: space.md }}>
        {s.chapters.map((c) => {
          const expanded = open === c.id;
          const done = c.total > 0 && c.covered === c.total;
          return (
            <View key={c.id} style={{ borderTopWidth: 1, borderTopColor: ink[100] }}>
              <Pressable
                onPress={() => setOpen(expanded ? null : c.id)}
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  paddingVertical: space.md,
                }}
              >
                <Icon
                  name={done ? 'checkmark-circle' : 'ellipse-outline'}
                  size={20}
                  color={done ? tones.good.solid : ink[300]}
                />
                <T v="body" style={{ flex: 1 }} numberOfLines={2}>
                  {c.name}
                </T>
                <T v="caption">
                  {c.covered}/{c.total}
                </T>
                <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={ink[400]} />
              </Pressable>
              {expanded ? (
                <View style={{ paddingLeft: space.xxl, paddingBottom: space.md, gap: 2 }}>
                  {c.topics.map((t) => {
                    const covered = !!t.coveredOn;
                    const row = (
                      <Row gap={space.sm} style={{ paddingVertical: 6 }}>
                        <View
                          style={{
                            width: 20,
                            height: 20,
                            borderRadius: radius.sm / 2,
                            borderWidth: 1.5,
                            borderColor: covered ? tones.good.solid : ink[300],
                            backgroundColor: covered ? tones.good.solid : 'transparent',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {covered ? <Icon name="checkmark" size={14} color="#fff" /> : null}
                        </View>
                        <T v="small" style={{ flex: 1, color: covered ? ink[800] : ink[600] }}>
                          {t.name}
                        </T>
                        {t.coveredOn ? <T v="caption">{formatDate(t.coveredOn)}</T> : null}
                      </Row>
                    );
                    return canMark ? (
                      <Pressable
                        key={t.id}
                        disabled={mark.isPending}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: covered }}
                        onPress={() => mark.mutate({ topicId: t.id, covered: !covered })}
                      >
                        {row}
                      </Pressable>
                    ) : (
                      <View key={t.id}>{row}</View>
                    );
                  })}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    </Card>
  );
}
