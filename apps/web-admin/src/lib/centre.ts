import type { MyCentres } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { api } from './api';

const STORAGE_KEY = 'coaching.centre';
const listeners = new Set<() => void>();

function read(): number | null {
  const n = Number(localStorage.getItem(STORAGE_KEY));
  return Number.isInteger(n) && n > 0 ? n : null;
}

let current = typeof localStorage === 'undefined' ? null : read();

/** Picks the centre that lists and totals show; null shows every centre the person can see. */
export function setCentre(id: number | null) {
  current = id;
  if (id) localStorage.setItem(STORAGE_KEY, String(id));
  else localStorage.removeItem(STORAGE_KEY);
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useMyCentres() {
  return useQuery({
    queryKey: ['me', 'centres'],
    queryFn: () => api.get<MyCentres>('/me/centres'),
    staleTime: 5 * 60_000,
  });
}

/**
 * The centre picked in the header, checked against the centres the person may see, so a
 * choice saved by someone else on this computer is dropped.
 */
export function useCentre(): { centreId: number | null; query: string } {
  const picked = useSyncExternalStore(subscribe, () => current);
  const mine = useMyCentres();
  const ok = picked !== null && !!mine.data?.items.some((c) => c.id === picked);
  const centreId = ok ? picked : null;
  return { centreId, query: centreId ? `centreId=${centreId}` : '' };
}
