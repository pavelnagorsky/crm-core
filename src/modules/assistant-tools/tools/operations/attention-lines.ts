import { russianPlural } from '../../../../shared/i18n/russian-plural.js';
import { AttentionItemDto } from '../../../overview/dto/attention-item.dto.js';
import { AttentionKind } from '../../../overview/enums/attention-kind.enum.js';
import { clientText } from '../../format/client-text.js';
import { dateTimeText, dayText } from '../../../../shared/time/date-text.js';

function count(value: number, one: string, few: string, many: string): string {
  return `${value} ${russianPlural(value, one, few, many)}`;
}

/** «Требует внимания» in the words of the cabinet block (crm-frontend widgets/day-overview attention-rows). */
export function attentionLine(
  item: AttentionItemDto,
  timezone: string,
  now: Date,
): string {
  switch (item.kind) {
    case AttentionKind.REQUESTS_PENDING:
      return `${count(item.count, 'заявка ждёт', 'заявки ждут', 'заявок ждут')} ответа.${item.overdueCount ? ` Время визита уже прошло: ${item.overdueCount}.` : ''}`;
    case AttentionKind.SMS_SERVICE_FAILED:
      return 'SMS-сервис не работает: клиенты не получают сообщения.';
    case AttentionKind.SMS_BALANCE_LOW:
      return 'На SMS-счёте мало денег. Пополните счёт, чтобы сообщения уходили.';
    case AttentionKind.GROUP_SESSION_STAFF: {
      const first = [
        item.staffName,
        item.title && `«${item.title}»`,
        item.startAt && dateTimeText(new Date(item.startAt), timezone, now),
      ]
        .filter(Boolean)
        .join(', ');
      return `Проверьте, кто ведёт занятия: ${count(item.count, 'занятие', 'занятия', 'занятий')}.${first ? ` Ближайшее: ${first}.` : ''}`;
    }
    case AttentionKind.REVIEWS_UNANSWERED:
      return `${count(item.count, 'отзыв', 'отзыва', 'отзывов')} без ответа.${item.excerpt ? ` Последний: ${clientText(item.excerpt)}.` : ''}`;
    case AttentionKind.LOW_STOCK:
      return `Заканчивается: ${count(item.count, 'товар', 'товара', 'товаров')}.${item.title ? ` Например, ${item.title}.` : ''}`;
    case AttentionKind.SCHEDULE_ENDING:
      return `График заканчивается в ближайшие 7 дней у ${count(item.count, 'сотрудника', 'сотрудников', 'сотрудников')}.`;
    case AttentionKind.LOYALTY_EXPIRING: {
      const parts = [
        item.certificates && `сертификатов: ${item.certificates}`,
        item.abonements && `абонементов: ${item.abonements}`,
      ].filter(Boolean);
      return `Скоро истекают: ${parts.join(', ')}.`;
    }
    case AttentionKind.SUBSCRIPTION_ENDING:
      return `Подписка Klendo скоро закончится${item.endsAt ? `: до ${dayText(new Date(item.endsAt), timezone, now)}` : ''}.`;
  }
}
