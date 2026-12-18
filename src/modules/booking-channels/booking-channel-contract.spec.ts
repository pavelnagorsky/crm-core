import { GUARDS_METADATA } from '@nestjs/common/constants';
import { PaymentTrackingMode, Prisma } from '@prisma/client';
import { tokenPayload } from '../auth/testing/factories/token-payload.factory.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { PERMISSIONS_KEY } from '../auth/guards/permission.guard.js';
import { SessionGuard } from '../auth/guards/session.guard.js';
import { BookingSetupResponseDto } from '../bookings/dto/booking-setup-response.dto.js';
import { LocationResponseDto } from '../location/dto/location-response.dto.js';
import { LocationPublicProfile } from '../location/interfaces/location-public-profile.interface.js';
import { DEFAULT_BOOKING_WIDGET_BUTTON_APPEARANCE } from './constants/booking-widget-button.constants.js';
import { BookingPalettesController } from './controllers/booking-palettes.controller.js';
import { BookingPagesController } from './controllers/booking-pages.controller.js';
import { BookingWidgetsController } from './controllers/booking-widgets.controller.js';
import { BookingPageResponseDto } from './dto/booking-page-response.dto.js';
import { BookingWidgetResponseDto } from './dto/booking-widget-response.dto.js';
import { BookingFormConfigDto } from './dto/booking-form-config.dto.js';
import { PublicBookingPageResponseDto } from './dto/public-booking-page-response.dto.js';
import { PublicBookingWidgetResponseDto } from './dto/public-booking-widget-response.dto.js';
import { BookingPageScope } from './enums/booking-page-scope.enum.js';
import { BookingPalette } from './enums/booking-palette.enum.js';
import { BookingPageWithLocations } from './interfaces/booking-page-with-locations.interface.js';
import { BookingWidgetWithLocations } from './interfaces/booking-widget-with-locations.interface.js';
import { ChannelResponseContext } from './interfaces/channel-response-context.interface.js';
import { PublicChannelView } from './interfaces/public-channel-view.interface.js';
import { toBookingFormColumns } from './rendering/booking-form.js';

const form = {
  paletteId: BookingPalette.SAGE,
  customPalette: null,
  headline: 'Запись',
  caption: 'Выберите услугу',
  showStaff: true,
  showResources: false,
  showBranding: false,
} as BookingFormConfigDto;
const label = {
  id: 'location',
  brandId: 'brand',
  name: 'Центр',
  bookingSlug: 'centr',
  city: 'Минск',
  addressLine: 'Address',
};
const other = { ...label, id: 'other', name: 'Немига', bookingSlug: 'nemiga' };

function page(
  overrides: Partial<BookingPageWithLocations> = {},
): BookingPageWithLocations {
  return {
    id: 'page',
    locationId: 'location',
    scope: BookingPageScope.LOCATION,
    title: 'Internal CRM title',
    heading: 'Heading',
    slug: 'salon',
    tagline: 'Tagline',
    html: '<p>Description</p>',
    metaTitle: 'SEO title',
    metaDescription: 'SEO description',
    googleAnalyticsId: null,
    yandexMetrikaId: null,
    coverFileId: null,
    coverFile: null,
    status: 'DRAFT',
    publishedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    location: label,
    locations: [],
    ...toBookingFormColumns(form),
    ...overrides,
  } as BookingPageWithLocations;
}

function widget(
  overrides: Partial<BookingWidgetWithLocations> = {},
): BookingWidgetWithLocations {
  return {
    id: 'widget',
    locationId: 'location',
    title: 'Widget',
    titleKey: 'widget',
    placement: 'DIALOG',
    trigger: 'FLOATING_BUTTON',
    buttonPosition: 'BOTTOM_RIGHT',
    buttonAppearance: { ...DEFAULT_BOOKING_WIDGET_BUTTON_APPEARANCE },
    googleAnalyticsId: null,
    yandexMetrikaId: null,
    status: 'DRAFT',
    publishedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    location: label,
    locations: [],
    ...toBookingFormColumns(form),
    ...overrides,
  } as BookingWidgetWithLocations;
}

const profile = {
  id: 'location',
  name: 'Internal location name',
  countryCode: 'BY',
  city: 'Минск',
  addressLine: 'Address',
  bookingSlug: 'centr',
  latitude: null,
  longitude: null,
  brand: { name: 'Brand', logoFile: null },
  hours: { week: [], overrides: [] },
} as unknown as LocationPublicProfile;
const view = (
  location = profile,
): PublicChannelView & { setup: BookingSetupResponseDto } => ({
  location,
  setup: new BookingSetupResponseDto(),
  reviews: null,
  locations: null,
  network: null,
  bonusProgramEnabled: false,
});
const context = (
  overrides: Partial<ChannelResponseContext> = {},
): ChannelResponseContext => ({
  pagePaths: new Map(),
  readable: new Set(['location', 'other']),
  ...overrides,
});

