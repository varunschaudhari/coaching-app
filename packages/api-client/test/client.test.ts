import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from '../src';

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('createApiClient', () => {
  it('sends the bearer token and parses the response', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(200, {
        user: {
          id: 1,
          name: 'Asha',
          phone: '+919876543210',
          role: 'owner',
          isActive: true,
          mustChangePassword: false,
          lastLoginAt: null,
        },
        permissions: ['users.read'],
      }),
    );
    const api = createApiClient({
      baseUrl: 'https://api.example.com/',
      getToken: () => 'tok_123',
      fetch: fetchMock as unknown as typeof fetch,
    });

    const me = await api.auth.me();

    expect(me.user.role).toBe('owner');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example.com/auth/me');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok_123');
  });

  it('throws ApiError with the server error code', async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse(401, { error: { code: 'invalid_credentials', message: 'Wrong password' } }),
    );
    const api = createApiClient({
      baseUrl: 'https://api.example.com',
      fetch: fetchMock as unknown as typeof fetch,
    });

    await expect(
      api.auth.login({ phone: '9876543210', password: 'wrong-password' }),
    ).rejects.toMatchObject({ status: 401, code: 'invalid_credentials' });
    await expect(api.auth.me()).rejects.toBeInstanceOf(ApiError);
  });
});
