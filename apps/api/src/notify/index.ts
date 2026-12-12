import type { AppConfig } from '../config';
import { ExpoPushProvider } from './expo';
import { Msg91SmsProvider, Msg91WhatsAppProvider } from './msg91';
import {
  ConsolePushProvider,
  ConsoleSmsProvider,
  ConsoleWhatsAppProvider,
  type NotificationProviders,
} from './providers';

export * from './providers';

type Log = { warn: (msg: string) => void; info: (msg: string) => void };

export function createProviders(config: AppConfig, log: Log): NotificationProviders {
  const { msg91 } = config;
  return {
    sms:
      config.smsProvider === 'msg91'
        ? new Msg91SmsProvider({
            authKey: msg91.authKey!,
            otpTemplateId: msg91.otpTemplateId!,
            smsTemplateId: msg91.smsTemplateId,
          })
        : new ConsoleSmsProvider(log),
    whatsapp:
      config.whatsappProvider === 'msg91'
        ? new Msg91WhatsAppProvider({
            authKey: msg91.authKey!,
            whatsappNumber: msg91.whatsappNumber!,
          })
        : new ConsoleWhatsAppProvider(log),
    push:
      config.pushProvider === 'expo'
        ? new ExpoPushProvider(config.expoAccessToken)
        : new ConsolePushProvider(log),
  };
}
