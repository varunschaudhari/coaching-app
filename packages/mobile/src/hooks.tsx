import type { ChildSummary } from '@coaching/types';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { errorMessage, useApi } from './api';
import { space } from './theme';
import { Chip } from './ui';

/** GET a path with the session, cached under its own path. */
export function useGet<T>(
  path: string,
  options: { enabled?: boolean; refetchInterval?: number } = {},
) {
  const api = useApi();
  return useQuery({
    queryKey: [path],
    queryFn: () => api.get<T>(path),
    enabled: options.enabled,
    refetchInterval: options.refetchInterval,
  });
}

/** A write that shows any error in an alert and refreshes the given queries after. */
export function useWrite<I, O>(
  fn: (input: I) => Promise<O>,
  opts: { invalidate?: QueryKey[]; onDone?: (out: O) => void } = {},
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (out) => {
      await Promise.all((opts.invalidate ?? []).map((k) => qc.invalidateQueries({ queryKey: k })));
      opts.onDone?.(out);
    },
    onError: (e) => Alert.alert('Could not save', errorMessage(e)),
  });
}

// ---------------- Children (parents may have more than one) ----------------

interface Family {
  children: ChildSummary[];
  childId: number | null;
  setChildId: (id: number) => void;
  loading: boolean;
}

const FamilyContext = createContext<Family>({
  children: [],
  childId: null,
  setChildId: () => undefined,
  loading: true,
});

export function FamilyProvider({ children: node }: { children: ReactNode }) {
  const kids = useGet<{ items: ChildSummary[] }>('/me/children');
  const [picked, setPicked] = useState<number | null>(null);
  const list = useMemo(() => kids.data?.items ?? [], [kids.data]);
  const childId = list.some((c) => c.id === picked) ? picked : (list[0]?.id ?? null);
  const value = useMemo(
    () => ({ children: list, childId, setChildId: setPicked, loading: kids.isPending }),
    [list, childId, kids.isPending],
  );
  return <FamilyContext.Provider value={value}>{node}</FamilyContext.Provider>;
}

export const useFamily = () => useContext(FamilyContext);

/** From a /me/* answer with one entry per child, the one being looked at. */
export function useForChild<S extends { id: number }>(students: S[] | undefined): S | undefined {
  const { childId } = useFamily();
  return students?.find((s) => s.id === childId) ?? students?.[0];
}

/** Chips to switch between children; hidden when there is only one. */
export function ChildSwitcher() {
  const { children, childId, setChildId } = useFamily();
  if (children.length < 2) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: space.sm }}
    >
      {children.map((c) => (
        <Chip
          key={c.id}
          label={c.name.split(' ')[0] ?? c.name}
          active={c.id === childId}
          onPress={() => setChildId(c.id)}
        />
      ))}
      <View style={{ width: space.sm }} />
    </ScrollView>
  );
}
