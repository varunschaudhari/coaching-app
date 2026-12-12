import { maskPhone } from '@coaching/types';

export interface SendResult {
  providerMessageId?: string;
}

/** Text messages. A real provider needs DLT-registered templates in India. */
export interface SmsProvider {
  readonly name: string;
  sendOtp(phone: string, code: string): Promise<void>;
  sendText(phone: string, text: string, params: Record<string, string>): Promise<SendResult>;
}

/** WhatsApp utility templates (approved by Meta through the provider). */
export interface WhatsAppProvider {
  readonly name: string;
  sendTemplate(
    phone: string,
    template: string,
    params: string[],
    fallbackText: string,
  ): Promise<SendResult>;
}

export interface PushMessage {
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface PushResult {
  /** Tokens the push service says no longer exist; we delete them. */
  invalidTokens: string[];
  providerMessageId?: string;
}

export interface PushProvider {
  readonly name: string;
  send(tokens: string[], message: PushMessage): Promise<PushResult>;
}

export interface NotificationProviders {
  sms: SmsProvider;
  whatsapp: WhatsAppProvider;
  push: PushProvider;
}

type Log = { warn: (msg: string) => void; info: (msg: string) => void };

/** Development only: prints messages to the API log instead of sending them. */
export class ConsoleSmsProvider implements SmsProvider {
  readonly name = 'console';
  constructor(private readonly log: Log) {}
  async sendOtp(phone: string, code: string) {
    this.log.warn(`[dev sms] OTP for ${maskPhone(phone)} (${phone}): ${code}`);
  }
  async sendText(phone: string, text: string) {
    this.log.info(`[dev sms] to ${phone}: ${text}`);
    return {};
  }
}

export class ConsoleWhatsAppProvider implements WhatsAppProvider {
  readonly name = 'console';
  constructor(private readonly log: Log) {}
  async sendTemplate(phone: string, template: string, _params: string[], fallbackText: string) {
    this.log.info(`[dev whatsapp] ${template} to ${phone}: ${fallbackText}`);
    return {};
  }
}

export class ConsolePushProvider implements PushProvider {
  readonly name = 'console';
  constructor(private readonly log: Log) {}
  async send(tokens: string[], message: PushMessage) {
    this.log.info(`[dev push] ${tokens.length} device(s): ${message.title} — ${message.body}`);
    return { invalidTokens: [] };
  }
}
