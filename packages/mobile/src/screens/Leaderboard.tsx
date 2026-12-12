import {
  BADGE_DEFS,
  BADGES,
  POINT_REASON_LABELS,
  type Leaderboard,
  type LeaderboardRow,
  type StudentEngagement,
} from '@coaching/types';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { useApi } from '../api';
import { ChildSwitcher, useFamily, useGet, useWrite } from '../hooks';
import { formatDate } from '../logic';
import { useUser } from '../session';
import { ink, space, useTheme } from '../theme';
import {
  Badge,
  Card,
  Divider,
  Empty,
  ErrorNote,
  IconTile,
  ListItem,
  Notice,
  Row,
  Screen,
  Section,
  Skeleton,
  Stat,
  T,
} from '../ui';

const MEDAL = ['🥇', '🥈', '🥉'];

function BoardRow({ row }: { row: LeaderboardRow }) {
  const theme = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: space.lg,
        paddingVertical: space.md,
        backgroundColor: row.isMe ? theme.brand[50] : undefined,
      }}
    >
      <View style={{ width: 36 }}>
        {row.rank <= 3 && row.points > 0 ? (
          <T v="heading">{MEDAL[row.rank - 1]}</T>
        ) : (
          <T v="label" color={ink[500]}>{`${row.rank}`}</T>
        )}
      </View>
      <View style={{ flex: 1 }}>
        <T
          v="body"
          color={row.isMe ? theme.brand[700] : undefined}
          style={{ fontWeight: row.isMe ? '700' : '500' }}
        >
          {row.isMe ? `${row.name} (you)` : row.name}
        </T>
        {row.badges ? (
          <T
            v="caption"
            color={ink[500]}
          >{`${row.badges} ${row.badges === 1 ? 'badge' : 'badges'}`}</T>
        ) : null}
      </View>
      <T v="heading">{`${row.points}`}</T>
    </View>
  );
}

function BoardCard({ board }: { board: Leaderboard }) {
  return (
    <Section title={board.scope === 'batch' ? board.title : 'Across all batches'}>
      <Card padded={false}>
        {board.rows.map((r, i) => (
          <View key={`${r.rank}-${r.name}-${i}`}>
            {i ? <Divider /> : null}
            <BoardRow row={r} />
          </View>
        ))}
        {board.me ? (
          <>
            <View style={{ alignItems: 'center', paddingVertical: space.xs }}>
              <T v="caption" color={ink[400]}>
                ⋯
              </T>
            </View>
            <BoardRow row={board.me} />
          </>
        ) : null}
      </Card>
      <T v="caption" color={ink[500]} style={{ marginTop: space.sm }}>
        {`${formatDate(board.week.from)} to ${formatDate(board.week.to)} · ${board.total} students`}
      </T>
    </Section>
  );
}

/** Points, streak, badges and this week's boards for a student, or a parent's child. */
export function LeaderboardScreen() {
  const user = useUser();
  const api = useApi();
  const { childId } = useFamily();
  const parent = user.role === 'parent';
  const path = parent && childId ? `/me/engagement?studentId=${childId}` : '/me/engagement';
  const q = useGet<StudentEngagement>(path, { enabled: !parent || !!childId });
  const e = q.data;
  const [hide, setHide] = useState<boolean | null>(null);
  const hidden = hide ?? e?.hideName ?? false;
  const save = useWrite(
    (hideName: boolean) => api.put(`/students/${e!.studentId}/leaderboard`, { hideName }),
    { invalidate: [[path]], onDone: () => setHide(null) },
  );

  return (
    <Screen
      title="Leaderboard"
      subtitle="Points this week"
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
    >
      <ChildSwitcher />
      {q.isError ? (
        <ErrorNote message="Couldn't load the leaderboard." onRetry={() => void q.refetch()} />
      ) : !e ? (
        <Skeleton height={220} />
      ) : (
        <>
          <Card>
            <Row>
              <Stat label="This week" value={`${e.weekPoints}`} />
              <Stat label="Streak" value={`🔥 ${e.streak}`} tone={e.streak ? 'warn' : undefined} />
              <Stat label="All time" value={`${e.totalPoints}`} />
            </Row>
            {e.streak ? (
              <T v="small" color={ink[500]} style={{ marginTop: space.md }}>
                {`${e.streak} ${e.streak === 1 ? 'day' : 'days'} of practice in a row. Best so far ${e.bestStreak}. Practise today to keep it going.`}
              </T>
            ) : (
              <T v="small" color={ink[500]} style={{ marginTop: space.md }}>
                A short practice set every day builds a streak, with bonus points every 7 days.
              </T>
            )}
          </Card>

          {e.boards.length ? (
            e.boards.map((b) => <BoardCard key={`${b.scope}-${b.batchId}`} board={b} />)
          ) : (
            <Section title="This week">
              <Notice tone="info" icon="information-circle">
                Your institute hasn't switched leaderboards on. Points and badges still count.
              </Notice>
            </Section>
          )}

          <Section title="Badges">
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {BADGES.map((b) => {
                const got = e.badges.find((x) => x.badge === b);
                const def = BADGE_DEFS[b];
                return (
                  <Card
                    key={b}
                    style={{ width: '31%', alignItems: 'center', opacity: got ? 1 : 0.4 }}
                  >
                    <T v="display">{def.emoji}</T>
                    <T v="label" style={{ textAlign: 'center', marginTop: space.xs }}>
                      {def.label}
                    </T>
                    <T v="caption" color={ink[500]} style={{ textAlign: 'center' }}>
                      {got ? formatDate(got.earnedOn) : def.description}
                    </T>
                  </Card>
                );
              })}
            </View>
          </Section>

          <Section title="Recent points">
            {e.recent.length ? (
              <Card padded={false}>
                {e.recent.map((r, i) => (
                  <View key={r.id}>
                    {i ? <Divider /> : null}
                    <ListItem
                      left={<IconTile name="sparkles-outline" tone="good" />}
                      title={POINT_REASON_LABELS[r.reason]}
                      subtitle={`${formatDate(r.day)}${r.detail ? ` · ${r.detail}` : ''}`}
                      right={<Badge label={`+${r.points}`} tone="good" />}
                    />
                  </View>
                ))}
              </Card>
            ) : (
              <Empty
                icon="sparkles-outline"
                title="No points yet"
                body="Come to class, hand in homework and practise to earn points."
              />
            )}
          </Section>

          {parent ? (
            <Section title="Privacy">
              <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                  <View style={{ flex: 1 }}>
                    <T v="body">Hide name from classmates</T>
                    <T v="caption" color={ink[500]}>
                      Other students see "A student" instead. Teachers still see the name.
                    </T>
                  </View>
                  <Switch
                    value={hidden}
                    disabled={save.isPending}
                    onValueChange={(v) => {
                      setHide(v);
                      save.mutate(v);
                    }}
                  />
                </View>
              </Card>
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}
