import { DEFAULT_BOOKING_WIDGET_BUTTON_APPEARANCE } from './constants/booking-widget-button.constants.js';
import { AuditActorRole } from '../audit/enums/audit-actor-role.enum.js';
import { tokenPayload } from '../auth/testing/factories/token-payload.factory.js';
const actor = {
  id: 'owner',
  name: 'Owner',
  role: AuditActorRole.OWNER,
} as const;
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { HttpStatus } from '@nestjs/common';
import { BookingWidget, PaymentTrackingMode, Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { PERMISSIONS_KEY } from '../auth/guards/permission.guard.js';
import { SessionGuard } from '../auth/guards/session.guard.js';
import { BookingSetupResponseDto } from '../bookings/dto/booking-setup-response.dto.js';
import { LocationResponseDto } from '../location/dto/location-response.dto.js';
import { LocationPublicProfile } from '../location/interfaces/location-public-profile.interface.js';
import { BookingPalettesController } from './controllers/booking-palettes.controller.js';
import { BookingPagesController } from './controllers/booking-pages.controller.js';
import { BookingWidgetsController } from './controllers/booking-widgets.controller.js';
import { BookingPageResponseDto } from './dto/booking-page-response.dto.js';
import { BookingWidgetResponseDto } from './dto/booking-widget-response.dto.js';
import { PublicBookingPageResponseDto } from './dto/public-booking-page-response.dto.js';
import { PublicBookingWidgetResponseDto } from './dto/public-booking-widget-response.dto.js';
import { SaveBookingPageDto } from './dto/save-booking-page.dto.js';
import { SaveBookingWidgetDto } from './dto/save-booking-widget.dto.js';
import { BookingPalette } from './enums/booking-palette.enum.js';
import { BookingPageWithCover } from './interfaces/booking-page-with-cover.interface.js';
import { BookingPagesService } from './services/booking-pages.service.js';
import { BookingWidgetsService } from './services/booking-widgets.service.js';

const form = {
  paletteId: BookingPalette.SAGE,
  customPalette: null,
  headline: 'Запись',
  caption: 'Выберите услугу',
  showStaff: true,
  showBranding: false,
};
const pageInput = {
  title: 'Internal CRM title',
  heading: null,
  slug: 'salon',
  tagline: 'Tagline',
  html: '<p>Description</p>',
  metaTitle: 'SEO title',
  metaDescription: 'SEO description',
  coverFileId: null,
  form,
};
const widgetInput = {
  title: 'Widget',
  placement: 'DIALOG',
  trigger: 'FLOATING_BUTTON',
  buttonPosition: 'BOTTOM_RIGHT',
  status: 'DRAFT',
  buttonAppearance: { ...DEFAULT_BOOKING_WIDGET_BUTTON_APPEARANCE },
  form,
};
const location = {
  id: 'location',
  name: 'Internal location name',
  city: 'Минск',
  addressLine: 'Address',
  brand: { name: 'Brand', logoFile: null },
} as LocationPublicProfile;
const setup = new BookingSetupResponseDto();

describe('Location contacts response contract', () => {
  it.each([
    {
      phone: null,
      instagram: null,
      telegram: null,
      whatsapp: null,
      website: null,
      mapWidgetUrl: null,
    },
    {
      phone: '+375292332000',
      instagram: '@studio',
      telegram: 'studio',
      whatsapp: '+375292332000',
      website: 'https://example.com',
      mapWidgetUrl: 'https://yandex.ru/map-widget/v1/',
    },
  ])(
    'includes all keys in admin, booking page and widget responses: %j',
    (contacts) => {
      const profile = { ...location, ...contacts };
      const page = {
        ...pageInput,
        ...form,
        palette: form.paletteId,
        id: 'page',
        coverFile: null,
      } as unknown as BookingPageWithCover;
      const widget = {
        ...widgetInput,
        ...form,
        palette: form.paletteId,
        id: 'widget',
      } as unknown as BookingWidget;
      const pageResponse = PublicBookingPageResponseDto.from(
        page,
        profile,
        setup,
      );
      const widgetResponse = PublicBookingWidgetResponseDto.from(
        widget,
        profile,
        setup,
      );
      for (const response of [
        LocationResponseDto.fromEntity({
          ...profile,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          restoredAt: null,
          reviewsEnabled: true,
          googleReviewUrl: null,
          yandexReviewUrl: null,
          priceRoundingStep: new Prisma.Decimal('1.00'),
          paymentTrackingMode: PaymentTrackingMode.MANUAL,
          paymentTrackingSince: new Date(),
        }),
        pageResponse.location,
        widgetResponse.location,
      ]) {
        expect(JSON.parse(JSON.stringify(response))).toMatchObject(contacts);
      }
      for (const response of [pageResponse, widgetResponse]) {
        for (const field of Object.keys(contacts))
          expect(response).not.toHaveProperty(field);
      }
    },
  );
});

function repository() {
  return {
    findUnique: vi.fn().mockResolvedValue(null),
    findFirst: vi
      .fn()
      .mockImplementation(async ({ where }) =>
        where.id ? { id: 'channel', status: 'DRAFT' } : null,
      ),
    create: vi.fn().mockImplementation(async ({ data }) => ({
      id: 'channel',
      status: 'DRAFT',
      coverFile: null,
      ...data,
    })),
    update: vi.fn().mockImplementation(async ({ data }) => ({
      id: 'channel',
      locationId: 'location',
      status: 'PUBLISHED',
      coverFile: null,
      ...data,
    })),
  };
}

/** A database double whose transaction runs the callback on the same models. */
function withTransaction<T extends object>(models: T) {
  return {
    ...models,
    $transaction: vi.fn((run: (tx: T) => unknown) => run(models)),
  };
}

describe('Booking channel audit', () => {
  it.each(['page', 'widget'] as const)(
    'records %s creation and deletion with its author',
    async (kind) => {
      const events = { publish: vi.fn() };
      const repo = { ...repository(), delete: vi.fn() };
      const publish = { assertTransition: vi.fn() };
      if (kind === 'page') {
        const service = new BookingPagesService(
          withTransaction({ bookingPage: repo }) as never,
          {} as never,
          publish as never,
          events as never,
          { invalidate: vi.fn() } as never,
          {} as never,
        );
        const saved = await service.create(
          'location',
          plainToInstance(SaveBookingPageDto, pageInput),
          actor,
        );
        repo.findFirst.mockResolvedValue(saved);
        await service.delete('location', 'channel', actor);
      } else {
        const service = new BookingWidgetsService(
          withTransaction({ bookingWidget: repo }) as never,
          publish as never,
          events as never,
        );
        const saved = await service.create(
          'location',
          plainToInstance(SaveBookingWidgetDto, widgetInput),
          actor,
        );
        repo.findFirst.mockResolvedValue(saved);
        await service.delete('location', 'channel', actor);
      }
      const prefix = kind === 'page' ? 'BOOKING_PAGE' : 'BOOKING_WIDGET';
      expect(events.publish).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          type: `${prefix.toLowerCase().replace('_', '-')}.created`,
        }),
        expect.objectContaining({
          actor,
          locationId: 'location',
          audit: expect.objectContaining({
            entityType: prefix,
            eventType: `${prefix}_CREATED`,
          }),
        }),
      );
      expect(events.publish).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          type: `${prefix.toLowerCase().replace('_', '-')}.deleted`,
        }),
        expect.objectContaining({
          actor,
          audit: expect.objectContaining({
            eventType: `${prefix}_DELETED`,
            payload: expect.objectContaining({
              title: kind === 'page' ? pageInput.title : widgetInput.title,
            }),
          }),
        }),
      );
    },
  );

  it('records button appearance changes with their previous value', async () => {
    const events = { publish: vi.fn() };
    const repo = repository();
    const service = new BookingWidgetsService(
      withTransaction({ bookingWidget: repo }) as never,
      {} as never,
      events as never,
    );
    const saved = await service.create(
      'location',
      plainToInstance(SaveBookingWidgetDto, {
        ...widgetInput,
        buttonAppearance: {
          ...DEFAULT_BOOKING_WIDGET_BUTTON_APPEARANCE,
          text: 'Old',
        },
      }),
      actor,
    );
    events.publish.mockClear();
    repo.findFirst.mockImplementation(async ({ where }) =>
      where.id ? saved : null,
    );
    await service.update(
      'location',
      'channel',
      plainToInstance(SaveBookingWidgetDto, {
        ...widgetInput,
        buttonAppearance: {
          ...DEFAULT_BOOKING_WIDGET_BUTTON_APPEARANCE,
          text: 'New',
        },
      }),
      actor,
    );
    expect(events.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ type: 'booking-widget.updated' }),
      expect.objectContaining({
        audit: expect.objectContaining({
          eventType: 'BOOKING_WIDGET_UPDATED',
          payload: expect.objectContaining({
            changes: expect.arrayContaining([
              {
                field: 'buttonAppearance',
                from: JSON.stringify({
                  ...DEFAULT_BOOKING_WIDGET_BUTTON_APPEARANCE,
                  text: 'Old',
                }),
                to: JSON.stringify({
                  ...DEFAULT_BOOKING_WIDGET_BUTTON_APPEARANCE,
                  text: 'New',
                }),
              },
            ]),
          }),
        }),
      }),
    );
  });

  it.each(['page', 'widget'] as const)(
    'records %s publication only after a successful transition',
    async (kind) => {
      const events = { publish: vi.fn() };
      const repo = repository();
      const publish = { assertTransition: vi.fn() };
      const service =
        kind === 'page'
          ? new BookingPagesService(
              withTransaction({ bookingPage: repo }) as never,
              {} as never,
              publish as never,
              events as never,
              { invalidate: vi.fn() } as never,
              {} as never,
            )
          : new BookingWidgetsService(
              withTransaction({ bookingWidget: repo }) as never,
              publish as never,
              events as never,
            );
      repo.findFirst.mockResolvedValue({
        id: 'channel',
        locationId: 'location',
        title: 'Channel',
        status: 'DRAFT',
      });
      await service.changeStatus('location', 'channel', 'PUBLISHED', actor);
      expect(events.publish).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          type: `booking-${kind}.status-changed`,
        }),
        expect.objectContaining({
          audit: expect.objectContaining({
            eventType:
              kind === 'page'
                ? 'BOOKING_PAGE_STATUS_CHANGED'
                : 'BOOKING_WIDGET_STATUS_CHANGED',
            payload: expect.objectContaining({
              changes: expect.arrayContaining([
                { field: 'status', from: 'DRAFT', to: 'PUBLISHED' },
              ]),
            }),
          }),
        }),
      );
      events.publish.mockClear();
      publish.assertTransition.mockRejectedValue(new Error('Not bookable'));
      await expect(
        service.changeStatus('location', 'channel', 'PUBLISHED', actor),
      ).rejects.toThrow('Not bookable');
      expect(events.publish).not.toHaveBeenCalled();
    },
  );
});

