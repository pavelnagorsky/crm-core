import { Prisma, SmsReminderKind } from '@prisma/client';

/** Of a new location. In Telegram they cost nothing, so one is on from the start; SMS ones the owner turns on. */
export const DEFAULT_REMINDERS: readonly Omit<
  Prisma.LocationSmsReminderCreateManyInput,
  'locationId'
>[] = [
  {
    position: 1,
    enabled: false,
    telegram: true,
    kind: SmsReminderKind.DAYS_AT_TIME,
    days: 1,
    time: '12:00',
  },
  { position: 2, enabled: false, kind: SmsReminderKind.HOURS_BEFORE, hours: 1 },
];