function responses(p: BookingPageWithLocations, w: BookingWidgetWithLocations) {
  return [
    BookingPageResponseDto.fromEntity(p, context()),
    BookingWidgetResponseDto.fromEntity(w, context()),
    PublicBookingPageResponseDto.from(p, view()),
    PublicBookingWidgetResponseDto.from(w, view()),
  ];
}

describe('Location contacts response contract', () => {
  it.each([
    {
      phone: null,
      instagram: null,
      telegram: null,
      whatsapp: null,
      website: null,
    },
    {
      phone: '+375292332000',
      instagram: '@studio',
      telegram: 'studio',
      whatsapp: '+375292332000',
      website: 'https://example.com',
    },
  ])(
    'includes all keys in admin, booking page and widget responses: %j',
    (contacts) => {
      const location = { ...profile, ...contacts };
      const pageResponse = PublicBookingPageResponseDto.from(
        page(),
        view(location),
      );
      const widgetResponse = PublicBookingWidgetResponseDto.from(
        widget(),
        view(location),
      );
      for (const response of [
        LocationResponseDto.fromEntity(
          {
            ...location,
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
            geocodedQuery: null,
          } as never,
          true,
        ),
        pageResponse.location,
        widgetResponse.location,
      ])
        expect(JSON.parse(JSON.stringify(response))).toMatchObject(contacts);
      for (const response of [pageResponse, widgetResponse])
        for (const field of Object.keys(contacts))
          expect(response).not.toHaveProperty(field);
    },
  );

  it('shows coordinates instead of a map widget link', () => {
    const response = PublicBookingPageResponseDto.from(
      page(),
      view({
        ...profile,
        latitude: new Prisma.Decimal('53.9'),
        longitude: new Prisma.Decimal('27.56'),
      }),
    );
    expect(response.location).toMatchObject({
      latitude: 53.9,
      longitude: 27.56,
    });
    expect(response.location).not.toHaveProperty('mapWidgetUrl');
  });
});

