import { maskPhone } from '@coaching/types';
import type { FastifyBaseLogger } from 'fastify';

/**
 * Sends OTP messages. A real provider (for example MSG91 with a DLT-registered
 * sender ID and template) implements this interface; nothing else changes.
 */
export interface SmsProvider {
  sendOtp(phone: string, code: string): Promise<void>;
}

/** Development only: prints the code to the API log instead of sending an SMS. */
export class ConsoleSmsProvider implements SmsProvider {
  constructor(private readonly log: Pick<FastifyBaseLogger, 'warn'>) {}

  async sendOtp(phone: string, code: string): Promise<void> {
    this.log.warn(`[dev sms] OTP for ${maskPhone(phone)} (${phone}): ${code}`);
  }
}