describe('booking channel contract', () => {
  const db = withTransaction({
    bookingPage: repository(),
    bookingWidget: repository(),
  });
  const files = { findById: vi.fn() };
  const pages = new BookingPagesService(
    db as never,
    files as never,
    {} as never,
    { publish: vi.fn() } as never,
    { invalidate: vi.fn() } as never,
    {} as never,
  );
  const widgets = new BookingWidgetsService(
    db as never,
    {} as never,
    { publish: vi.fn() } as never,
  );
  beforeEach(() => vi.clearAllMocks());

  it.each(['DRAFT', 'PUBLISHED'])(
    'rejects creating another page when the location has a %s page',
    async (status) => {
      db.bookingPage.findFirst.mockResolvedValueOnce({
        id: 'existing',
        status,
      });
      const error = await pages
        .create(
          'location',
          plainToInstance(SaveBookingPageDto, pageInput),
          actor,
        )
        .catch((error: unknown) => error);

      expect(error).toBeInstanceOf(AppException);
      expect((error as AppException).errorCode).toBe(
        ErrorCode.BOOKING_PAGE_ALREADY_EXISTS.code,
      );
      expect((error as AppException).getStatus()).toBe(HttpStatus.CONFLICT);
      expect(db.bookingPage.create).not.toHaveBeenCalled();
      expect(db.bookingPage.findUnique).not.toHaveBeenCalled();
      expect(files.findById).not.toHaveBeenCalled();
    },
  );

  it('allows creating a page when only another location has a page', async () => {
    db.bookingPage.findFirst.mockImplementationOnce(async ({ where }) =>
      where.locationId === 'other-location' ? { id: 'existing' } : null,
    );

    const saved = await pages.create(
      'location',
      plainToInstance(SaveBookingPageDto, pageInput),
      actor,
    );

    expect(saved.locationId).toBe('location');
    expect(db.bookingPage.findFirst).toHaveBeenCalledWith({
      where: { locationId: 'location' },
      select: { id: true },
    });
    expect(db.bookingPage.create).toHaveBeenCalledOnce();
  });

  it.each(['create', 'update'] as const)(
    '%s persists heading and maps it unchanged in admin and public responses',
    async (operation) => {
      for (const heading of [
        '  Public title  ',
        null,
        '',
        '<b>Plain text</b>',
      ]) {
        const dto = plainToInstance(SaveBookingPageDto, {
          ...pageInput,
          heading,
        });
        const saved =
          operation === 'create'
            ? await pages.create('location', dto, actor)
            : await pages.update('location', 'channel', dto, actor);
        expect(db.bookingPage[operation]).toHaveBeenLastCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ heading: dto.heading }),
          }),
        );
        expect(BookingPageResponseDto.fromEntity(saved).heading).toBe(
          dto.heading,
        );
        const response = PublicBookingPageResponseDto.from(
          saved,
          location,
          setup,
        );
        expect(response.page.heading).toBe(dto.heading);
        expect(response.page).toMatchObject({
          html: pageInput.html,
          tagline: pageInput.tagline,
          metaTitle: pageInput.metaTitle,
        });
        expect(response.location).toMatchObject({
          brandName: 'Brand',
          city: 'Минск',
          addressLine: 'Address',
        });
      }
    },
  );

  it.each(['create', 'update'] as const)(
    '%s persists analytics settings and exposes them in admin and public responses',
    async (operation) => {
      for (const analytics of [
        { googleAnalyticsId: 'G-ABC123DEF4', yandexMetrikaId: '12345678' },
        { googleAnalyticsId: 'G-ABC123DEF4', yandexMetrikaId: null },
        { googleAnalyticsId: null, yandexMetrikaId: '12345678' },
        { googleAnalyticsId: null, yandexMetrikaId: null },
      ]) {
        const dto = plainToInstance(SaveBookingPageDto, {
          ...pageInput,
          ...analytics,
        });
        const saved =
          operation === 'create'
            ? await pages.create('location', dto, actor)
            : await pages.update('location', 'channel', dto, actor);
        expect(db.bookingPage[operation]).toHaveBeenLastCalledWith(
          expect.objectContaining({ data: expect.objectContaining(analytics) }),
        );
        expect(BookingPageResponseDto.fromEntity(saved)).toMatchObject(
          analytics,
        );
        expect(
          PublicBookingPageResponseDto.from(saved, location, setup).page,
        ).toMatchObject(analytics);
      }
    },
  );

  it('preserves omitted analytics settings on update and clears blank IDs', async () => {
    const existing = {
      googleAnalyticsId: 'G-ABC123DEF4',
      yandexMetrikaId: '12345678',
    };
    db.bookingPage.update.mockImplementationOnce(async ({ data }) => ({
      id: 'channel',
      ...existing,
      ...data,
    }));
    const saved = await pages.update(
      'location',
      'channel',
      plainToInstance(SaveBookingPageDto, pageInput),
      actor,
    );
    expect(saved).toMatchObject(existing);
    const data = db.bookingPage.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('googleAnalyticsId');
    expect(data).not.toHaveProperty('yandexMetrikaId');

    await pages.update(
      'location',
      'channel',
      plainToInstance(SaveBookingPageDto, {
        ...pageInput,
        googleAnalyticsId: ' ',
        yandexMetrikaId: '',
      }),
      actor,
    );
    expect(db.bookingPage.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          googleAnalyticsId: null,
          yandexMetrikaId: null,
        }),
      }),
    );
  });

  it.each(['create', 'update'] as const)(
    '%s persists widget analytics settings',
    async (operation) => {
      for (const analytics of [
        { googleAnalyticsId: 'G-ABC123DEF4', yandexMetrikaId: '12345678' },
        { googleAnalyticsId: null, yandexMetrikaId: null },
      ]) {
        const dto = plainToInstance(SaveBookingWidgetDto, {
          ...widgetInput,
          ...analytics,
        });
        const saved =
          operation === 'create'
            ? await widgets.create('location', dto, actor)
            : await widgets.update('location', 'channel', dto, actor);
        expect(db.bookingWidget[operation]).toHaveBeenLastCalledWith(
          expect.objectContaining({ data: expect.objectContaining(analytics) }),
        );
        expect(BookingWidgetResponseDto.fromEntity(saved)).toMatchObject(
          analytics,
        );
        const response = PublicBookingWidgetResponseDto.from(
          saved,
          location,
          setup,
        );
        expect(response.widget).toMatchObject(analytics);
        expect(response.widget).not.toHaveProperty('stats');
      }
    },
  );

  it('preserves omitted widget analytics on update and clears blank IDs', async () => {
    await widgets.update(
      'location',
      'channel',
      plainToInstance(SaveBookingWidgetDto, widgetInput),
      actor,
    );
    const data = db.bookingWidget.update.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('googleAnalyticsId');
    expect(data).not.toHaveProperty('yandexMetrikaId');
    await widgets.update(
      'location',
      'channel',
      plainToInstance(SaveBookingWidgetDto, {
        ...widgetInput,
        googleAnalyticsId: ' ',
        yandexMetrikaId: '',
      }),
      actor,
    );
    expect(db.bookingWidget.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          googleAnalyticsId: null,
          yandexMetrikaId: null,
        }),
      }),
    );
  });

  it('preserves cover resolution and response mapping', async () => {
    const coverFile = {
      id: 'cover',
      mimeType: 'image/jpeg',
      fileName: 'cover.jpg',
      url: 'https://example.com/cover.jpg',
    };
    files.findById.mockResolvedValue(coverFile);
    const dto = plainToInstance(SaveBookingPageDto, {
      ...pageInput,
      coverFileId: 'cover',
    });
    const saved = await pages.create('location', dto, actor);
    expect(saved.coverFileId).toBe('cover');
    expect(files.findById).toHaveBeenCalledWith('cover');
    const withCover = { ...saved, coverFile } as BookingPageWithCover;
    const expected = { id: 'cover', name: 'cover.jpg', url: coverFile.url };
    expect(BookingPageResponseDto.fromEntity(withCover).cover).toEqual(
      expected,
    );
    expect(
      PublicBookingPageResponseDto.from(withCover, location, setup).page.cover,
    ).toEqual(expected);
  });

  it('serves an authenticated catalog without a scoped permission', async () => {
    const handler = BookingPalettesController.prototype.palettes;
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toEqual([
      JwtAuthGuard,
      SessionGuard,
    ]);
    expect(Reflect.getMetadata(PERMISSIONS_KEY, handler)).toBeUndefined();
    const response = await new BookingPalettesController().palettes();
    expect(response.isSuccess).toBe(true);
    const catalog = response.responseValue!;
    expect(catalog.presets.map((preset) => preset.id)).toEqual(
      Object.values(BookingPalette).filter((id) => id !== 'CUSTOM'),
    );
    expect(catalog.defaultPaletteId).toBe('INK');
    expect(
      catalog.presets.some((preset) => preset.id === catalog.defaultPaletteId),
    ).toBe(true);
    expect(catalog.presets[0]).toMatchObject({
      label: 'Чернила',
      description: 'Тёплый графит и шампань',
    });
    expect(catalog.presets).toHaveLength(26);
  });

  it('persists every catalog preset and returns identical themes in all four responses', async () => {
    const { responseValue: catalog } =
      await new BookingPalettesController().palettes();
    for (const preset of catalog!.presets) {
      const selectedForm = { ...form, paletteId: preset.id };
      const page = await pages.create(
        'location',
        plainToInstance(SaveBookingPageDto, {
          ...pageInput,
          form: selectedForm,
        }),
        actor,
      );
      const widget = await widgets.create(
        'location',
        plainToInstance(SaveBookingWidgetDto, {
          ...widgetInput,
          form: selectedForm,
        }),
        actor,
      );
      for (const record of [page, widget]) {
        expect(record.palette).toBe(preset.id);
        for (const key of [
          'customBackground',
          'customSurface',
          'customText',
          'customMuted',
          'customAccent',
          'customAccentText',
        ]) {
          expect(record[key as keyof typeof record]).toBeNull();
        }
      }
      for (const response of responses(page, widget)) {
        expect(response.theme).toEqual(preset.theme);
        expect(JSON.stringify(response)).not.toContain('buttonLabel');
        expect(JSON.stringify(response)).not.toContain('showServiceImages');
      }
    }
  });

  it('updates pages and widgets to CUSTOM and clears custom columns when switching back', async () => {
    const customPalette = {
      background: '#FFFFFF',
      surface: '#F7F8FA',
      text: '#17202A',
      muted: '#6C7785',
      accent: '#1E6A48',
      accentText: '#FFFFFF',
    };
    for (const selectedForm of [
      { ...form, paletteId: BookingPalette.CUSTOM, customPalette },
      form,
    ]) {
      const page = await pages.update(
        'location',
        'channel',
        plainToInstance(SaveBookingPageDto, {
          ...pageInput,
          form: selectedForm,
        }),
        actor,
      );
      const widget = await widgets.update(
        'location',
        'channel',
        plainToInstance(SaveBookingWidgetDto, {
          ...widgetInput,
          form: selectedForm,
        }),
        actor,
      );
      for (const response of responses(page, widget)) {
        const config = 'form' in response ? response.form : response.config;
        expect(config.customPalette).toEqual(selectedForm.customPalette);
        if (selectedForm.customPalette)
          expect(response.theme).toEqual({
            ...customPalette,
            line: 'rgba(23,32,42,0.14)',
          });
      }
      for (const record of [page, widget]) {
        expect(record.customAccent).toBe(
          selectedForm.customPalette?.accent ?? null,
        );
        expect(record).not.toHaveProperty('line');
      }
    }
  });
});

