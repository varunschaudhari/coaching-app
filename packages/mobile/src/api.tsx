import { ApiError, createApiClient, type ApiClient } from '@coaching/api-client';
import { MAX_UPLOAD_BYTES, type FileRef } from '@coaching/types';
import { File as FsFile, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';
import { createContext, useContext, type ReactNode } from 'react';

const TOKEN_KEY = 'session_token';

/** The session token lives in the phone's secure storage, never in plain storage. */
export const tokenStore = {
  get: () => SecureStore.getItemAsync(TOKEN_KEY),
  set: (token: string) => SecureStore.setItemAsync(TOKEN_KEY, token),
  clear: () => SecureStore.deleteItemAsync(TOKEN_KEY),
};

export type MobileApi = ApiClient & { baseUrl: string };

export function createMobileApi(baseUrl: string): MobileApi {
  return Object.assign(createApiClient({ baseUrl, getToken: tokenStore.get }), { baseUrl });
}

const ApiContext = createContext<MobileApi | null>(null);

export function ApiProvider({ api, children }: { api: MobileApi; children: ReactNode }) {
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>;
}

export function useApi(): MobileApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error('useApi needs an ApiProvider');
  return api;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof TypeError) return "Can't reach the server. Check your internet and try again.";
  if (e instanceof Error) return e.message;
  return 'Something went wrong. Please try again.';
}

/** A file picked on the phone, ready to upload. */
export interface PickedFile {
  uri: string;
  name: string;
  mime: string;
  size: number | null;
}

/** Sends a picked file to POST /files and returns what the API stored. */
export async function uploadFile(api: MobileApi, f: PickedFile): Promise<FileRef> {
  if (f.size !== null && f.size > MAX_UPLOAD_BYTES) throw new Error(`${f.name} is over 10 MB.`);
  const form = new FormData();
  // React Native's FormData takes a { uri, name, type } object for files.
  form.append('file', { uri: f.uri, name: f.name, type: f.mime } as unknown as Blob);
  const res = await api.raw('/files', { method: 'POST', body: form });
  return (await res.json()) as FileRef;
}

/** Downloads a file with the session's auth and opens the phone's viewer or share sheet. */
export async function openFile(api: MobileApi, f: FileRef): Promise<void> {
  const token = await tokenStore.get();
  const safe = f.name.replace(/[^\w.-]+/g, '_').slice(-80) || `file-${f.id}`;
  const target = new FsFile(Paths.cache, `${f.id}-${safe}`);
  if (!target.exists) {
    await FsFile.downloadFileAsync(api.url(`/files/${f.id}`), target, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
      idempotent: true,
    });
  }
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(target.uri, { mimeType: f.mime, dialogTitle: f.name });
  }
}
