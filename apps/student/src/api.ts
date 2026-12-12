import { createApiClient } from '@coaching/api-client';
import * as SecureStore from 'expo-secure-store';

const TOKEN_KEY = 'session_token';
const baseUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

/** The session token lives in the phone's secure storage, never in plain storage. */
export const tokenStore = {
  get: () => SecureStore.getItemAsync(TOKEN_KEY),
  set: (token: string) => SecureStore.setItemAsync(TOKEN_KEY, token),
  clear: () => SecureStore.deleteItemAsync(TOKEN_KEY),
};

export const api = Object.assign(createApiClient({ baseUrl, getToken: tokenStore.get }), {
  baseUrl,
});
