import { createApiClient } from '@coaching/api-client';

export const api = createApiClient({
  baseUrl: import.meta.env.VITE_API_URL ?? 'http://localhost:3000',
  // The session lives in an httpOnly cookie set by the API; the web app never stores the token.
  credentials: 'include',
});
