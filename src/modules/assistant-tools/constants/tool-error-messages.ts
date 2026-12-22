import { ACTIONS_ERROR_MESSAGES } from '../tools/actions/actions-error-messages.js';
import { INSIGHTS_ERROR_MESSAGES } from '../tools/insights/insights-error-messages.js';
import { OPERATIONS_ERROR_MESSAGES } from '../tools/operations/operations-error-messages.js';

/**
 * Russian answers for domain errors (`AppException.errorCode`), each with the next step. `ErrorCode` messages are
 * English and meant for developers; a tool answer is read by the model and retold to a person.
 */
export const TOOL_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  ...OPERATIONS_ERROR_MESSAGES,
  ...INSIGHTS_ERROR_MESSAGES,
  ...ACTIONS_ERROR_MESSAGES,
  VALIDATION_ERROR:
    'Неверные параметры: Klendo их не принял. Проверьте значения по описанию инструмента и повторите.',
  LOCATION_FEATURE_DISABLED:
    'В этом филиале раздел выключен. Включить его можно в настройках филиала.',
};

export const TOOL_TEXT = {
  forbidden: 'Нет прав на это в Klendo.',
  notFound:
    'Не нашлось. Проверьте id: его дают другие инструменты в конце строки.',
  failed:
    'Не получилось выполнить запрос. Попробуйте ещё раз, а если повторится - напишите в поддержку Klendo.',
  unknownTool: 'Такого инструмента нет. Список - в tools/list.',
  locationNotConnected:
    'Этот филиал не подключён к ИИ-агенту. Доступные филиалы - в get_context.',
  locationRequired:
    'Укажите location_id: у подключения несколько филиалов. Список - в get_context.',
  invalidInput: 'Неверные параметры',
  perMinute: (limit: number) =>
    `Слишком много запросов: не больше ${limit} в минуту. Повторите через минуту.`,
  perHour: (limit: number) =>
    `Слишком много запросов: не больше ${limit} в час. Повторите позже.`,
  perDay: (limit: number) =>
    `На сегодня лимит этого инструмента исчерпан: ${limit} вызовов в сутки. Продолжить можно завтра.`,
  actionsPerDay: (limit: number) =>
    `На сегодня лимит изменений исчерпан: ${limit} в сутки. Продолжить можно завтра или в кабинете Klendo.`,
  cancelsOrMovesPerDay: (limit: number) =>
    `На сегодня лимит отмен и переносов исчерпан: ${limit} в сутки. Продолжить можно завтра или в кабинете Klendo.`,
} as const;
