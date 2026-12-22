/** Russian answers for domain error codes that the action tools meet, each with the next step. */
export const ACTIONS_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  BOOKING_SLOT_UNAVAILABLE:
    'Это время уже занято. Ничего не изменено. Свободное время - в find_free_slots.',
  BOOKING_NO_STAFF_AVAILABLE:
    'В это время нет свободного сотрудника для этих услуг. Ничего не изменено. Свободное время - в find_free_slots.',
  BOOKING_ALREADY_CANCELLED: 'Запись уже отменена.',
  BOOKING_CLIENT_NOT_FOUND:
    'Такого клиента нет в бренде. Возьмите client_id из find_clients или передайте имя и телефон нового клиента.',
  BOOKING_CLIENT_CONTACTS_REQUIRED:
    'Нужен клиент: client_id из find_clients или имя и телефон нового клиента.',
  BOOKING_OWN_STAFF_REQUIRED:
    'У вас доступ только к своим записям: выберите время, где услугу ведёте вы.',
  BOOKING_STAFF_ASSIGNMENT_INVALID:
    'У этой записи несколько сотрудников на одном этапе: сменить их можно в кабинете Klendo.',
  BOOKING_CONCURRENT_UPDATE:
    'Запись изменилась после того, как вы её видели. Ничего не изменено. Возьмите свежую строку из list_bookings.',
  BOOKING_GROUP_PARTICIPANT_LOCKED:
    'Запись на групповое занятие не переносится: время и сотрудник берутся из занятия. Отмените её и запишите клиента на другое занятие.',
  GROUP_SESSION_FULL:
    'На занятии нет свободных мест. Ничего не изменено. Другие занятия - в find_free_slots.',
  GROUP_SESSION_CLOSED:
    'Запись на это занятие закрыта. Другие занятия - в find_free_slots.',
  REVIEW_NOT_FOUND: 'Такого отзыва нет. Возьмите review_id из list_reviews.',
  REVIEW_ALREADY_REPLIED:
    'У отзыва уже есть другой ответ. Он не заменён: изменить ответ можно в кабинете Klendo. Текущий ответ - в list_reviews.',
};
