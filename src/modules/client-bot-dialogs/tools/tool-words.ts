/** Tool answers for the model: what is wrong and what to do. */
export const ANSWER_IN_WORDS =
  'Клиент не просил время, он задал вопрос. Ответь на него словами по данным и спроси, записать ли его.';
export const FOR_SEVERAL =
  'Клиент хочет прийти не один, а здесь записывают одного человека. Дай ссылку booking_page: там выбирают время на нескольких. Нет ссылки - call_admin.';
export const NO_SERVICE =
  'Такого ref услуги нет. Возьмите ref из services или найдите через find_services.';
export const NO_MASTER = 'Такого ref мастера нет. Возьмите ref из masters.';
export const NO_BOOKING =
  'Такого ref записи нет. Возьмите ref из bookings или вызовите my_bookings.';
