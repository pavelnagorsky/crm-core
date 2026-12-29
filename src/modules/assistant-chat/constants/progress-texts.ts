export const THINKING_TEXT = 'Думаю...';

/** What the person sees while a tool works. */
export const PROGRESS_TEXTS: Readonly<Record<string, string>> = {
  get_day: 'Смотрю расписание...',
  list_bookings: 'Смотрю записи...',
  find_free_slots: 'Ищу свободное время...',
  list_services: 'Смотрю услуги...',
  list_staff: 'Смотрю команду...',
  find_clients: 'Ищу клиентов...',
  get_client: 'Смотрю карточку клиента...',
  get_payroll: 'Считаю зарплату...',
  get_report: 'Собираю отчёт...',
  list_reviews: 'Читаю отзывы...',
  list_stock: 'Смотрю склад...',
  create_booking: 'Готовлю запись...',
  move_booking: 'Готовлю перенос...',
  cancel_booking: 'Готовлю отмену...',
  confirm_booking: 'Готовлю подтверждение...',
  mark_no_show: 'Готовлю отметку...',
  add_client_note: 'Готовлю заметку...',
  block_time: 'Проверяю время...',
  unblock_time: 'Проверяю время...',
  reply_to_review: 'Готовлю ответ на отзыв...',
  // Of a platform admin.
  api_search: 'Ищу, где это в Klendo...',
  api_describe: 'Смотрю, что для этого нужно...',
  api_read: 'Смотрю данные...',
  api_call: 'Готовлю изменение...',
};
