import type { AuditLog } from '@prisma/client';
import { AuditEntity } from '../enums/audit-entity.enum.js';
import { AuditEvent } from '../enums/audit-event.enum.js';
import { AuditRenderer } from './audit.renderer.js';

function log(
  partial: Pick<AuditLog, 'entityType' | 'eventType' | 'payload'>,
): AuditLog {
  return partial as AuditLog;
}

describe('AuditRenderer payroll labels', () => {
  const renderer = new AuditRenderer();
  renderer.onModuleInit();

  it('translates a manual CORRECTION earning', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.STAFF,
        eventType: AuditEvent.STAFF_EARNING_ADDED,
        payload: {
          type: 'CORRECTION',
          amount: '-10.00',
          currency: 'RUB',
          reason: 'ошибка',
        },
      }),
    );

    expect(html).toBe('<p>Корректировка: -10,00 ₽. ошибка</p>');
  });

  it('translates every earning type', () => {
    const types = [
      ['SERVICE_COMMISSION', 'Комиссия с услуги'],
      ['PRODUCT_COMMISSION', 'Комиссия с товара'],
      ['HOURLY', 'Почасовая оплата'],
      ['FIXED_SALARY', 'Оклад'],
      ['BONUS', 'Бонус'],
      ['DEDUCTION', 'Удержание'],
      ['CORRECTION', 'Корректировка'],
      ['GROUP_SESSION_RATE', 'За занятие'],
      ['GROUP_ATTENDEE_RATE', 'За пришедших на занятие'],
    ] as const;

    for (const [type, label] of types) {
      const html = renderer.render(
        log({
          entityType: AuditEntity.STAFF,
          eventType: AuditEvent.STAFF_EARNING_ADDED,
          payload: { type, amount: '1.00', currency: 'RUB' },
        }),
      );
      expect(html).toBe(`<p>${label}: 1,00 ₽</p>`);
    }
  });

  it('translates a payroll correction when the stored payload has no type', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.PAYROLL,
        eventType: AuditEvent.PAYROLL_CORRECTED,
        payload: { amount: '15.00', currency: 'RUB', reason: 'доплата' },
      }),
    );

    expect(html).toBe('<p>Корректировка: 15,00 ₽. доплата</p>');
  });

  it('translates compensation fields and salary mode', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.STAFF,
        eventType: AuditEvent.STAFF_COMPENSATION_UPDATED,
        payload: {
          effectiveFrom: '2026-10-01',
          serviceCommissionPercent: '10',
          productCommissionPercent: '5',
          fixedSalaryAmount: '40000',
          hourlyRate: '20',
          groupSessionRate: '40',
          groupAttendeeRate: '5',
          salaryMode: 'ADDITIVE',
          currency: 'RUB',
        },
      }),
    );

    expect(html).toContain('Действует с 1 октября');
    expect(html).toContain('Процент с услуг 10');
    expect(html).toContain('Процент с товаров 5');
    expect(html).toContain('Оклад 40 000,00 ₽');
    expect(html).toContain('Почасовая ставка 20,00 ₽');
    expect(html).toContain('За групповое занятие 40,00 ₽');
    expect(html).toContain('За каждого пришедшего на занятие 5,00 ₽');
    expect(html).toContain('Режим оклада Оклад добавляется к начислениям');
    expect(html).not.toContain('ADDITIVE');
  });

  it('describes a shift range update', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.STAFF,
        eventType: AuditEvent.STAFF_SHIFTS_UPDATED,
        payload: { startDate: '2026-10-01', endDate: '2026-10-31' },
      }),
    );

    expect(html).toBe('<p>Смены с 1 по 31 октября</p>');
  });

  it('names the years of a shift range that crosses one', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.STAFF,
        eventType: AuditEvent.STAFF_SHIFTS_UPDATED,
        payload: { startDate: '2026-12-28', endDate: '2027-01-03' },
      }),
    );

    expect(html).toBe('<p>Смены с 28 декабря 2026 по 3 января 2027</p>');
  });

  it('names a new staff member with the role and a staff block as a break', () => {
    const html = renderer.render(
      log({
        entityType: AuditEntity.STAFF,
        eventType: AuditEvent.STAFF_CREATED,
        payload: { name: 'Анна Иванова', roleTitle: 'Колорист' },
      }),
    );

    expect(html).toBe('<p>Анна Иванова, Колорист</p>');
    expect(renderer.eventTitle(AuditEvent.CALENDAR_BLOCK_CREATED)).toBe(
      'Перерыв добавлен',
    );
  });

});
