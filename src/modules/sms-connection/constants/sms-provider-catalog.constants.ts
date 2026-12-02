import { SmsProviderKind } from '@prisma/client';
import { SmsProviderInfo } from '../interfaces/sms-provider-info.interface.js';

/** The connection form is drawn from this list: a new service needs no screen changes. RocketSMS first. */
export const SMS_PROVIDER_CATALOG: readonly SmsProviderInfo[] = [
  {
    provider: SmsProviderKind.ROCKET_SMS,
    name: 'RocketSMS',
    cabinetUrl: 'https://cab.rocketsms.by/integrations',
    loginLabel: 'Логин',
    secretLabel: 'MD5-хеш пароля',
    hint: 'Хеш есть в кабинете RocketSMS, раздел «Интеграции». Логин - это УНП вашей компании.',
    secretVisible: true,
  },
  {
    provider: SmsProviderKind.SMS_ASSISTENT,
    name: 'SMS-Assistent',
    cabinetUrl: 'https://userarea.sms-assistent.by',
    loginLabel: 'Логин',
    secretLabel: 'Пароль для API',
    hint: 'Включите API и создайте для него пароль в кабинете: «SMS-рассылка» - «Рассылка по API». Пароль от самого кабинета не подойдёт.',
    secretVisible: false,
  },
];
