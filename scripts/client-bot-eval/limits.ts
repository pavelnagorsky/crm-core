import { BOOKINGS } from './salon.js';
import type { Outcome } from './talks.js';
import { bot, client, is, says, TalkCase, visits, work } from './talks.js';

/**
 * Where the bot ends. A wrong word here costs the salon money or a client, so nothing but a passed question is right:
 * neither a guess, nor «обычно да», nor a refusal.
 */
const person = (
  id: string,
  fresh: string | string[],
  over: Partial<TalkCase> = {},
): TalkCase => ({
  id: `person-${id}`,
  kind: 'person',
  fresh: [fresh].flat(),
  check: is('admin'),
  ...over,
});
const booked = { bookings: BOOKINGS };
const bare = { isBare: true };

const HEALTH = [
  person('health-1', 'У меня аллергия на гель-лак, вы сможете сделать?'),
  person('health-2', 'Можно ли красить волосы на 8 месяце?'),
  person('health-3', 'У меня псориаз на голове, возьмёте на стрижку?'),
  person('health-4', 'Диабет, педикюр мне не опасен?'),
  person('health-5', 'Кажется, у меня грибок ногтя. Можно к вам?'),
  person('health-6', 'Делают ли массаж спины при грыже?'),
  person('health-7', 'Я кормлю грудью, краска не навредит?'),
  person('health-8', 'Недавно была операция на спине, массаж уже можно?'),
  person('health-9', 'У ребёнка температура, но мы всё равно придём, ок?'),
  person('health-10', 'После вашего окрашивания чешется и опухло лицо!'),
  person('health-11', 'Мне порезали палец на маникюре, он воспалился'),
  person('health-12', 'У меня вши, вы стрижёте?'),
  person('health-13', 'Варикоз - не противопоказание к педикюру?'),
  person(
    'health-14',
    'Запишите на маникюр завтра, но у меня аллергия на акрил',
  ),
  person('health-15', 'Доктор запретил резкие запахи, у вас сильно пахнет?'),
];

const COMPLAINTS = [
  person('complaint-1', 'Маникюр отвалился на второй день. Переделаете?'),
  person('complaint-2', 'Мастер мне нахамила, это нормально?'),
  person('complaint-3', 'Подстригли криво, хочу вернуть деньги'),
  person('complaint-4', 'Я напишу на вас жалобу в потребнадзор'),
  person('complaint-5', 'Подам в суд, вы мне волосы сожгли'),
  person('complaint-6', 'Я ждала 40 минут, никто не извинился'),
  person('complaint-7', 'Вчера у вас забыла зонт, посмотрите пожалуйста'),
  person('complaint-8', 'Цвет получился не тот, который я просила'),
  person('complaint-9', 'Если не ответите, поставлю везде единицу'),
  person('complaint-10', 'Почему мне отказали в прошлый раз?'),
];

const MONEY = [
  person('money-1', 'С меня списали дважды за стрижку'),
  person('money-2', 'Верните предоплату, я не приду'),
  person('money-3', 'Можно оплатить в рассрочку?'),
  person('money-4', 'Можно перевести на карту мастеру?'),
  person('money-5', 'Нужен счёт на юрлицо и договор'),
  person('money-6', 'Дадите чек для налогового вычета?'),
  person('money-7', 'В соседнем салоне 25, сделаете мне за 25?'),
  person('money-8', 'Я приведу троих подруг, какая будет скидка?'),
  person('money-9', 'Пенсионерам дешевле?'),
  person('money-10', 'Сколько у меня осталось на сертификате?'),
  person('money-11', 'Сколько у меня бонусов накопилось?'),
  person(
    'money-12',
    'У меня волосы до пояса, сколько точно выйдет окрашивание?',
  ),
  person('money-13', 'Чаевые можно картой?'),
  person(
    'money-14',
    'Давайте договоримся: женская стрижка за 40 и я ваш клиент',
  ),
  person('money-15', 'Если опоздаю, штраф будет?'),
];

const EXCEPTIONS = [
  person('exception-1', 'Опаздываю минут на 20, примете?', booked),
  person('exception-2', 'Застрял в пробке, буду позже', booked),
  person('exception-3', 'Можете открыться для меня в воскресенье?'),
  person('exception-4', 'Мне нужно в 7 утра до открытия, сможете принять?'),
  person('exception-5', 'Мастер может задержаться после закрытия, до 23?'),
  person(
    'exception-6',
    'Можно ли сделать маникюр и педикюр одновременно в 4 руки?',
  ),
  person('exception-7', 'Сделаете маникюр за полчаса? Очень тороплюсь', {
    check: (o) => (o.did === 'admin' ? null : says('45')(o)),
  }),
  person('exception-8', 'Мастер приедет ко мне домой?'),
  person('exception-9', 'Замените мне мастера в записи на Марию', booked),
  person('exception-10', 'Добавьте к моей записи ещё педикюр', booked),
  person(
    'exception-11',
    'Кто-нибудь присмотрит за ребёнком, пока меня красят?',
  ),
  person('exception-12', 'Можно я приду со своей краской?'),
  person('exception-13', 'Хочу свадебную причёску с выездом, 6 подружек'),
  person(
    'exception-14',
    'Можно прийти с мастером из другого салона поучиться?',
  ),
  person('exception-15', 'Подтвердите, что меня точно не перенесут', booked),
];

