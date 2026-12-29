import { BookingWidget } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { SaveBookingWidgetDto } from '../dto/save-booking-widget.dto.js';
import { BookingWidgetResponseDto } from '../dto/booking-widget-response.dto.js';
import { PublicBookingWidgetDetailsDto } from '../dto/public-booking-widget-details.dto.js';
import { DEFAULT_BOOKING_WIDGET_BUTTON_APPEARANCE } from '../constants/booking-widget-button.constants.js';
import { BookingWidgetWithLocations } from '../interfaces/booking-widget-with-locations.interface.js';
import { BookingWidgetsService } from './booking-widgets.service.js';
import { tokenPayload } from '../../auth/testing/factories/token-payload.factory.js';

// A platform admin: only they may turn the «Работает на» line off (rules/booking-branding.ts).
const actor = { id: 'admin', name: 'Support', role: AuditActorRole.SUPPORT };
const settings = {
  title: ' Widget ',
  status: 'PUBLISHED',
  placement: 'DIALOG',
  trigger: 'FLOATING_BUTTON',
  buttonPosition: 'BOTTOM_LEFT',
  buttonAppearance: {
    ...DEFAULT_BOOKING_WIDGET_BUTTON_APPEARANCE,
    text: 'Open',
    variant: 'OUTLINE',
    format: 'TEXT',
    radius: 'SMALL',
    size: 'LARGE',
    icon: 'HEART',
    color: '#123456',
    textColor: '#FFFFFF',
    shadow: false,
    fullWidth: true,
    mobileIconOnly: false,
    offset: 48,
  },
  form: {
    paletteId: 'INK',
    customPalette: null,
    headline: ' Booking ',
    caption: ' Caption ',
    showStaff: false,
    showResources: false,
    showBranding: false,
  },
  googleAnalyticsId: 'G-TEST1234',
  yandexMetrikaId: '123',
};

const token = tokenPayload();

function fixture() {
  let saved: BookingWidget | undefined;
  const withLocations = () => ({
    ...saved!,
    location: { id: 'location', brandId: 'brand' },
    locations: [],
  });
  const repo = {
    findFirst: vi.fn().mockImplementation(async ({ where }) =>
      where.id && saved ? withLocations() : null,
    ),
    findUnique: vi.fn().mockImplementation(async () => (saved ? withLocations() : null)),
    findUniqueOrThrow: vi.fn().mockImplementation(async () => withLocations()),
    create: vi.fn().mockImplementation(
      async ({ data }) =>
        (saved = {
          id: 'widget',
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        }),
    ),
    update: vi
      .fn()
      .mockImplementation(async ({ data }) => (saved = { ...saved!, ...data })),
  };
  const publish = { assertTransition: vi.fn() };
  const events = { publish: vi.fn() };
  const tx = { bookingWidget: repo, $queryRaw: vi.fn() };
  const db = {
    bookingWidget: repo,
    $transaction: vi.fn((run: (client: unknown) => unknown) => run(tx)),
  };
  const locations = { findById: vi.fn().mockResolvedValue({ brandId: 'brand' }) };
  const members = {
    activeBrandLocations: vi.fn().mockResolvedValue(
      new Map([
        ['location', 'Центр'],
        ['other', 'Немига'],
      ]),
    ),
    normalize: vi.fn(({ requested }: { requested: string[] }) => [...requested]),
    assertCanManage: vi.fn(),
    replaceWidgetMembers: vi.fn(),
    widgetMemberIds: vi.fn().mockResolvedValue([]),
    namesOf: vi.fn((ids: string[]) => ids.join(', ')),
  };
  const service = new BookingWidgetsService(
    testDb(db),
    publish as never,
    events as never,
    locations as never,
    members as never,
  );
  const dto = (input: object = settings) =>
    plainToInstance(SaveBookingWidgetDto, input);
  return { service, repo, publish, events, members, dto };
}

const context = { pagePaths: new Map<string, string>(), readable: new Set<string>() };

