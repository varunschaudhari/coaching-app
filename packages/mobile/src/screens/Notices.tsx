import type { NoticeForMe } from '@coaching/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { View } from 'react-native';
import { useApi } from '../api';
import { useGet } from '../hooks';
import { formatDate } from '../logic';
import { useNav } from '../nav';
import { ink, space, useTheme } from '../theme';
import { Card, Empty, ErrorNote, Icon, Row, Screen, Skeleton, T } from '../ui';
import { FileList } from './Files';

export type NoticeList = { items: NoticeForMe[]; unread: number };

export function useNotices() {
  return useGet<NoticeList>('/me/notices');
}

export function NoticeCard({ n, onPress }: { n: NoticeForMe; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Card
      onPress={onPress}
      style={!n.read ? { borderColor: theme.brand[200], backgroundColor: theme.brand[50] } : null}
    >
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Row gap={6}>
            {n.pinned ? <Icon name="pin" size={14} color={theme.brand[600]} /> : null}
            {!n.read ? (
              <View
                style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: theme.brand[600] }}
              />
            ) : null}
            <T v="caption">{formatDate(n.createdAt.slice(0, 10))}</T>
          </Row>
          <T v="heading" numberOfLines={2} style={{ marginTop: 2 }}>
            {n.title}
          </T>
          <T v="small" numberOfLines={2}>
            {n.body}
          </T>
        </View>
        {n.files.length ? <Icon name="attach" size={18} color={ink[400]} /> : null}
      </Row>
    </Card>
  );
}

export function NoticesScreen() {
  const q = useNotices();
  const nav = useNav();
  const items = q.data?.items ?? [];
  return (
    <Screen
      title="Notices"
      subtitle={q.data?.unread ? `${q.data.unread} unread` : undefined}
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
    >
      {q.isError ? (
        <ErrorNote message="Couldn't load notices." onRetry={() => void q.refetch()} />
      ) : null}
      {q.isPending ? (
        <Skeleton />
      ) : !items.length ? (
        <Empty
          icon="megaphone-outline"
          title="No notices"
          body="Announcements from the institute show up here."
        />
      ) : (
        <View style={{ gap: space.md }}>
          {items.map((n) => (
            <NoticeCard
              key={n.id}
              n={n}
              onPress={() => nav.push('Notice', () => <NoticeScreen n={n} />)}
            />
          ))}
        </View>
      )}
    </Screen>
  );
}

export function NoticeScreen({ n }: { n: NoticeForMe }) {
  const api = useApi();
  const qc = useQueryClient();
  useEffect(() => {
    if (n.read) return;
    api
      .post(`/me/notices/${n.id}/read`)
      .then(() => qc.invalidateQueries({ queryKey: ['/me/notices'] }))
      .catch(() => undefined);
  }, [api, qc, n.id, n.read]);
  return (
    <Screen>
      <Card>
        <T v="caption">
          {formatDate(n.createdAt.slice(0, 10))}
          {n.createdByName ? ` · ${n.createdByName}` : ''}
        </T>
        <T v="title" style={{ marginTop: 4 }}>
          {n.title}
        </T>
        <T v="body" style={{ marginTop: space.md, lineHeight: 23 }}>
          {n.body}
        </T>
        {n.files.length ? (
          <View style={{ marginTop: space.lg }}>
            <FileList files={n.files} />
          </View>
        ) : null}
      </Card>
    </Screen>
  );
}