describe('booking channel response contract', () => {
  it('maps heading, texts and analytics unchanged in admin and public responses', () => {
    for (const heading of ['  Public title  ', null, '', '<b>Plain text</b>'])
      for (const analytics of [
        { googleAnalyticsId: 'G-ABC123DEF4', yandexMetrikaId: '12345678' },
        { googleAnalyticsId: null, yandexMetrikaId: null },
      ]) {
        const record = page({ heading, ...analytics });
        expect(
          BookingPageResponseDto.fromEntity(record, context()),
        ).toMatchObject({
          heading,
          ...analytics,
        });
        const response = PublicBookingPageResponseDto.from(record, view());
        expect(response.page).toMatchObject({
          heading,
          html: record.html,
          tagline: record.tagline,
          metaTitle: record.metaTitle,
          ...analytics,
        });
        expect(response.location).toMatchObject({
          brandName: 'Brand',
          city: 'Минск',
          addressLine: 'Address',
        });
        const widgetResponse = PublicBookingWidgetResponseDto.from(
          widget(analytics),
          view(),
        );
        expect(widgetResponse.widget).toMatchObject(analytics);
        expect(widgetResponse.widget).not.toHaveProperty('stats');
      }
  });

  it('maps the cover in admin and public responses', () => {
    const coverFile = {
      id: 'cover',
      mimeType: 'image/jpeg',
      fileName: 'cover.jpg',
      url: 'https://example.com/cover.jpg',
    };
    const record = page({ coverFileId: 'cover', coverFile } as never);
    const expected = { id: 'cover', name: 'cover.jpg', url: coverFile.url };
    expect(BookingPageResponseDto.fromEntity(record, context()).cover).toEqual(
      expected,
    );
    expect(
      PublicBookingPageResponseDto.from(record, view()).page.cover,
    ).toEqual(expected);
  });

  it('lists the anchor alone for a channel of one location, the members in order for a network', () => {
    const single = BookingPageResponseDto.fromEntity(page(), context());
    expect(single.scope).toBe(BookingPageScope.LOCATION);
    expect(single.locations.map((item) => item.id)).toEqual(['location']);
    expect(single.stats.byLocation).toBeNull();

    const network = page({
      scope: BookingPageScope.NETWORK,
      locations: [{ location: other }, { location: label }],
    } as never);
    const response = BookingPageResponseDto.fromEntity(
      network,
      context({
        pagePaths: new Map([['other', 'nemiga-page']]),
        readable: new Set(['location']),
        stats: {
          views: 3,
          formOpens: 2,
          branchSelects: 1,
          bookings: 3,
          byLocation: [
            { locationId: 'location', bookings: 1 },
            { locationId: 'other', bookings: 2 },
          ],
        },
      }),
    );
    expect(response.locations.map((item) => [item.id, item.pagePath])).toEqual([
      ['other', 'nemiga-page'],
      ['location', null],
    ]);
    // Bookings of a location the reader cannot read are left out of the split, not the totals.
    expect(response.stats).toMatchObject({ bookings: 3, branchSelects: 1 });
    expect(response.stats.byLocation).toEqual([
      { locationId: 'location', bookings: 1 },
    ]);

    const widgetResponse = BookingWidgetResponseDto.fromEntity(
      widget({
        locations: [{ location: label }, { location: other }],
      } as never),
      context(),
    );
    expect(widgetResponse.locations.map((item) => item.bookingSlug)).toEqual([
      'centr',
      'nemiga',
    ]);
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

  it('returns identical themes of every catalog preset in all four responses', async () => {
    const { responseValue: catalog } =
      await new BookingPalettesController().palettes();
    for (const preset of catalog!.presets) {
      const columns = toBookingFormColumns({
        ...form,
        paletteId: preset.id,
      } as BookingFormConfigDto);
      for (const key of [
        'customBackground',
        'customSurface',
        'customText',
        'customMuted',
        'customAccent',
        'customAccentText',
      ] as const)
        expect(columns[key]).toBeNull();
      for (const response of responses(page(columns), widget(columns))) {
        expect(response.theme).toEqual(preset.theme);
        expect(JSON.stringify(response)).not.toContain('buttonLabel');
        expect(JSON.stringify(response)).not.toContain('showServiceImages');
      }
    }
  });

  it('maps CUSTOM colors and clears them when switching back', () => {
    const customPalette = {
      background: '#FFFFFF',
      surface: '#F7F8FA',
      text: '#17202A',
      muted: '#6C7785',
      accent: '#1E6A48',
      accentText: '#FFFFFF',
    };
    for (const selected of [
      { ...form, paletteId: BookingPalette.CUSTOM, customPalette },
      form,
    ]) {
      const columns = toBookingFormColumns(selected as BookingFormConfigDto);
      expect(columns.customAccent).toBe(selected.customPalette?.accent ?? null);
      for (const response of responses(page(columns), widget(columns))) {
        const config = 'form' in response ? response.form : response.config;
        expect(config.customPalette).toEqual(selected.customPalette);
        if (selected.customPalette)
          expect(response.theme).toEqual({
            ...customPalette,
            line: 'rgba(23,32,42,0.14)',
          });
      }
    }
  });
});

describe.each(['page', 'widget'] as const)(
  '%s stats response contract',
  (kind) => {
    const record =
      kind === 'page' ? page({ id: 'channel' }) : widget({ id: 'channel' });
    const totals = {
      views: 25,
      formOpens: 8,
      branchSelects: 0,
      bookings: 4,
      byLocation: [],
    };
    const controller = (owner: object, contexts: object) =>
      kind === 'page'
        ? new BookingPagesController(owner as never, contexts as never)
        : new BookingWidgetsController(owner as never, contexts as never);
    const loader = (fn: ReturnType<typeof vi.fn>) => ({
      forPages: fn,
      forWidgets: fn,
    });

    it('includes totals in list and ID responses with one context read', async () => {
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
      const load = vi
        .fn()
        .mockImplementation(
          async (channels: { id: string }[]) =>
            new Map(
              channels.map((channel) => [
                channel.id,
                context({
                  stats: channel.id === 'channel' ? totals : undefined,
                }),
              ]),
            ),
        );
      const token = tokenPayload();
      const list = await controller(owner, loader(load)).list(
        'location',
        token,
      );
      expect(list.responseValue?.[0].stats).toMatchObject({
        views: 25,
        formOpens: 8,
        bookings: 4,
      });
      expect(list.responseValue?.[1].stats).toMatchObject({
        views: 0,
        formOpens: 0,
        bookings: 0,
      });
      expect(load).toHaveBeenCalledOnce();
      const detail = await controller(owner, loader(load)).findById(
        'location',
        'channel',
        token,
      );
      expect(detail.responseValue?.stats).toMatchObject({ views: 25 });
      expect(
        kind === 'page'
          ? owner.findInLocation
          : owner.findInLocationWithHistory,
      ).toHaveBeenCalledWith('location', 'channel');
    });

    it('does not read stats when the channel is inaccessible', async () => {
      const owner = {
        findInLocation: vi.fn().mockRejectedValue(new Error('not found')),
        findInLocationWithHistory: vi
          .fn()
          .mockRejectedValue(new Error('not found')),
      };
      const load = vi.fn();
      await expect(
        controller(owner, loader(load)).findById(
          'other-location',
          'channel',
          tokenPayload(),
        ),
      ).rejects.toThrow('not found');
      expect(load).not.toHaveBeenCalled();
    });
  },
);
