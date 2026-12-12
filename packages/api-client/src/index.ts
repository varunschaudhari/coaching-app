import {
  apiErrorBodySchema,
  listUsersResponseSchema,
  meResponseSchema,
  publicUserSchema,
  requestOtpResponseSchema,
  sessionResponseSchema,
  type CreateUserBody,
  type ListUsersResponse,
  type MeResponse,
  type PublicUser,
  type RequestOtpBody,
  type RequestOtpResponse,
  type SessionResponse,
  type VerifyOtpBody,
} from '@coaching/types';
import type { z } from 'zod';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClientOptions {
  /** e.g. https://api.example.com */
  baseUrl: string;
  /**
   * Returns the session token for mobile apps (from secure storage).
   * The web admin leaves this out and relies on the httpOnly cookie.
   */
  getToken?: () => string | null | undefined | Promise<string | null | undefined>;
  /** 'include' for the web admin so the session cookie is sent cross-subdomain. */
  credentials?: RequestCredentials;
  fetch?: typeof fetch;
}

export type ApiClient = ReturnType<typeof createApiClient>;

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type Query = Record<string, string | number | boolean | null | undefined>;

/** Builds ?a=1&b=2, leaving out empty values. */
export function toQueryString(query?: Query): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    params.set(k, String(v));
  }
  const s = params.toString();
  return s ? `?${s}` : '';
}

export function createApiClient(options: ApiClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);

  async function request<S extends z.ZodType>(
    method: Method,
    path: string,
    schema: S | null,
    body?: unknown,
    returnJson = false,
  ): Promise<z.infer<S>> {
    const headers: Record<string, string> = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const token = await options.getToken?.();
    if (token) headers.authorization = `Bearer ${token}`;

    const res = await doFetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: options.credentials,
    });

    const text = await res.text();
    const json: unknown = text ? safeJson(text) : undefined;

    if (!res.ok) {
      const parsed = apiErrorBodySchema.safeParse(json);
      if (parsed.success) {
        const { code, message, details } = parsed.data.error;
        throw new ApiError(res.status, code, message, details);
      }
      throw new ApiError(res.status, 'http_error', `Request failed with status ${res.status}`);
    }
    if (returnJson) return json as z.infer<S>;
    if (!schema) return undefined as z.infer<S>;
    return schema.parse(json);
  }

  /** Untyped JSON request used by the generic helpers below. */
  async function json<T>(method: Method, path: string, body?: unknown): Promise<T> {
    return (await request(method, path, null, body, true)) as T;
  }

  return {
    /** Generic helpers for feature endpoints; types come from @coaching/types. */
    get: <T>(path: string, query?: Query) => json<T>('GET', `${path}${toQueryString(query)}`),
    post: <T>(path: string, body: unknown = {}) => json<T>('POST', path, body),
    put: <T>(path: string, body: unknown = {}) => json<T>('PUT', path, body),
    patch: <T>(path: string, body: unknown = {}) => json<T>('PATCH', path, body),
    del: <T = void>(path: string, body?: unknown) => json<T>('DELETE', path, body),
    /** A full URL for downloads (PDF receipts, Excel exports) opened in a new tab. */
    url: (path: string, query?: Query) => `${baseUrl}${path}${toQueryString(query)}`,
    /** Raw fetch with the same auth, for file uploads and binary downloads. */
    raw: async (path: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      const token = await options.getToken?.();
      if (token) headers.set('authorization', `Bearer ${token}`);
      const res = await doFetch(`${baseUrl}${path}`, {
        ...init,
        headers,
        credentials: options.credentials,
      });
      if (!res.ok) {
        const parsed = apiErrorBodySchema.safeParse(safeJson(await res.text()));
        if (parsed.success) {
          const { code, message, details } = parsed.data.error;
          throw new ApiError(res.status, code, message, details);
        }
        throw new ApiError(res.status, 'http_error', `Request failed with status ${res.status}`);
      }
      return res;
    },
    health: () => request('GET', '/health', null),
    auth: {
      requestOtp: (body: RequestOtpBody): Promise<RequestOtpResponse> =>
        request('POST', '/auth/otp/request', requestOtpResponseSchema, body),
      verifyOtp: (body: VerifyOtpBody): Promise<SessionResponse> =>
        request('POST', '/auth/otp/verify', sessionResponseSchema, body),
      me: (): Promise<MeResponse> => request('GET', '/auth/me', meResponseSchema),
      logout: async (): Promise<void> => {
        await request('POST', '/auth/logout', null, {});
      },
    },
    users: {
      list: (): Promise<ListUsersResponse> => request('GET', '/users', listUsersResponseSchema),
      create: (body: CreateUserBody): Promise<PublicUser> =>
        request('POST', '/users', publicUserSchema, body),
    },
  };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
