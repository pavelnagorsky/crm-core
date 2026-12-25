/** Refusals of the insights tools that come before any domain call, each with the next step. */
export const INSIGHTS_TEXT = {
  invalidPeriod:
    'Неверный период: для period=custom нужны from и to, from не позже to, и хотя бы один день не в будущем.',
  clientsForbidden:
    'Нет прав на клиентов в Klendo: нужен доступ к клиентам или право создавать записи.',
  clientFiltersForbidden:
    'Отбор клиентов по услуге, сотруднику, визитам и сегменту доступен с правом на просмотр клиентов. Поиск по имени и телефону - без него.',
  segmentWithFilters:
    'Сегмент не сочетается с отбором по услуге, сотруднику, датам визита, будущей записи и абонементу. Сделайте два запроса.',
  queryWithFilters:
    'Имя или телефон не сочетается с отбором по услуге, сотруднику, датам визита, будущей записи и абонементу. Найдите клиента только по query, потом его визиты: get_client или list_bookings с client_id.',
  staffRequired: 'Укажите staff_id сотрудника. Список - в list_staff.',
} as const;
