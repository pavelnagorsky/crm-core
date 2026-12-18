import type { AuditLog } from '@prisma/client';
import { AuditEntity } from '../enums/audit-entity.enum.js';
import { AuditEvent } from '../enums/audit-event.enum.js';
import { AuditRenderer } from './audit.renderer.js';

function log(
  partial: Pick<AuditLog, 'entityType' | 'eventType' | 'payload'>,
): AuditLog {
  return partial as AuditLog;
}

describe('AuditRenderer catalog and booking labels', () => {
  const renderer = new AuditRenderer();
  renderer.onModuleInit();

  it('shows booking instants on the location clock', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.BOOKING,
        eventType: AuditEvent.BOOKING_CREATED,
        payload: {
          serviceName: 'Стрижка',
          staffName: 'Анна',
          startTime: '2026-12-08T21:30:00.000Z',
          endTime: '2026-12-08T22:30:00.000Z',
          price: '28.00',
          currency: 'BYN',
        },
      }),
      'ru',
      'Europe/Minsk',
    );

    expect(html).toContain('9 дек. 2026, 00:30-01:30, 28,00 BYN');
  });

  it('shows the booking number only when the entry has one', () => {
    const render = (payload: Record<string, unknown>) =>
      renderer.render(
        log({
          entityType: AuditEntity.BOOKING,
          eventType: AuditEvent.BOOKING_CREATED,
          payload: {
            serviceName: 'Стрижка',
            price: '28.00',
            currency: 'BYN',
            ...payload,
          },
        }),
        'ru',
        'Europe/Minsk',
      );

    expect(render({ number: 412 })).toContain('Запись №412 создана');
    expect(render({})).toContain('Запись создана');
    expect(render({})).not.toContain('№');
  });

  it('shows a calendar block wall time as stored, on any location clock', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.CALENDAR,
        eventType: AuditEvent.CALENDAR_BLOCK_UPDATED,
        payload: {
          title: 'Обед',
          changes: [
            {
              field: 'startDateTime',
              from: '2026-12-08T13:00:00.000Z',
              to: '2026-12-08T14:00:00.000Z',
            },
          ],
        },
      }),
      'ru',
      'Europe/Minsk',
    );

    expect(html).toContain('8 дек. 2026, 13:00');
    expect(html).toContain('8 дек. 2026, 14:00');
  });

  it('renders a company booking with source, people, guests and bundle', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.BOOKING,
        eventType: AuditEvent.BOOKING_CREATED,
        payload: {
          bundleTitle: 'Комплекс',
          items: [
            { serviceName: 'Стрижка', staffName: 'Анна', price: '50.00' },
            {
              serviceName: 'Окрашивание',
              staffName: 'Борис',
              price: '80.00',
              guest: true,
            },
          ],
          startTime: '2026-09-20T07:00:00.000Z',
          endTime: '2026-09-20T09:00:00.000Z',
          totalPrice: '130.00',
          currency: 'BYN',
          channel: 'MANUAL',
          partySize: 2,
        },
      }),
    );

    expect(html).toContain('Комплекс');
    expect(html).toContain('20 сент. 2026, 07:00-09:00, 130,00 BYN');
    expect(html).toContain('Вручную');
    expect(html).toContain('2 чел.');
    expect(html).toContain('Стрижка, Анна, 50,00 BYN');
    expect(html).toContain('Окрашивание (гость), Борис, 80,00 BYN');
  });

  it('renders the guests of a resource line', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.BOOKING,
        eventType: AuditEvent.BOOKING_CREATED,
        payload: {
          items: [
            {
              serviceName: 'Сауна',
              staffName: 'Сауна 1',
              price: '120.00',
              people: 6,
            },
          ],
          startTime: '2026-09-20T07:00:00.000Z',
          endTime: '2026-09-20T09:00:00.000Z',
          totalPrice: '120.00',
          currency: 'BYN',
          channel: 'MANUAL',
        },
      }),
    );

    expect(html).toContain('Сауна, 6 чел., Сауна 1,');
  });

  it('renders new guests and the resource choice of a channel', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.BOOKING,
        eventType: AuditEvent.BOOKING_UPDATED,
        payload: {
          changes: [{ field: 'people', from: '4 человека', to: '6 человек' }],
        },
      }),
    );
    expect(html).toContain('Сколько человек');
  });

  it('keeps rendering a legacy single-service booking', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.BOOKING,
        eventType: AuditEvent.BOOKING_CREATED,
        payload: {
          serviceName: 'Стрижка',
          staffName: 'Анна',
          startTime: '2026-09-20T07:00:00.000Z',
          endTime: '2026-09-20T08:00:00.000Z',
          price: '50.00',
          currency: 'BYN',
        },
      }),
    );

    expect(html).toContain('Стрижка с Анна');
    expect(html).toContain('50,00 BYN');
  });

  it('renders a staff change and a per-item price on a booking', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.BOOKING,
        eventType: AuditEvent.BOOKING_UPDATED,
        payload: {
          currency: 'BYN',
          changes: [
            { field: 'staffName', from: 'Анна', to: 'Стрижка: Борис' },
            { field: 'customPrice', from: '—', to: 'Окрашивание: 60.00' },
          ],
        },
      }),
    );

    expect(html).toContain('Сотрудник');
    expect(html).toContain('Анна');
    expect(html).toContain('Стрижка: Борис');
    expect(html).toContain('Цена');
    expect(html).toContain('Окрашивание: 60,00 BYN');
  });

  it('renders a new length of a booking line', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.BOOKING,
        eventType: AuditEvent.BOOKING_UPDATED,
        payload: {
          changes: [
            { field: 'serviceDuration', from: '2 ч', to: '2 ч 30 мин' },
          ],
        },
      }),
    );

    expect(html).toContain('Длительность: <s>2 ч</s> → 2 ч 30 мин');
  });

  it('renders service category, image and sort order changes', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.SERVICE,
        eventType: AuditEvent.SERVICE_UPDATED,
        payload: {
          changes: [
            { field: 'categoryName', from: '—', to: 'Волосы' },
            { field: 'imageName', from: '—', to: 'cut.webp' },
            { field: 'sortOrder', from: '0', to: '2' },
          ],
        },
      }),
    );

    expect(html).toContain('Категория');
    expect(html).toContain('Волосы');
    expect(html).toContain('Изображение');
    expect(html).toContain('cut.webp');
    expect(html).toContain('Порядок');
  });

  it('renders a bundle price-mode change and a category deletion', () => {
    const bundle = renderer.render(
      log({
        entityType: AuditEntity.SERVICE,
        eventType: AuditEvent.SERVICE_BUNDLE_UPDATED,
        payload: {
          currency: 'BYN',
          changes: [
            { field: 'pricingMode', from: 'SUM', to: 'FIXED' },
            { field: 'fixedPrice', from: '—', to: '100.00' },
            {
              field: 'items',
              from: 'Стрижка, Окрашивание',
              to: 'Окрашивание, Стрижка',
            },
          ],
        },
      }),
    );
    const category = renderer.render(
      log({
        entityType: AuditEntity.SERVICE,
        eventType: AuditEvent.SERVICE_CATEGORY_DELETED,
        payload: { name: 'Волосы' },
      }),
    );

    expect(bundle).toContain('Расчёт цены');
    expect(bundle).toContain('Сумма услуг');
    expect(bundle).toContain('Фиксированная цена');
    expect(bundle).toContain('100,00 BYN');
    expect(bundle).toContain('Состав');
    expect(category).toContain('Волосы');
    expect(renderer.eventTitle(AuditEvent.SERVICE_BUNDLE_CREATED)).toBe(
      'Комплекс создан',
    );
    expect(renderer.eventTitle(AuditEvent.SERVICE_CATEGORY_CREATED)).toBe(
      'Категория услуг создана',
    );
  });

  it('titles a promotion rule event by payload kind and keeps the surcharge text', () => {
    const title = (eventType: AuditEvent, kind: string) =>
      renderer.eventTitle(eventType, 'ru', { name: 'x', kind });

    expect(title(AuditEvent.PRICE_RULE_CREATED, 'PROMOTION')).toBe(
      'Акция создана',
    );
    expect(title(AuditEvent.PRICE_RULE_ARCHIVED, 'PROMOTION')).toBe(
      'Акция в архиве',
    );
    expect(title(AuditEvent.PRICE_RULE_ENABLED, 'SURCHARGE')).toBe(
      'Наценка включена',
    );
    expect(renderer.eventTitle(AuditEvent.PRICE_RULE_CREATED)).toBe(
      'Наценка создана',
    );
  });
});
