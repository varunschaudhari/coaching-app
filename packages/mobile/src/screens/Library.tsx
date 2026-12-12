import {
  MATERIAL_KIND_LABELS,
  WATCHED_PERCENT,
  type MaterialKind,
  type MyLibrary,
  type MyMaterial,
  type VideoPlayback,
} from '@coaching/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { errorMessage, useApi } from '../api';
import { ChildSwitcher, useForChild, useGet } from '../hooks';
import { formatDate } from '../logic';
import { useNav } from '../nav';
import { ink, radius, space, tones, useTheme } from '../theme';
import {
  Badge,
  Button,
  Card,
  Chip,
  Empty,
  ErrorNote,
  IconTile,
  Progress,
  Row,
  Screen,
  Section,
  Skeleton,
  T,
  type IconName,
} from '../ui';
import { FileList } from './Files';

const LIBRARY = '/me/library';

const KIND_ICON: Record<MaterialKind, IconName> = {
  notes: 'document-text-outline',
  dpp: 'create-outline',
  pdf: 'reader-outline',
  video: 'play-circle-outline',
  link: 'link-outline',
};

function minutesLabel(m: number | null) {
  if (!m) return null;
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim() : `${m} min`;
}

function MaterialRow({ m, onPress }: { m: MyMaterial; onPress: () => void }) {
  const theme = useTheme();
  const p = m.progress;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={m.title}
      style={({ pressed }) => ({
        flexDirection: 'row',
        gap: space.md,
        padding: space.md,
        backgroundColor: pressed ? ink[50] : '#fff',
      })}
    >
      <IconTile name={KIND_ICON[m.kind]} tone={m.kind === 'video' ? 'brand' : 'none'} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <T v="body" numberOfLines={2} style={{ fontWeight: '600' }}>
          {m.title}
        </T>
        <T v="caption" numberOfLines={1}>
          {[
            MATERIAL_KIND_LABELS[m.kind],
            m.kind === 'video' ? minutesLabel(m.video?.durationMinutes ?? null) : null,
            formatDate(m.createdAt.slice(0, 10)),
          ]
            .filter(Boolean)
            .join(' · ')}
        </T>
        {m.kind === 'video' && p ? (
          <Row>
            <View style={{ flex: 1 }}>
              <Progress
                value={p.percent}
                color={p.completed ? tones.good.solid : theme.brand[500]}
                height={4}
              />
            </View>
            <T v="caption" color={p.completed ? tones.good.fg : ink[500]}>
              {p.completed ? 'Watched' : `${p.percent}%`}
            </T>
          </Row>
        ) : null}
      </View>
    </Pressable>
  );
}

/** Notes, practice sheets and recorded lectures for the student's batches, by subject and chapter. */
export function LibraryScreen() {
  const nav = useNav();
  const q = useGet<MyLibrary>(LIBRARY);
  const student = useForChild(q.data?.students);
  const [subject, setSubject] = useState<number | null>(null);
  const [kind, setKind] = useState<'all' | 'video' | 'reading'>('all');

  const items = useMemo(() => student?.items ?? [], [student]);
  const subjects = useMemo(() => {
    const seen = new Map<number, { id: number; name: string; count: number }>();
    for (const m of items) {
      const s = seen.get(m.subjectId) ?? { id: m.subjectId, name: m.subjectName, count: 0 };
      s.count += 1;
      seen.set(m.subjectId, s);
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [items]);
  const subjectId = subjects.some((s) => s.id === subject) ? subject : null;

  const shown = items.filter(
    (m) =>
      (subjectId === null || m.subjectId === subjectId) &&
      (kind === 'all' || (kind === 'video' ? m.kind === 'video' : m.kind !== 'video')),
  );
  const groups = useMemo(() => {
    const out = new Map<string, MyMaterial[]>();
    for (const m of shown) {
      const key = subjectId === null ? m.subjectName : (m.chapterName ?? 'General');
      out.set(key, [...(out.get(key) ?? []), m]);
    }
    return [...out.entries()];
  }, [shown, subjectId]);

  const videos = items.filter((m) => m.kind === 'video');
  const watched = videos.filter((m) => m.progress?.completed).length;
  const resume = videos.find((m) => m.progress && !m.progress.completed);

  const open = (m: MyMaterial) =>
    nav.push(m.kind === 'video' ? 'Lecture' : MATERIAL_KIND_LABELS[m.kind], () => (
      <MaterialScreen material={m} studentId={student?.id ?? null} />
    ));

  return (
    <Screen title="Study material" onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <ChildSwitcher />
      {q.isError ? (
        <ErrorNote message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <>
          <Skeleton />
          <Skeleton />
        </>
      ) : !items.length ? (
        <Empty
          icon="library-outline"
          title="Nothing shared yet"
          body="Notes, practice sheets and recorded lectures your teachers share show up here."
        />
      ) : (
        <>
          {videos.length ? (
            <Card>
              <Row>
                <IconTile name="play-circle" tone="brand" />
                <View style={{ flex: 1 }}>
                  <T v="label">Recorded lectures</T>
                  <T v="small">
                    {watched} of {videos.length} watched
                  </T>
                </View>
              </Row>
              {resume ? (
                <View style={{ marginTop: space.md }}>
                  <Button
                    label={`Carry on: ${resume.title}`}
                    icon="play"
                    variant="secondary"
                    onPress={() => open(resume)}
                  />
                </View>
              ) : null}
            </Card>
          ) : null}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: space.sm }}
          >
            <Chip
              label="All subjects"
              active={subjectId === null}
              onPress={() => setSubject(null)}
            />
            {subjects.map((s) => (
              <Chip
                key={s.id}
                label={`${s.name} · ${s.count}`}
                active={s.id === subjectId}
                onPress={() => setSubject(s.id)}
              />
            ))}
          </ScrollView>
          <Row>
            {(
              [
                ['all', 'Everything'],
                ['video', 'Lectures'],
                ['reading', 'Notes and sheets'],
              ] as const
            ).map(([v, label]) => (
              <Chip key={v} label={label} active={kind === v} onPress={() => setKind(v)} />
            ))}
          </Row>
          {groups.length ? (
            groups.map(([name, list]) => (
              <Section key={name} title={name}>
                <Card padded={false}>
                  {list.map((m, i) => (
                    <View
                      key={m.id}
                      style={i ? { borderTopWidth: 1, borderTopColor: ink[100] } : undefined}
                    >
                      <MaterialRow m={m} onPress={() => open(m)} />
                    </View>
                  ))}
                </Card>
              </Section>
            ))
          ) : (
            <Empty icon="search-outline" title="Nothing of this kind yet" />
          )}
        </>
      )}
    </Screen>
  );
}

