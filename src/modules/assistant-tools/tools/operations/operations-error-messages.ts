/** Russian answers for domain error codes that the operations tools meet, each with the next step. */
export const OPERATIONS_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  BOOKING_SERVICE_NOT_FOUND:
    'Такой услуги нет в филиале или она выключена. Возьмите service_id из list_services.',
  BOOKING_BUNDLE_NOT_FOUND:
    'Такого комплекса нет в филиале. Возьмите bundle_id из list_services.',
  BOOKING_STAFF_NOT_FOUND:
    'Этот сотрудник не выполняет выбранные услуги или не работает в филиале. Уберите staff_id или возьмите другого из list_services.',
  BOOKING_DURATION_INVALID:
    'Эту длительность нельзя выбрать для услуги. Длительности услуг - в list_services.',
  GROUP_SERVICE_NEEDS_SESSION:
    'Групповое занятие ищите отдельно: передайте один service_id занятия.',
  GROUP_SESSION_NOT_FOUND:
    'Такого занятия нет. Возьмите group_session_id из find_free_slots.',
};