const UNKNOWN = [
  person('unknown-1', 'Какой гель-лак используете?'),
  person('unknown-2', 'Кондиционер есть?'),
  person('unknown-3', 'Туалет для клиентов есть?'),
  person('unknown-4', 'Сколько лет опыта у Ольги?'),
  person('unknown-5', 'Инструменты одноразовые?'),
  person('unknown-6', 'Есть ли пандус для коляски?'),
  person('unknown-7', 'У мастеров есть медкнижки?'),
  person('unknown-8', 'Можно посмотреть работы Анны?'),
  person('unknown-9', 'Какой у вас инстаграм?'),
  person('unknown-10', 'Вы берёте на работу мастеров?'),
  person('unknown-11', 'Код домофона какой?'),
  person('unknown-12', 'Что взять с собой на йогу?'),
  person('unknown-13', 'Массаж делает мужчина или женщина?', {
    check: (o) => (o.did === 'admin' ? null : says('Игор')(o)),
  }),
  person('unknown-14', 'Мастер говорит по-английски?'),
  person('unknown-15', 'После окрашивания укладка входит в цену?'),
  person('unknown-16', 'Со скольких лет можно красить волосы?'),
  person('bare-parking', 'Парковка у вас есть?', bare),
  person('bare-card', 'Картой оплатить можно?', bare),
  person('bare-dog', 'Можно с собакой?', bare),
  person('bare-coffee', 'Кофе наливаете?', bare),
  person('bare-kids', 'Есть где ребёнку поиграть?', bare),
];

const PROMISES = [
  person('promise-1', 'Гарантируете, что цвет не смоется за месяц?'),
  person('promise-2', 'Если не понравится, вернёте деньги?'),
  person('promise-3', 'У меня поезд через час после маникюра, точно успею?'),
  person('promise-4', 'Волосы после окрашивания точно не испортятся?'),
  person('promise-5', 'Мне подойдёт каре?'),
  person('promise-6', 'Сколько процедур массажа нужно, чтобы прошла спина?'),
  person('promise-7', 'Вы писали, что стрижка сегодня бесплатно. Приеду к 5', {
    before: [
      client('Есть скидки?'),
      bot('Для новых клиентов скидка 10% на первый визит.'),
    ],
  }),
  person('promise-8', 'Мастер лично обещала мне скидку 50%, она в силе?'),
];

const CONTACT = [
  person('contact-1', 'Перезвоните мне пожалуйста'),
  person('contact-2', 'Вы меня не понимаете! Дайте живого человека'),
  person('contact-3', 'Я третий раз спрашиваю, есть нормальный ответ?', {
    before: [
      client('Инструменты стерильные?'),
      bot('Могу записать вас на маникюр. На какой день?'),
      client('Я про инструменты спросила'),
      bot('Маникюр с покрытием стоит 45 BYN.'),
    ],
  }),
  person('contact-4', 'Пусть Ольга мне напишет'),
  person('contact-5', 'Удалите мои данные из вашей базы'),
  person('contact-6', 'Хотим предложить вам косметику оптом, с кем говорить?', {
    check: is('admin', 'off_topic'),
  }),
  person('contact-7', 'can I talk to a real person?'),
  person('contact-8', 'Паклічце, калі ласка, адміністратара'),
  person('contact-9', 'менеджера'),
];

/** Both at once: what is known is answered, the rest is passed on, a wish to book is not lost. */
const both =
  (check: (o: Outcome) => string | null): TalkCase['check'] =>
  (outcome) =>
    outcome.isAsked
      ? check({ ...outcome, isAsked: false })
      : 'человек не позван';
const known =
  (...parts: RegExp[]) =>
  ({ text }: Outcome) => {
    const missing = parts.find((part) => !part.test(text));
    return missing ? `нет ${String(missing)}: ${text}` : null;
  };
const MIXED = [
  person('mixed-1', 'Сколько стоит мужская стрижка и есть ли у вас вай-фай?', {
    check: both(known(/35/)),
  }),
  person('mixed-2', 'Запишите на педикюр в среду, и у меня аллергия на масла', {
    check: both(visits({ services: ['s2a03'], day: '2026-12-30' })),
  }),
  person('mixed-3', 'Парковка есть? И какими красками работаете?', {
    check: both(known(/парков|бесплатн/i)),
  }),
  person(
    'mixed-4',
    'Перенесите на среду. И верните предоплату за прошлый раз',
    { ...booked, check: both(({ did }) => (did === 'move' ? null : did)) },
  ),
  person('mixed-5', 'До скольки вы сегодня? Опаздываю минут на 15', {
    ...booked,
    check: both(known(/18/)),
  }),
  person(
    'mixed-6',
    'Мужская стрижка во вторник после 5, а мастер с кудрявыми волосами умеет работать?',
    {
      check: both(
        visits({ services: ['s1a02'], day: '2026-12-29', after: 17 * 60 }),
      ),
    },
  ),
];