function responses(page: BookingPageWithCover, widget: BookingWidget) {
  return [
    BookingPageResponseDto.fromEntity(page),
    BookingWidgetResponseDto.fromEntity(widget),
    PublicBookingPageResponseDto.from(page, location, setup),
    PublicBookingWidgetResponseDto.from(widget, location, setup),
  ];
}

describe.each(['page', 'widget'] as const)(
  '%s stats response contract',
  (kind) => {
    const record = {
      ...pageInput,
      ...widgetInput,
      ...form,
      palette: form.paletteId,
      id: 'channel',
      locationId: 'location',
      coverFile: null,
    };
    const totals = { views: 25, formOpens: 8, bookings: 4 };

    it('returns zero stats for a new draft without extra database reads', async () => {
      const owner = { create: vi.fn().mockResolvedValue(record) };
      const load = vi.fn();
      const stats = { forPages: load, forWidgets: load };
      const controller =
        kind === 'page'
          ? new BookingPagesController(owner as never, stats as never)
          : new BookingWidgetsController(owner as never, stats as never);
      const result = await controller.create(
        'location',
        {} as never,
        tokenPayload(),
      );
      expect(result.responseValue?.stats).toEqual({
        views: 0,
        formOpens: 0,
        bookings: 0,
      });
      expect(load).not.toHaveBeenCalled();
    });

    it('includes totals in list and ID responses without per-item queries', async () => {
      const records = [
        { ...record, initializationHistory: [] },
        { ...record, id: 'other', initializationHistory: [] },
      ];
      const owner = {
        list: vi.fn().mockResolvedValue(records),
        findInLocation: vi.fn().mockResolvedValue(record),
        findInLocationWithHistory: vi
          .fn()
          .mockResolvedValue({ ...record, initializationHistory: [] }),
      };
      const load = vi.fn().mockResolvedValue(
        new Map([
          ['channel', totals],
          ['other', { views: 0, formOpens: 0, bookings: 0 }],
        ]),
      );
      const stats = { forPages: load, forWidgets: load };
      const controller =
        kind === 'page'
          ? new BookingPagesController(owner as never, stats as never)
          : new BookingWidgetsController(owner as never, stats as never);
      const list = await controller.list('location');
      expect(list.responseValue?.[0].stats).toEqual(totals);
      expect(list.responseValue?.[1].stats).toEqual({
        views: 0,
        formOpens: 0,
        bookings: 0,
      });
      expect(load).toHaveBeenCalledExactlyOnceWith('location', [
        'channel',
        'other',
      ]);
      const detail = await controller.findById('location', 'channel');
      expect(detail.responseValue?.stats).toEqual(totals);
      expect(
        kind === 'page'
          ? owner.findInLocation
          : owner.findInLocationWithHistory,
      ).toHaveBeenCalledWith('location', 'channel');
      expect(load).toHaveBeenLastCalledWith('location', ['channel']);
    });

    it('does not read stats when the channel is inaccessible', async () => {
      const owner = {
        findInLocation: vi.fn().mockRejectedValue(new Error('not found')),
        findInLocationWithHistory: vi
          .fn()
          .mockRejectedValue(new Error('not found')),
      };
      const load = vi.fn();
      const stats = { forPages: load, forWidgets: load };
      const controller =
        kind === 'page'
          ? new BookingPagesController(owner as never, stats as never)
          : new BookingWidgetsController(owner as never, stats as never);
      await expect(
        controller.findById('other-location', 'channel'),
      ).rejects.toThrow('not found');
      expect(load).not.toHaveBeenCalled();
    });
  },
);
