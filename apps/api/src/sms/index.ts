import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from '../config';
import { ConsoleSmsProvider, type SmsProvider } from './provider';

export type { SmsProvider } from './provider';

export function createSmsProvider(config: AppConfig, log: FastifyBaseLogger): SmsProvider {
  switch (config.smsProvider) {
    case 'console':
      return new ConsoleSmsProvider(log);
  }
}
