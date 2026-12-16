import type { MeResponse, PublicUser } from '@coaching/types';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ApiError } from '@coaching/api-client';
import { tokenStore, useApi } from './api';
import { canUseApp, type AppRole } from './logic';
import { unregisterPush } from './push';

export const APP_LABEL: Record<AppRole, string> = {
  student: 'student',
  parent: 'parent',
  teacher: 'teacher',
};

interface Session {
  status: 'loading' | 'signedOut' | 'signedIn';
  user: PublicUser | null;
  permissions: MeResponse['permissions'];
  /** Called after a successful mobile-and-password sign-in, with the new token. */
  signIn: (token: string) => Promise<void>;
  /** Called after the user picks their own password in place of a one-time one. */
  passwordChanged: (me: MeResponse) => void;
  signOut: () => Promise<void>;
  /** Set when someone signs in to the wrong app, for example a parent in the student app. */
  wrongApp: string | null;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ role, children }: { role: AppRole; children: ReactNode }) {
  const api = useApi();
  const qc = useQueryClient();
  const [status, setStatus] = useState<Session['status']>('loading');
  const [me, setMe] = useState<MeResponse | null>(null);
  const [wrongApp, setWrongApp] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      if (!(await tokenStore.get())) {
        setStatus('signedOut');
        return;
      }
      const res = await api.auth.me();
      if (!canUseApp(role, res.user.role)) {
        await tokenStore.clear();
        setWrongApp(
          `This app is for ${APP_LABEL[role]}s. Your number is set up as a ${res.user.role.replace('_', ' ')}, so please use that app.`,
        );
        setMe(null);
        setStatus('signedOut');
        return;
      }
      setWrongApp(null);
      setMe(res);
      setStatus('signedIn');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) await tokenStore.clear();
      setMe(null);
      setStatus('signedOut');
    }
  }, [api, role]);

  useEffect(() => {
    let live = true;
    // Read the stored token first, then check it with the API.
    void tokenStore.get().then(() => {
      if (live) void load();
    });
    return () => {
      live = false;
    };
  }, [load]);

  const signIn = useCallback(
    async (token: string) => {
      await tokenStore.set(token);
      await load();
    },
    [load],
  );

  const passwordChanged = useCallback((next: MeResponse) => setMe(next), []);

  const signOut = useCallback(async () => {
    await unregisterPush(api).catch(() => undefined);
    await api.auth.logout().catch(() => undefined);
    await tokenStore.clear();
    qc.clear();
    setMe(null);
    setStatus('signedOut');
  }, [api, qc]);

  const value = useMemo<Session>(
    () => ({
      status,
      user: me?.user ?? null,
      permissions: me?.permissions ?? [],
      signIn,
      passwordChanged,
      signOut,
      wrongApp,
    }),
    [status, me, signIn, passwordChanged, signOut, wrongApp],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession needs a SessionProvider');
  return s;
}

/** The signed-in user; only used on screens behind the sign-in. */
export function useUser(): PublicUser {
  const s = useSession();
  if (!s.user) throw new Error('Not signed in');
  return s.user;
}
