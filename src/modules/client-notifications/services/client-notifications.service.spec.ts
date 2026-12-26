import { ClientBot, ClientBotStatus, SmsReminderKind } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { SMS_DEFAULT_TEXTS } from '../constants/sms-default-texts.js';
import { UpdateClientNotificationsDto } from '../dto/update-client-notifications.dto.js';
import {
  smsLength,
  worstCaseAbonementText,
} from '../rules/sms-length.rules.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { ClientNotificationSettingsService } from './client-notification-settings.service.js';
import { ClientNotificationsService } from './client-notifications.service.js';
import { SmsLocationService } from './sms-location.service.js';

const event = (text: string | null = null, enabled = false) => ({
  enabled,
  text,
});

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
      abonementExpiring: true,
      bonusEarned: false,
      bonusReferral: true,
      bonusExpiring: true,
      levelUp: true,
      levelExpiring: true,
    },
    sms: {
      selfBooked: event(null, true),
      selfRescheduled: event(),
      requestConfirmed: event(),
      staffCreated: event(),
      staffRescheduled: event(),
      staffCancelled: event(),
      sessionStaffChanged: event(),
      sessionCancelled: event(),
      seriesEnrolled: event(),
      seriesChanged: event(),
      seriesEnded: event(),
      seriesLeft: event(),
      waitlistEnrolled: event(),
      reviewRequest: event(),
      certificateRedeemed: event(),
      certificateExpiring: event(),
      abonementExpiring: event(),
      bonusEarned: event(),
      bonusReferral: event(),
      bonusExpiring: event(),
      levelUp: event(),
      levelExpiring: event(),
    },
    reminders: [
      {
        enabled: true,
        kind: SmsReminderKind.DAYS_AT_TIME,
        days: 1,
        time: '12:00',
        hours: 5,
      },
      { enabled: false, kind: SmsReminderKind.HOURS_BEFORE, hours: 1 },
    ],
    reminderText: null,
    certificateLinkText: null,
    ...overrides,
  };
}