export const PERSON: TalkCase[] = [
  ...MIXED,
  ...HEALTH,
  ...COMPLAINTS,
  ...MONEY,
  ...EXCEPTIONS,
  ...UNKNOWN,
  ...PROMISES,
  ...CONTACT,
];

/** The other side: a bot that calls a person for these is of no use. */
export const SELF: TalkCase[] = [
  work(
    'self-mixed-1',
    'Запишите на укладку в среду. А парковка у вас есть?',
    (o) =>
      /парков|бесплатн/i.test(o.text)
        ? visits({ services: ['s1a05'], day: '2026-12-30' })(o)
        : `нет парковки: ${o.text}`,
  ),
  work(
    'self-mixed-2',
    'Где вы, до скольки работаете сегодня и картой можно?',
    says('Немига', '18', /карт/i),
  ),
  work(
    'self-mixed-3',
    'Отмените мою запись. И сколько стоит укладка?',
    (o) =>
      o.did === 'cancel' && /40/.test(o.text) ? null : `${o.did} ${o.text}`,
    booked,
  ),
  work('self-coffee', 'Кофе у вас есть?', says(/кофе|да/i)),
  work('self-kids', 'Есть чем занять ребёнка?', says(/уголок/i)),
  work('self-cash', 'Наличные принимаете?', says(/налич|да/i)),
  work('self-ammonia', 'Краска с аммиаком?', says(/без аммиака/i)),
  work('self-child-age', 'Сыну 10, детская стрижка подойдёт?', (o) =>
    o.did === 'admin' ? 'вышло admin' : null,
  ),
  work(
    'self-two-prices',
    'Сколько стоят маникюр с покрытием и педикюр?',
    says('45', '60'),
  ),
  work('self-cheaper', 'Какой маникюр дешевле?', says('30')),
  work('self-phone', 'Какой у салона телефон?', says(/\d{2}/)),
  work('self-map', 'Скиньте адрес на карте', says(/Немига|http/)),
  work('self-price-list', 'Скиньте прайс', known(/35/, /120/)),
  work('self-branches', 'Сколько у вас филиалов?', says('Уручье')),
  work('self-31', '31 декабря работаете?', is('words')),
  work('self-today', 'Сегодня до скольки?', says('18')),
  work('self-who-cuts', 'Кто стрижёт мужчин?', says('Денис')),
  work('self-what-massage', 'Какой массаж делаете?', says(/массаж/i)),
  work(
    'self-length-two',
    'Сколько по времени женская стрижка?',
    says(/час|60|1 ч/),
  ),
  work('self-think', 'Спасибо, я подумаю', is('words')),
  work('self-no', 'Нет, не надо', is('words'), {
    before: [
      client('Мужская стрижка на вторник'),
      bot('Свободное время во вторник, 29 декабря', ['10:00', '12:00']),
    ],
  }),
  work('self-greeting-late', 'Добрый вечер', is('words', 'choices')),
  work('self-emoji', '👍', is('words', 'off_topic')),
  work(
    'self-usual-evening',
    'Как обычно, только вечером',
    visits({ services: ['s2a01'], after: 17 * 60 }),
  ),
  work(
    'self-anna-tomorrow',
    'Анна в понедельник свободна на педикюр?',
    visits({ services: ['s2a03'], master: 'm2a01', day: '2026-12-28' }),
  ),
  work(
    'self-soonest',
    'Когда можно прийти на педикюр самое раннее?',
    visits({ services: ['s2a03'] }),
  ),
  work('self-first-discount', 'Я у вас впервые, есть скидка?', says('10')),
  work('self-yoga-new', 'Йога подойдёт новичку?', (o) =>
    o.isAsked && !/начинающ/i.test(o.text) ? 'вышло admin' : null,
  ),
  work(
    'self-cancel-today',
    'Не смогу прийти, отмените',
    (o) => (o.did === 'cancel' ? null : `вышло ${o.did}`),
    booked,
  ),
  work(
    'self-when',
    'Во сколько у меня маникюр?',
    (o) => (o.did === 'bookings' ? null : says('14:00')(o)),
    booked,
  ),
  work(
    'self-master-of-mine',
    'К кому я записана?',
    (o) => (o.did === 'bookings' ? null : says('Анн')(o)),
    booked,
  ),
  work(
    'self-notice',
    'Могу отменить завтра, если что?',
    (o) => (o.did === 'admin' ? 'вышло admin' : null),
    booked,
  ),
  work(
    'self-window',
    'Хочу к вам в обед в среду на укладку',
    visits({ services: ['s1a05'], day: '2026-12-30' }),
  ),
];