function VideoPlayer({ material, studentId }: { material: MyMaterial; studentId: number | null }) {
  const api = useApi();
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const play = useQuery({
    queryKey: ['play', material.id, studentId],
    queryFn: () =>
      api.get<VideoPlayback>(`/materials/${material.id}/play`, {
        studentId: studentId ?? undefined,
      }),
    // The link works for a few hours; a fresh one each time the screen opens is simplest.
    gcTime: 0,
    staleTime: 0,
  });

  const onMessage = (e: WebViewMessageEvent) => {
    try {
      const m = JSON.parse(e.nativeEvent.data) as { type?: string };
      if (m.type === 'ready') setReady(true);
      if (m.type === 'progress' || m.type === 'ended') {
        void qc.invalidateQueries({ queryKey: [LIBRARY] });
      }
    } catch {
      // Not one of ours.
    }
  };

  if (play.isError) {
    return <ErrorNote message={errorMessage(play.error)} onRetry={() => void play.refetch()} />;
  }
  return (
    <View
      style={{
        aspectRatio: 16 / 9,
        borderRadius: radius.lg,
        overflow: 'hidden',
        backgroundColor: '#000',
      }}
    >
      {play.data ? (
        <WebView
          source={{ uri: play.data.playerUrl }}
          onMessage={onMessage}
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          allowsFullscreenVideo={false}
          javaScriptEnabled
          setSupportMultipleWindows={false}
          // Keep the player on its own page: links inside it open nothing.
          onShouldStartLoadWithRequest={(r) =>
            r.url.startsWith(play.data.playerUrl.split('/play/')[0] ?? '') ||
            r.url.startsWith('https://www.youtube-nocookie.com') ||
            r.url.startsWith('https://player.vdocipher.com') ||
            r.url === 'about:blank'
          }
          style={{ backgroundColor: '#000' }}
        />
      ) : null}
      {!ready ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            inset: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <ActivityIndicator color="#fff" />
        </View>
      ) : null}
    </View>
  );
}

export function MaterialScreen({
  material: m,
  studentId,
}: {
  material: MyMaterial;
  studentId: number | null;
}) {
  const p = m.progress;
  return (
    <Screen>
      {m.kind === 'video' ? <VideoPlayer material={m} studentId={studentId} /> : null}
      <View style={{ gap: space.xs }}>
        <Row>
          <Badge label={MATERIAL_KIND_LABELS[m.kind]} tone={m.kind === 'video' ? 'info' : 'none'} />
          {p?.completed ? <Badge label="Watched" tone="good" /> : null}
        </Row>
        <T v="title">{m.title}</T>
        <T v="small">
          {[m.subjectName, m.chapterName, m.createdByName].filter(Boolean).join(' · ')}
        </T>
      </View>
      {m.description ? (
        <Card>
          <T v="body">{m.description}</T>
        </Card>
      ) : null}
      {m.kind === 'video' ? (
        <T v="caption">
          {p && !p.completed
            ? `You have watched ${p.percent}%. It counts as watched at ${WATCHED_PERCENT}%, and starts where you stopped.`
            : 'Your name shows on the video while it plays, so please don’t record or share it.'}
        </T>
      ) : null}
      {m.files.length ? (
        <Section title="Files">
          <FileList files={m.files} />
        </Section>
      ) : null}
      {m.url ? (
        <Button
          label="Open the link"
          icon="open-outline"
          onPress={() => void WebBrowser.openBrowserAsync(m.url!)}
        />
      ) : null}
    </Screen>
  );
}