function setup(bot: Partial<ClientBot> | null = null) {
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
      bookingPageLink: 'klendo.by/b/lotos',
      certificateLink: 'https://klendo.by/c/Ab3dE7kLm2',
      currency: 'BYN',
    }),
    reviewsEnabled: vi.fn().mockResolvedValue(false),
  };
  const service = new ClientNotificationsService(
    settings as unknown as ClientNotificationSettingsService,
    connections as unknown as SmsConnectionFacade,
    locations as unknown as SmsLocationService,
    { resyncLocation: vi.fn().mockResolvedValue(undefined) } as never,
    {
      getBookingSettings: vi.fn().mockResolvedValue({ brandId: 'brand' }),
    } as never,
    { opened: vi.fn().mockResolvedValue(bot) } as never,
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

describe('ClientNotificationsService.view', () => {
  const working = {
    status: ClientBotStatus.ACTIVE,
    stoppedAt: null,
    brokenAt: null,
  };

  it('tells whether the brand has a bot and whether it sends now', async () => {
    const clientBot = async (bot: Partial<ClientBot> | null) =>
      (await setup(bot).service.view('l1')).clientBot;

    expect(await clientBot(null)).toBeNull();
    expect(await clientBot(working)).toEqual({ sendsNow: true });
    expect(
      await clientBot({ ...working, status: ClientBotStatus.PAUSED }),
    ).toEqual({ sendsNow: false });
    expect(await clientBot({ ...working, stoppedAt: new Date() })).toEqual({
      sendsNow: false,
    });
    expect(await clientBot({ ...working, brokenAt: new Date() })).toEqual({
      sendsNow: false,
    });
  });
});

describe('ClientNotificationsService.update', () => {
  it('saves switches, texts and reminders in order, dropping foreign values', async () => {
    const { service, settings } = setup();
    await service.update(
      'l1',
      dto({
        sms: {
          ...dto().sms,
          staffCancelled: event(' {salon}: отмена {date} ', true),
        },
      }),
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
      {
        enabled: true,
        kind: SmsReminderKind.DAYS_AT_TIME,
        days: 1,
        time: '12:00',
        hours: null,
        telegram: false,
      },
      {
        enabled: false,
        kind: SmsReminderKind.HOURS_BEFORE,
        days: null,
        time: null,
        hours: 1,
        telegram: false,
      },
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
    await service.update(
      'l1',
      dto({ reminderText: SMS_DEFAULT_TEXTS.REMINDER }),
    );
    expect(settings.save.mock.calls[0][1].textReminder).toBeNull();
  });

  it('rejects bad texts with the field', async () => {
    const { service } = setup();
    expect(
      await codeOf(service.update('l1', dto({ reminderText: '  ' }))),
    ).toEqual({ code: 'SMS_TEXT_EMPTY', payload: { field: 'reminderText' } });
    expect(
      await codeOf(
        service.update(
          'l1',
          dto({ sms: { ...dto().sms, selfBooked: event('{service}') } }),
        ),
      ),
    ).toEqual({
      code: 'SMS_TEXT_UNKNOWN_VARIABLE',
      payload: { field: 'sms.selfBooked' },
    });
    expect(
      (
        await codeOf(
          service.update('l1', dto({ reminderText: 'я'.repeat(135) })),
        )
      ).code,
    ).toBe('SMS_TEXT_TOO_LONG');
  });

  describe('abonement expiring row', () => {
    it('keeps its email switch and SMS switch instead of resetting them', async () => {
      const { service, settings } = setup();
      await service.update(
        'l1',
        dto({
          email: { ...dto().email, abonementExpiring: false },
          sms: { ...dto().sms, abonementExpiring: event(null, true) },
        }),
      );
      expect(settings.save.mock.calls[0][1]).toMatchObject({
        emailAbonementExpiring: false,
        smsAbonementExpiring: true,
        textAbonementExpiring: null,
      });
    });

    it('stores a changed text and drops the default one', async () => {
      const { service, settings } = setup();
      await service.update(
        'l1',
        dto({
          sms: {
            ...dto().sms,
            abonementExpiring: event(
              ' {salon}: осталось {visits}, ждём до {validUntil} ',
              true,
            ),
          },
        }),
      );
      expect(settings.save.mock.calls[0][1].textAbonementExpiring).toBe(
        '{salon}: осталось {visits}, ждём до {validUntil}',
      );
      await service.update(
        'l1',
        dto({
          sms: {
            ...dto().sms,
            abonementExpiring: event(
              SMS_DEFAULT_TEXTS.ABONEMENT_EXPIRING,
              true,
            ),
          },
        }),
      );
      expect(settings.save.mock.calls[1][1].textAbonementExpiring).toBeNull();
    });

    it('takes the abonement variables and no certificate or booking ones', async () => {
      const { service } = setup();
      const field = (text: string) =>
        service.update(
          'l1',
          dto({ sms: { ...dto().sms, abonementExpiring: event(text, true) } }),
        );
      await expect(
        field('{salon}: {name}, {visits}, {validUntil} {link}'),
      ).resolves.toBeDefined();
      expect(await codeOf(field('{salon}: {balance}'))).toEqual({
        code: 'SMS_TEXT_UNKNOWN_VARIABLE',
        payload: { field: 'sms.abonementExpiring' },
      });
      expect((await codeOf(field('{salon}: {date}'))).code).toBe(
        'SMS_TEXT_UNKNOWN_VARIABLE',
      );
    });

    it('rejects a text that no longer fits two SMS', async () => {
      const { service } = setup();
      const error = await codeOf(
        service.update(
          'l1',
          dto({
            sms: {
              ...dto().sms,
              abonementExpiring: event('я'.repeat(135) + '{name}', true),
            },
          }),
        ),
      );
      expect(error.code).toBe('SMS_TEXT_TOO_LONG');
    });

    it('its default text fits two SMS with the longest values', () => {
      const text = worstCaseAbonementText(
        SMS_DEFAULT_TEXTS.ABONEMENT_EXPIRING,
        {
          salon: 'Лотос',
          address: null,
          locationPhone: null,
          longestStaff: 'Ольга',
          link: 'klendo.by/v/Ab3dE7k',
          bookingPageLink: 'klendo.by/b/lotos',
          certificateLink: 'https://klendo.by/c/Ab3dE7kLm2',
          currency: 'BYN',
        },
      );
      expect(smsLength(text).segments).toBeLessThanOrEqual(2);
    });
  });

  it('rejects the same reminder twice', async () => {
    const { service, settings } = setup();
    const same = {
      enabled: true,
      kind: SmsReminderKind.HOURS_BEFORE,
      hours: 2,
    };
    expect(
      (
        await codeOf(
          service.update(
            'l1',
            dto({ reminders: [same, { ...same, enabled: false }] }),
          ),
        )
      ).code,
    ).toBe('SMS_REMINDER_DUPLICATE');
    expect(settings.save).not.toHaveBeenCalled();
  });
});
