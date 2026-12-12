import type { PushMessage, PushProvider, PushResult } from './providers';

/** Expo's free push service, which delivers to Android (FCM) and iOS (APNs) for the Expo apps. */
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

interface ExpoTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

export class ExpoPushProvider implements PushProvider {
  readonly name = 'expo';
  constructor(
    private readonly accessToken?: string,
    private readonly doFetch: typeof fetch = fetch,
  ) {}

  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    if (tokens.length === 0) return { invalidTokens: [] };
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json',
    };
    if (this.accessToken) headers.authorization = `Bearer ${this.accessToken}`;
    const res = await this.doFetch(EXPO_PUSH_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(
        tokens.map((to) => ({
          to,
          title: message.title,
          body: message.body,
          data: message.data ?? {},
          sound: 'default',
          channelId: 'default',
        })),
      ),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Expo push ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const json = (await res.json()) as { data?: ExpoTicket[] };
    const tickets = json.data ?? [];
    const invalidTokens = tickets
      .map((t, i) => (t.details?.error === 'DeviceNotRegistered' ? tokens[i] : undefined))
      .filter((t): t is string => !!t);
    const failures = tickets.filter(
      (t) => t.status === 'error' && t.details?.error !== 'DeviceNotRegistered',
    );
    if (failures.length === tickets.length && tickets.length > 0) {
      throw new Error(`Expo push failed: ${failures[0]?.message ?? 'unknown error'}`);
    }
    return { invalidTokens, providerMessageId: tickets.find((t) => t.id)?.id };
  }
}
