import { Prisma, SmsReminderKind } from '@prisma/client';

/** Created, switched off, when a location connects an SMS service and has no reminders yet. */
export const SMS_DEFAULT_REMINDERS: readonly Omit<
  Prisma.LocationSmsReminderCreateManyInput,
  'locationId'
>[] = [
  {
    position: 1,
    enabled: false,
    kind: SmsReminderKind.DAYS_AT_TIME,
    days: 1,
    time: '12:00',
  },
  { position: 2, enabled: false, kind: SmsReminderKind.HOURS_BEFORE, hours: 1 },
];