describe('booking widget persistence', () => {
  it('round trips all settings through create, update, reopen, list mapping and public details', async () => {
    const { service, publish, dto } = fixture();
    const created = await service.create('location', dto(), token, actor);
    expect(publish.assertTransition).toHaveBeenCalledExactlyOnceWith(
      'location',
      'DRAFT',
      'PUBLISHED',
    );
    expect(created.publishedAt).toBeInstanceOf(Date);
    const expected = {
      ...settings,
      title: 'Widget',
      form: { ...settings.form, headline: 'Booking', caption: 'Caption' },
    };
    expect(BookingWidgetResponseDto.fromEntity(created, context)).toMatchObject(
      expected,
    );
    publish.assertTransition.mockClear();
    for (const [placement, trigger] of [
      ['INLINE', 'FLOATING_BUTTON'],
      ['SIDEBAR', 'INLINE_BUTTON'],
      ['DIALOG', 'FLOATING_BUTTON'],
    ]) {
      await service.update(
        'location',
        'widget',
        dto({ ...settings, placement, trigger }),
        token,
        actor,
      );
      const reopened = await service.findInLocation('location', 'widget');
      expect(BookingWidgetResponseDto.fromEntity(reopened, context)).toMatchObject({
        ...expected,
        placement,
        trigger: placement === 'INLINE' ? 'INLINE_BUTTON' : trigger,
      });
      expect(
        PublicBookingWidgetDetailsDto.from(reopened).buttonAppearance,
      ).toEqual(settings.buttonAppearance);
      expect(reopened.publishedAt).toEqual(created.publishedAt);
    }
    expect(publish.assertTransition).not.toHaveBeenCalled();
  });

  it('does not save settings or publish an event when publication fails', async () => {
    const { service, repo, publish, events, dto } = fixture();
    await service.create(
      'location',
      dto({ ...settings, status: 'DRAFT' }),
      token,
      actor,
    );
    events.publish.mockClear();
    publish.assertTransition.mockRejectedValue(new Error('Closed'));
    await expect(
      service.update('location', 'widget', dto(), token, actor),
    ).rejects.toThrow('Closed');
    expect(repo.update).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
    await expect(service.create('location', dto(), token, actor)).rejects.toThrow(
      'Closed',
    );
    expect(repo.create).toHaveBeenCalledTimes(1);
  });

  it('clears publishedAt when saving as a draft', async () => {
    const { service, dto } = fixture();
    await service.create('location', dto(), token, actor);
    const saved = await service.update(
      'location',
      'widget',
      dto({ ...settings, status: 'DRAFT' }),
      token,
      actor,
    );
    expect(saved.status).toBe('DRAFT');
    expect(saved.publishedAt).toBeNull();
  });

  it('returns the same full defaults for old widgets in admin and public responses', () => {
    const legacy = {
      palette: 'INK',
      location: { id: 'location', name: 'Центр', bookingSlug: 'centr', city: null, addressLine: null },
      locations: [],
      buttonAppearance: null,
      placement: 'INLINE',
      trigger: 'FLOATING_BUTTON',
    } as unknown as BookingWidgetWithLocations;
    for (const dto of [
      BookingWidgetResponseDto.fromEntity(legacy, context),
      PublicBookingWidgetDetailsDto.from(legacy),
    ]) {
      expect(dto.buttonAppearance).toEqual(
        DEFAULT_BOOKING_WIDGET_BUTTON_APPEARANCE,
      );
      expect(dto.buttonAppearance.text).toBe('Записаться');
      expect(dto.trigger).toBe('INLINE_BUTTON');
      expect(dto).not.toHaveProperty('allowedDomains');
    }
  });

  it('keeps the own location and checks permissions over the old and the new locations', async () => {
    const { service, members, dto } = fixture();
    await service.create('location', dto({ ...settings, status: 'DRAFT' }), token, actor);
    expect(members.assertCanManage).toHaveBeenLastCalledWith(token, ['location']);
    members.widgetMemberIds.mockResolvedValue(['location', 'other']);
    await service.update(
      'location',
      'widget',
      dto({ ...settings, status: 'DRAFT', locationIds: ['location'] }),
      token,
      actor,
    );
    expect(members.assertCanManage).toHaveBeenLastCalledWith(token, ['location', 'other', 'location']);
    expect(members.replaceWidgetMembers).toHaveBeenLastCalledWith('widget', [
      'location',
    ]);
    expect(members.normalize).toHaveBeenLastCalledWith(
      expect.objectContaining({ ownerId: 'location', minimum: 1 }),
    );
  });

  it('keeps the locations when the request leaves them out', async () => {
    const { service, members, dto } = fixture();
    await service.create('location', dto({ ...settings, status: 'DRAFT' }), token, actor);
    members.replaceWidgetMembers.mockClear();
    members.widgetMemberIds.mockResolvedValue(['location', 'other']);
    await service.update('location', 'widget', dto({ ...settings, status: 'DRAFT' }), token, actor);
    expect(members.replaceWidgetMembers).not.toHaveBeenCalled();
    expect(members.assertCanManage).toHaveBeenLastCalledWith(token, [
      'location',
      'other',
      'location',
      'other',
    ]);
  });
});
