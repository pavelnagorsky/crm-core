import { ReviewStatus } from '@prisma/client';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { ExportService } from '../../../../shared/export/export.service.js';
import {
  fixturePages,
  readExportTable,
} from '../../../../shared/export/testing/read-export-table.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ReviewSearchOrderBy } from '../../enums/review-search-order-by.enum.js';
import { ReviewWithVisit } from '../../interfaces/review-with-visit.interface.js';
import { ReviewModerationService } from '../../services/review-moderation.service.js';
import { ReviewsExportService } from './reviews-export.service.js';

const labels = {
  sheet: 'Отзывы',
  reviewedAt: 'Дата отзыва',
  rating: 'Оценка',
  text: 'Текст отзыва',
  authorFirstName: 'Имя автора',
  authorLastName: 'Фамилия автора',
  staffNames: 'Сотрудники',
  visitStartAt: 'Визит',
  visitServices: 'Услуги визита',
  status: 'Статус',
  hiddenReason: 'Причина скрытия',
  replyText: 'Ответ',
  repliedAt: 'Дата ответа',
  repliedByName: 'Автор ответа',
  source: 'Источник',
};

const reviewStatus = { PUBLISHED: 'Опубликован', HIDDEN: 'Скрыт' };

function review(overrides: Partial<ReviewWithVisit> = {}): ReviewWithVisit {
  return {
    id: 'review-1',
    locationId: 'location-1',
    bookingId: 'booking-1',
    clientId: 'client-1',
    rating: 5,
    text: 'Всё отлично',
    authorFirstName: 'Анна',
    authorLastName: 'Иванова',
    reviewedAt: new Date('2026-11-11T21:30:00Z'),
    status: ReviewStatus.PUBLISHED,
    hiddenAt: null,
    hiddenReason: null,
    replyText: 'Спасибо!',
    repliedAt: new Date('2026-11-12T07:00:00Z'),
    repliedByName: 'Мария Петрова',
    source: null,
    importKey: null,
    importBatchId: null,
    createdAt: new Date('2026-11-11T21:30:00Z'),
    updatedAt: new Date('2026-11-11T21:30:00Z'),
    staff: [
      { reviewId: 'review-1', staffId: 'staff-2', staffName: 'Ольга' },
      { reviewId: 'review-1', staffId: 'staff-1', staffName: 'Елена' },
    ],
    visit: {
      startAt: new Date('2026-11-11T15:00:00Z'),
      services: [
        { id: 'service-1', name: 'Стрижка' },
        { id: 'service-2', name: 'Укладка' },
      ],
    },
    ...overrides,
  } as ReviewWithVisit;
}

describe('ReviewsExportService', () => {
  const reviews = { exportPage: vi.fn<ReviewModerationService['exportPage']>() };
  const locations = { getLocale: vi.fn<LocationService['getLocale']>() };
  const locale = { get: vi.fn<LocaleService['get']>() };
  const exports = new ExportService();
  exports.pageSize = 2;
  const service = new ReviewsExportService(
    reviews as unknown as ReviewModerationService,
    locations as unknown as LocationService,
    locale as unknown as LocaleService,
    exports,
  );

  beforeEach(() => {
    reviews.exportPage.mockReset();
    locations.getLocale.mockReset();
    locations.getLocale.mockResolvedValue({
      timezone: 'Europe/Minsk',
      currency: 'BYN',
    });
    locale.get.mockReset();
    locale.get.mockReturnValue({
      documents: { reviews: labels },
      reviewStatus,
    } as unknown as ReturnType<LocaleService['get']>);
  });

  it('exports every review matching the table filters and order, page by page', async () => {
    const pages = fixturePages([
      review(),
      review({
        id: 'review-2',
        rating: 2,
        text: 'Долго ждали',
        authorLastName: null,
        status: ReviewStatus.HIDDEN,
        hiddenReason: 'спам',
        replyText: null,
        repliedAt: null,
        repliedByName: null,
        source: 'YCLIENTS',
        staff: [],
        visit: null,
      }),
      review({
        id: 'review-3',
        reviewedAt: new Date('2026-11-20T09:15:00Z'),
        rating: 4,
        text: 'Хорошо',
        authorFirstName: 'Ольга',
        authorLastName: 'Смирнова',
        replyText: null,
        repliedAt: null,
        repliedByName: null,
        staff: [],
        visit: null,
      }),
    ]);
    reviews.exportPage.mockImplementation(async (_, __, after, take) =>
      pages(after, take),
    );
    const filter = {
      search: 'анна',
      staffId: 'staff-1',
      clientId: 'client-1',
      replied: true,
      status: ReviewStatus.PUBLISHED,
      rating: 5,
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-30T23:59:59.000Z',
      orderBy: ReviewSearchOrderBy.RATING,
      orderDirection: OrderDirection.ASC,
    };

    const file = await service.stream('location-1', filter);

    expect(locations.getLocale).toHaveBeenCalledWith('location-1');
    expect(file.filename).toMatch(/^reviews-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(await readExportTable(file)).toEqual([
      [
        'Дата отзыва',
        'Оценка',
        'Текст отзыва',
        'Имя автора',
        'Фамилия автора',
        'Сотрудники',
        'Визит',
        'Услуги визита',
        'Статус',
        'Причина скрытия',
        'Ответ',
        'Дата ответа',
        'Автор ответа',
        'Источник',
      ],
      [
        '12.11.2026 00:30',
        '5',
        'Всё отлично',
        'Анна',
        'Иванова',
        'Елена, Ольга',
        '11.11.2026 18:00',
        'Стрижка, Укладка',
        'Опубликован',
        '',
        'Спасибо!',
        '12.11.2026 10:00',
        'Мария Петрова',
        '',
      ],
      [
        '12.11.2026 00:30',
        '2',
        'Долго ждали',
        'Анна',
        '',
        '',
        '',
        '',
        'Скрыт',
        'спам',
        '',
        '',
        '',
        'YCLIENTS',
      ],
      [
        '20.11.2026 12:15',
        '4',
        'Хорошо',
        'Ольга',
        'Смирнова',
        '',
        '',
        '',
        'Опубликован',
        '',
        '',
        '',
        '',
        '',
      ],
    ]);
    expect(reviews.exportPage.mock.calls).toEqual([
      ['location-1', filter, null, 2],
      ['location-1', filter, expect.objectContaining({ id: 'review-2' }), 2],
    ]);
  });
});
