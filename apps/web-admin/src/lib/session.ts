import { ApiError } from '@coaching/api-client';
import { isStaffRole, type Permission } from '@coaching/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';

export const meQueryKey = ['auth', 'me'] as const;

/** The signed-in user, or null when signed out. */
export function useSession() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: async () => {
      try {
        return await api.auth.me();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

export function useCan(permission: Permission): boolean {
  const { data } = useSession();
  return !!data?.permissions.includes(permission);
}

/** Admitting a student makes their and their parents' logins, so it needs both permissions. */
export function useCanAdmit(): boolean {
  const { data } = useSession();
  const has = (p: Permission) => !!data?.permissions.includes(p);
  return has('admissions.manage') && has('users.manage');
}

export function useIsStaff(): boolean {
  const { data } = useSession();
  return !!data && isStaffRole(data.user.role);
}

export function useSignOut() {
  const queryClient = useQueryClient();
  return async () => {
    await api.auth.logout().catch(() => undefined);
    queryClient.setQueryData(meQueryKey, null);
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
  };
}
