import type { SendResult, SmsProvider, WhatsAppProvider } from './providers';

/**
 * MSG91 (msg91.com). Needs an account, a DLT-registered sender and templates for SMS,
 * and a WhatsApp Business number with approved templates. None of this is used until
 * SMS_PROVIDER / WHATSAPP_PROVIDER are set to msg91 with real keys.
 *
 * Not yet tried against a live account: check the first messages after you add keys.
 */
const FLOW_URL = 'https://control.msg91.com/api/v5/flow';
const WHATSAPP_URL = 'https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/';

type FetchLike = typeof fetch;

/** MSG91 wants the number as 91XXXXXXXXXX. */
const digits = (e164: string) => e164.replace(/^\+/, '');

async function post(doFetch: FetchLike, url: string, authKey: string, body: unknown) {
  const res = await doFetch(url, {
    method: 'POST',
    headers: { authkey: authKey, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* MSG91 sometimes answers with plain text */
  }
  if (!res.ok || json.type === 'error' || json.hasError === true) {
    throw new Error(`MSG91 ${res.status}: ${String(json.message ?? text).slice(0, 300)}`);
  }
  return json;
}

export class Msg91SmsProvider implements SmsProvider {
  readonly name = 'msg91';
  constructor(
    private readonly opts: { authKey: string; otpTemplateId: string; smsTemplateId?: string },
    private readonly doFetch: FetchLike = fetch,
  ) {}

  async sendOtp(phone: string, code: string): Promise<void> {
    // The OTP flow template must contain the variable ##otp##.
    await post(this.doFetch, FLOW_URL, this.opts.authKey, {
      template_id: this.opts.otpTemplateId,
      short_url: '0',
      recipients: [{ mobiles: digits(phone), otp: code }],
    });
  }

  async sendText(
    phone: string,
    _text: string,
    params: Record<string, string>,
  ): Promise<SendResult> {
    if (!this.opts.smsTemplateId) throw new Error('MSG91_SMS_TEMPLATE_ID is not set');
    // A generic DLT template whose variables are named like the message params.
    const json = await post(this.doFetch, FLOW_URL, this.opts.authKey, {
      template_id: this.opts.smsTemplateId,
      short_url: '0',
      recipients: [{ mobiles: digits(phone), ...params }],
    });
    return { providerMessageId: typeof json.message === 'string' ? json.message : undefined };
  }
}

export class Msg91WhatsAppProvider implements WhatsAppProvider {
  readonly name = 'msg91';
  constructor(
    private readonly opts: { authKey: string; whatsappNumber: string; language?: string },
    private readonly doFetch: FetchLike = fetch,
  ) {}

  async sendTemplate(phone: string, template: string, params: string[]): Promise<SendResult> {
    const components = Object.fromEntries(
      params.map((value, i) => [`body_${i + 1}`, { type: 'text', value }]),
    );
    const json = await post(this.doFetch, WHATSAPP_URL, this.opts.authKey, {
      integrated_number: this.opts.whatsappNumber,
      content_type: 'template',
      payload: {
        messaging_product: 'whatsapp',
        type: 'template',
        template: {
          name: template,
          language: { code: this.opts.language ?? 'en', policy: 'deterministic' },
          to_and_components: [{ to: [digits(phone)], components }],
        },
      },
    });
    const data = json.data as { request_id?: string } | undefined;
    return { providerMessageId: data?.request_id };
  }
}
