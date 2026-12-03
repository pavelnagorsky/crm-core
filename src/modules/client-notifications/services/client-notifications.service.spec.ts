import { SmsReminderKind } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { UpdateClientNotificationsDto } from '../dto/update-client-notifications.dto.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { ClientNotificationsService } from './client-notifications.service.js';
import { SmsLocationService } from './sms-location.service.js';

const event = (text: string | null = null, enabled = false) => ({ enabled, text });

function dto(
  overrides: Partial<UpdateClientNotificationsDto> = {},
): UpdateClientNotificationsDto {
  return {
    email: {
      staffCreated: true,
      staffRescheduled: false,
      staffCancelled: true,
      certificateRedeemed: true,
      certificateExpiring: true,
    },
    sms: {
      selfBooked: event(null, true),
      selfRescheduled: event(),
      requestConfirmed: event(),
      staffCreated: event(),
      staffRescheduled: event(),
      staffCancelled: event(),
      reviewRequest: event(),
      certificateRedeemed: event(),
      certificateExpiring: event(),
    },
    reminders: [
      { enabled: true, kind: SmsReminderKind.DAYS_AT_TIME, days: 1, time: '12:00', hours: 5 },
      { enabled: false, kind: SmsReminderKind.HOURS_BEFORE, hours: 1 },
    ],
    reminderText: null,
    certificateLinkText: null,
    ...overrides,
  };
}

function setup() {
  const settings = {
    get: vi.fn().mockResolvedValue(defaultClientNotifications('l1')),
    reminders: vi.fn().mockResolvedValue([]),
    save: vi.fn(),
  };
  const connections = { view: vi.fn().mockResolvedValue(null) };
  const locations = {
    lengthContext: vi.fn().mockResolvedValue({
      salon: 'Лотос',
      address: null,
      locationPhone: null,
      longestStaff: 'Ольга',
      link: 'klendo.by/v/Ab3dE7k',
      certificateLink: 'https://klendo.by/c/Ab3dE7kLm2',
      currency: 'BYN',
    }),
    reviewsEnabled: vi.fn().mockResolvedValue(false),
  };
  const service = new ClientNotificationsService(
    settings as unknown as ClientNotificationSettingsService,
    connections as unknown as SmsConnectionFacade,
    locations as unknown as SmsLocationService,
  );
  return { service, settings };
}

async function codeOf(promise: Promise<unknown>) {
  const error = await promise.catch((e: unknown) => e);
  expect(error).toBeInstanceOf(AppException);
  return {
    code: (error as AppException).errorCode,
    payload: (error as AppException).payload,
  };
}

describe('ClientNotificationsService.update', () => {
  it('saves switches, texts and reminders in order, dropping foreign values', async () => {
    const { service, settings } = setup();
    await service.update(
      'l1',
      dto({ sms: { ...dto().sms, staffCancelled: event(' {salon}: отмена {date} ', true) } }),
    );
    const [, row, reminders] = settings.save.mock.calls[0];
    expect(row).toMatchObject({
      emailStaffRescheduled: false,
      smsSelfBooked: true,
      smsStaffCancelled: true,
      textStaffCancelled: '{salon}: отмена {date}',
      textSelfBooked: null,
      textReminder: null,
    });
    expect(reminders).toEqual([
      { enabled: true, kind: SmsReminderKind.DAYS_AT_TIME, days: 1, time: '12:00', hours: null },
      { enabled: false, kind: SmsReminderKind.HOURS_BEFORE, days: null, time: null, hours: 1 },
    ]);
  });

  it('saves the review request row and returns the reviews switch of the location', async () => {
    const { service, settings } = setup();
    const view = await service.update(
      'l1',
      dto({
        sms: {
          ...dto().sms,
          reviewRequest: event(' {salon}: оцените визит {link} ', true),
        },
      }),
    );
    expect(settings.save.mock.calls[0][1]).toMatchObject({
      smsReviewRequest: true,
      textReviewRequest: '{salon}: оцените визит {link}',
    });
    expect(view.reviewsEnabled).toBe(false);

    await service.update(
      'l1',
      dto({
        sms: {
          ...dto().sms,
          reviewRequest: event(SMS_DEFAULT_TEXTS.REVIEW_REQUEST, true),
        },
      }),
    );
    expect(settings.save.mock.calls[1][1].textReviewRequest).toBeNull();
  });

  it('a text equal to the default is stored as null', async () => {
    const { service, settings } = setup();
    await service.update('l1', dto({ reminderText: SMS_DEFAULT_TEXTS.REMINDER }));
    expect(settings.save.mock.calls[0][1].textReminder).toBeNull();
  });

  it('rejects bad texts with the field', async () => {
    const { service } = setup();
    expect(
      await codeOf(service.update('l1', dto({ reminderText: '  ' }))),
    ).toEqual({ code: 'SMS_TEXT_EMPTY', payload: { field: 'reminderText' } });
    expect(
      await codeOf(
        service.update('l1', dto({ sms: { ...dto().sms, selfBooked: event('{service}') } })),
      ),
    ).toEqual({
      code: 'SMS_TEXT_UNKNOWN_VARIABLE',
      payload: { field: 'sms.selfBooked' },
    });
    expect(
      (await codeOf(service.update('l1', dto({ reminderText: 'я'.repeat(135) })))).code,
    ).toBe('SMS_TEXT_TOO_LONG');
  });

  it('rejects the same reminder twice', async () => {
    const { service, settings } = setup();
    const same = { enabled: true, kind: SmsReminderKind.HOURS_BEFORE, hours: 2 };
    expect(
      (await codeOf(service.update('l1', dto({ reminders: [same, { ...same, enabled: false }] })))).code,
    ).toBe('SMS_REMINDER_DUPLICATE');
    expect(settings.save).not.toHaveBeenCalled();
  });
});
