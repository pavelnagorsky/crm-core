import { StaffNotificationKind } from '@prisma/client';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { StaffNotificationEmailContext } from '../interfaces/staff-notification-email-context.interface.js';
import { shortDayLabel } from '../rules/staff-notification-email.rules.js';
import { staffScheduleEndingEmail } from './staff-schedule-ending.email.js';
import { staffSmsBalanceEmail } from './staff-sms-balance.email.js';
import { staffRequestsUnansweredEmail } from './staff-requests-unanswered.email.js';

function context(
  overrides: Pick<StaffNotificationEmailContext, 'kind' | 'data' | 'link'>,
): StaffNotificationEmailContext {
  return {
    byClient: false,
    locationId: 'loc',
    brandId: 'brand',
    recipientEmail: 'irina@example.com',
    recipientFirstName: 'Ирина',
    locationName: null,
    timezone: 'Europe/Minsk',
    frontendDomain: 'https://app.example.com',
    resourceLabel: 'Стол',
    ...overrides,
  };
}

const payload = (email: ReturnType<typeof staffRequestsUnansweredEmail>) =>
  email?.toEmail().data;

describe('staff summary emails', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-04T19:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('days in human form, the year only when it is another one', () => {
    expect(shortDayLabel('2026-12-04')).toBe('4 дек');
    expect(shortDayLabel('2026-05-12')).toBe('12 мая');
    expect(shortDayLabel('2027-01-02')).toBe('2 янв 2027');
  });

  it('unanswered requests: the clients not named are counted, the calendar of the day', () => {
    expect(
      payload(
        staffRequestsUnansweredEmail(
          context({
            kind: StaffNotificationKind.REQUESTS_UNANSWERED,
            data: {
              kind: StaffNotificationKind.REQUESTS_UNANSWERED,
              day: '2026-12-04',
              count: 5,
              clientNames: ['Анна К.', 'Олег П.', 'Вера'],
            },
            link: {
              type: StaffNotificationLinkType.CALENDAR_DAY,
              locationId: 'loc',
              day: '2026-12-04',
            },
          }),
        ),
      ),
    ).toMatchObject({
      variant: 'MANY',
      dayLabel: '4 дек',
      clientNames: 'Анна К., Олег П., Вера',
      moreCount: 2,
      calendarUrl:
        'https://app.example.com/app/locations/loc/calendar?date=2026-12-04',
    });
  });

  it('schedule: one master opens their «График» tab, several the staff list', () => {
    const build = (staffId: string | null, own: boolean, count: number) =>
      payload(
        staffScheduleEndingEmail(
          context({
            kind: StaffNotificationKind.SCHEDULE_ENDING,
            data: {
              kind: StaffNotificationKind.SCHEDULE_ENDING,
              staff: ['Анна', 'Ольга', 'Дмитрий', 'Вера']
                .slice(0, count)
                .map((name) => ({ name, lastShiftDay: '2026-12-11' })),
              own,
            },
            link: {
              type: StaffNotificationLinkType.STAFF_SCHEDULE,
              locationId: 'loc',
              staffId,
            },
          }),
        ),
      );
    expect(build('s-anna', true, 1)).toMatchObject({
      variant: 'OWN',
      scheduleUrl:
        'https://app.example.com/app/locations/loc/staff/s-anna?tab=shifts',
    });
    expect(build('s-anna', false, 1)).toMatchObject({ variant: 'ONE' });
    expect(build(null, false, 4)).toMatchObject({
      variant: 'MANY',
      names: 'Анна, Ольга, Дмитрий',
      moreCount: 1,
      dayLabel: '11 дек',
      scheduleUrl: 'https://app.example.com/app/locations/loc/staff',
    });
  });

  it('SMS balance: messages when counted, else money with two digits', () => {
    const build = (
      smsLeft: number | null,
      moneyLeft: string | null,
      daysLeft: number,
    ) =>
      payload(
        staffSmsBalanceEmail(
          context({
            kind: StaffNotificationKind.SMS_BALANCE_LOW,
            data: {
              kind: StaffNotificationKind.SMS_BALANCE_LOW,
              smsLeft,
              moneyLeft,
              daysLeft,
            },
            link: {
              type: StaffNotificationLinkType.SMS_CONNECTION,
              locationId: 'loc',
            },
          }),
        ),
      );
    expect(build(210, '12.5', 5)).toMatchObject({
      variant: 'DAYS',
      balance: '210 SMS',
      settingsUrl: 'https://app.example.com/app/locations/loc/notifications',
    });
    expect(String(build(null, '12.5', 0)?.balance).replace(/\s/g, ' ')).toBe(
      '12,50 BYN',
    );
    expect(build(null, null, 0)).toMatchObject({
      variant: 'SOON',
      balance: null,
    });
    // Forecast by credits: only the days, no line about what is left.
    expect(build(null, null, 5)).toMatchObject({
      variant: 'DAYS',
      daysLeft: 5,
      balance: null,
    });
  });
});
