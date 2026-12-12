import type { AcademicsLookups } from '@coaching/types';
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from './api';

export const lookupsKey = ['academics', 'lookups'] as const;

/** Centres, rooms, courses, subjects, teachers and batches for dropdowns. */
export function useLookups() {
  return useQuery({
    queryKey: lookupsKey,
    queryFn: () => api.get<AcademicsLookups>('/academics/lookups'),
    staleTime: 60_000,
  });
}

/**
 * A mutation that shows a toast on success and refreshes the given queries. Errors stay on
 * the mutation so forms can show them next to the fields.
 */
export function useSave<TVars, TResult = unknown>(opts: {
  fn: (vars: TVars) => Promise<TResult>;
  success?: string | ((result: TResult) => string);
  invalidate?: QueryKey[];
  onDone?: (result: TResult) => void;
}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: opts.fn,
    onSuccess: (result) => {
      if (opts.success)
        toast.success(typeof opts.success === 'function' ? opts.success(result) : opts.success);
      for (const key of opts.invalidate ?? []) void qc.invalidateQueries({ queryKey: key });
      opts.onDone?.(result);
    },
  });
}

/** Options for a <Select>. */
export const toOptions = <T extends { id: number; name: string }>(rows: T[] | undefined) =>
  (rows ?? []).map((r) => ({ value: r.id, label: r.name }));

/** Number from a <Select> value; empty means null. */
export const numOrNull = (v: string) => (v ? Number(v) : null);
