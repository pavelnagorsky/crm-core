import { AuditEntity, AuditEvent, AuditLog } from '@prisma/client';
import { GroupSessionAuditPayload } from '../../group-sessions/interfaces/group-session-audit-payload.interface.js';
import { AuditRenderer } from './audit.renderer.js';

describe('AuditRenderer group sessions', () => {
  const renderer = new AuditRenderer();
  renderer.onModuleInit();
  const session = {
    serviceTitle: 'Хатха-йога',
    startAt: '2026-12-17T16:00:00.000Z',
    endAt: '2026-12-17T17:00:00.000Z',
  };
  /** The entry as a reader sees it: tags dropped, spaces collapsed. */
  const text = (eventType: AuditEvent, payload: GroupSessionAuditPayload) =>
    renderer
      .render(
        {
          entityType: AuditEntity.GROUP_SESSION,
          eventType,
          payload,
        } as unknown as AuditLog,
        'ru',
        'Europe/Minsk',
      )
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  it('names the rule of a new series', () => {
    const created = { ...session, staffName: 'Анна Соколова', seats: 12 };
    expect(text(AuditEvent.GROUP_SESSION_CREATED, created)).toMatch(
      /^Хатха-йога, .*19:00-20:00 Сотрудник: Анна Соколова Мест: 12$/,
    );
    expect(
      text(AuditEvent.GROUP_SESSION_CREATED, {
        ...created,
        weekdays: [2, 4],
        endsOn: '2027-03-04',
      }),
    ).toMatch(/Повтор: Вт, Чт, до 4 марта$/);
    expect(
      text(AuditEvent.GROUP_SESSION_CREATED, {
        ...created,
        weekdays: [4],
        endsOn: null,
      }),
    ).toMatch(/Повтор: Чт$/);
  });

  it('shows what changed and why it was cancelled', () => {
    expect(
      text(AuditEvent.GROUP_SESSION_UPDATED, {
        ...session,
        following: true,
        changes: [
          { field: 'time', from: '19:00-20:00', to: '19:30-20:30' },
          { field: 'seats', from: '12', to: '10' },
          { field: 'weekdays', from: '2,4', to: '3' },
          { field: 'endsOn', from: '', to: '2027-03-04' },
        ],
      }),
    ).toMatch(
      /Это и следующие занятия Время: 19:00-20:00 → 19:30-20:30 Мест: 12 → 10 Дни недели: Вт, Чт → Ср .*: .* → 4 мар.* 2027$/,
    );
    expect(
      text(AuditEvent.GROUP_SESSION_CANCELLED, {
        ...session,
        reason: 'Новый год',
      }),
    ).toMatch(/20:00 Причина: Новый год$/);
  });
});
