import { ToolErrorMessage } from '../../interfaces/tool-error-message.type.js';

/** Russian answers for domain error codes that the action tools meet: `text` is also shown under the pressed button. */
export const ACTIONS_ERROR_MESSAGES = {
  BOOKING_SLOT_UNAVAILABLE: {
    text: 'Это время уже занято.',
    advice: 'Свободное время - в find_free_slots.',
  },
  BOOKING_NO_STAFF_AVAILABLE: {
    text: 'В это время нет свободного сотрудника для этих услуг.',
    advice: 'Свободное время - в find_free_slots.',
  },
  BOOKING_ALREADY_CANCELLED: { text: 'Запись уже отменена.' },
  BOOKING_CLIENT_NOT_FOUND: {
    text: 'Такого клиента нет в базе.',
    advice:
      'Возьмите client_id из find_clients или передайте имя и телефон нового клиента.',
  },
  BOOKING_CLIENT_CONTACTS_REQUIRED: {
    text: 'Нужны имя и телефон клиента.',
    advice: 'Клиент из базы - client_id из find_clients.',
  },
  BOOKING_OWN_STAFF_REQUIRED: {
    text: 'У вас доступ только к своим записям: выберите время, где услугу ведёте вы.',
  },
  BOOKING_STAFF_ASSIGNMENT_INVALID: {
    text: 'У этой записи несколько сотрудников на одном этапе: сменить их можно в кабинете Klendo.',
  },
  BOOKING_STAFF_ASSIGNMENT_OVERLAP: {
    text: 'Этот сотрудник уже занят в другой услуге этого визита. Выберите другого.',
  },
  BOOKING_CONCURRENT_UPDATE: {
    text: 'Запись уже изменили. Посмотрите её ещё раз.',
    advice: 'Возьмите свежую строку из list_bookings.',
  },
  BOOKING_GROUP_PARTICIPANT_LOCKED: {
    text: 'Запись на групповое занятие не переносится: время и сотрудник берутся из занятия. Отмените её и запишите клиента на другое занятие.',
  },
  BOOKING_GROUP_CLIENT_EXISTS: { text: 'Клиент уже записан на это занятие.' },
  GROUP_SESSION_FULL: {
    text: 'На занятии нет свободных мест.',
    advice: 'Другие занятия - в find_free_slots.',
  },
  GROUP_SESSION_CLOSED: {
    text: 'Запись на это занятие закрыта.',
    advice: 'Другие занятия - в find_free_slots.',
  },
  REVIEW_NOT_FOUND: {
    text: 'Такого отзыва нет.',
    advice: 'Возьмите review_id из list_reviews.',
  },
  REVIEW_ALREADY_REPLIED: {
    text: 'У отзыва уже есть другой ответ. Он не заменён: изменить ответ можно в кабинете Klendo.',
    advice: 'Текущий ответ - в list_reviews.',
  },
} as const satisfies Record<string, ToolErrorMessage>;
