# Уведомления сотрудникам: контракт

Статус: контракт 2026-12-02, реализован 2026-12-03 (миграция `20261203120000_staff_notifications`). Переход на события
домена 2026-12-04 (миграция `20261204160000_staff_notifications_events`, [план](./staff-notifications-events-plan.md)):
ломающий контракт ленты и настроек, фронт меняется вместе. Этап B 2026-12-04 (миграции
`20261204210000_staff_notifications_stage_b`, `20261204210100_staff_notifications_stage_b_topics`,
`20261204220000_unanswered_requests`): подписка, заявки без ответа, конец графика, баланс SMS, перемещения, принятые приглашения, истекающие сертификаты; уведомления бренда;
права `StaffNotificationAccess` вместо `BookingReadAccess`. Решения: [план](./staff-notifications-plan.md). Макет:
Figma, страница CRM, секция «Уведомления сотрудникам» (`1488:1496`). Ответы - в `BaseResponseDto`, даты - UTC ISO.

## Модули

- `src/modules/staff-notifications` - подписчик событий домена, реестр уведомлений, настройки, лента, склейка действий
  коллег, доставка (очередь pg-boss), письма, карточки Telegram, очистка старых строк. Модуль ничего не экспортирует: другие модули
  только публикуют события (`DomainEventPublisher`), фасада больше нет.
- Каталог событий (контракт): `bookings/events/booking.events.ts`, `reviews/events/review.events.ts`,
  `inventory/events/inventory.events.ts`, `sms-connection/events/sms-connection.events.ts`,
  `client-notifications/events/client-notifications.events.ts`, `billing/events/billing.events.ts`,
  `staff/events/staff.events.ts`, `access/events/access.events.ts`,
  `loyalty-certificates/events/loyalty-certificates.events.ts`, `ai-allowance/events/ai-allowance.events.ts`.

## Подписчик и реестр

`StaffNotificationsSubscriber` (`subscribers/`) - `@DomainEventSubscriber('staff-notifications.events')`, один метод
`@OnDomainEvent(...)` на все типы, которые есть в определениях. Общий обработчик: событие → определения, у которых
`on` и `when` подходят → получатели по аудитории, правам и настройкам → строки ленты и задачи доставки. `switch` по
событиям нет. Ошибка пробрасывается, pg-boss повторяет событие (до 5 раз с нарастающей паузой).

Определение - `definitions/*.definition.ts`, `defineStaffNotification(...)`, список - `staff-notification.definitions.ts`.
Новое уведомление - новый файл определения и строка в списке.

```ts
// сразу: одна строка на получателя
defineStaffNotification({
  name: 'low-stock',
  on: [StockFell],
  when: (event) => event.data.products.length > 0,   // необязательно
  scope: 'location',                                 // по умолчанию; 'brand' - см. «Уведомления бренда»
  kind: StaffNotificationKind.LOW_STOCK,
  topic: StaffNotificationTopic.LOW_STOCK,
  byClient: false,
  notifyActor: true,                                 // по умолчанию false: автор события строку не получает
  source: (event, reader) => ...,                    // что нужно тексту; null - событие ничего не сообщает
  audience: { byAccess: (access) => access.inventory }, // части складываются, см. ниже
  data: (source, event, viewer) => ({ kind: 'LOW_STOCK', products }), // null - этому человеку ничего
  link: (source, event, viewer) => ({ type: 'INVENTORY_LOW_STOCK', locationId }),
  email: staffLowStockEmail,                          // или null - только колокольчик
});

// склейка действий коллег за 2 минуты
defineStaffNotification({
  name: 'colleague-booking-change',
  on: [BookingCreated, BookingRescheduled, ...],
  when: (event) => event.actor.role !== AuditActorRole.CLIENT,
  coalesce: true,
  bookingId: (event) => event.data.bookingId,
  before: (event, booking) => ...,                   // запись до действия; null - действие её создало
  outcomes: [{ kind, topic, email }, ...],           // во что может сложиться склейка
});
```

- Части `audience` складываются:
  - `own(source, event)` - «Мои записи» (мастера), нужен `booking` или `booking.own` read;
  - `toAll` - подписка «Все записи филиала», нужен `booking` read и `scope = ALL`;
  - `byAccess(access)` - все, у кого есть право, без подписки;
  - `ownersWhenNobody: true` рядом с `byAccess` - если тему выключили все, у кого есть право, или таких людей нет,
    уведомление получают владельцы бренда, даже с выключенной темой: в колокольчике и Telegram, без письма;
  - `named: { userIds(source, event), offer(access) }` - люди, которых называет событие (кто пригласил); нужен любой
    доступ там, где видна строка. «Мои уведомления» предлагают тему тем, кого пропускает `offer`.
- **Данные на человека.** Получатель приходит в `data` и `link` как `viewer = { userId, whole }`. `whole = true` -
  получает целиком (по `byAccess` или как «Все записи филиала»), `false` - только как мастер или названный человек.
  Определение может показать ему только его часть или вернуть `null` - тогда строки у него нет. Так «Заявки без
  ответа» показывают мастеру только его заявки, а «Заканчивается график» - только его строку.
- Автор события (`event.actor.id`) строку не получает, кроме определений с `notifyActor: true` (`low-stock`).
- Тема - строка настроек. Несколько определений делят тему (`BOOKING_CANCELLED` и `BOOKING_UNASSIGNED` - `CANCELLED`).
- При старте реестр проверяется: вид (`kind`) создаётся сразу только одним определением, склеивающее определение одно,
  у определений бренда нет писем (письмо называет филиал).

`BookingCardsSubscriber` - `@DomainEventSubscriber('staff-notifications.booking-cards')`, свои повторы. Слушает
`BOOKING_STATE_EVENTS` и `booking.paid` (всё, что меняет версию записи), `booking.client-late` и `booking.late-answered`. На каждое событие отмечает прочитанным то, что
автору события успели сказать о записи к `occurredAt`, и просит обновить карточки записи в Telegram. Карточка рисуется
заново по базе, поэтому повтор и порядок событий ничего не меняют.

### Определения

| Определение | Событие | Условие | Вид | Тема | Кому |
|---|---|---|---|---|---|
| `client-booking-created` | `booking.created` | клиент, статус не `PENDING` | `BOOKING_CREATED` | `NEW` | мастера + «Все записи» |
| `client-booking-requested` | `booking.created` | клиент, статус `PENDING` | `BOOKING_REQUESTED` | `REQUESTED` | мастера + «Все записи» |
| `client-booking-rescheduled` | `booking.rescheduled` | клиент | `BOOKING_CHANGED` | `CHANGED` | мастера + «Все записи» |
| `client-booking-cancelled` | `booking.cancelled` | клиент | `BOOKING_CANCELLED` | `CANCELLED` | мастера + «Все записи» |
| `client-late` | `booking.client-late` | клиент сказал боту, на сколько опоздает | `CLIENT_LATE` | `CHANGED` | мастера + «Все записи» |
| `colleague-booking-change` | `booking.created`, `rescheduled`, `updated`, `confirmed`, `cancelled`, `restored`, `deleted`, `status-changed` | не клиент, изменение не пришло вместе с занятием или серией (нет `origin`) | склейка | `NEW`, `CHANGED`, `CANCELLED` | мастера до и после, кроме автора |
| `member-abonement-ended` | `booking.created` | `abonementRanOut`: система записала постоянного участника группы по обычной цене, прошлую запись покрывал абонемент | `MEMBER_ABONEMENT_ENDED` | `NEW` | «Все записи»; только колокольчик |
| `waitlist-enrolled` | `booking.created` | `origin = WAITLIST`: система записала гостя из листа ожидания занятия | `WAITLIST_ENROLLED` | `NEW` | мастера записи (тренер занятия) + «Все записи»; только колокольчик |
| `review-created` | `review.created` | не импорт | `REVIEW_CREATED` | `REVIEW` | мастера отзыва + «Все записи» |
| `sms-failed` | `sms.message-failed` | не `TEST`, есть запись | `SMS_FAILED` | `SMS_FAILED` | «Все записи» |
| `sms-service-failed` | `sms.service-failed` | | `SMS_SERVICE_FAILED` | `SMS_SERVICE` | `location.settings` write |
| `low-stock` | `inventory.stock-fell` | есть товары | `LOW_STOCK` | `LOW_STOCK` | `inventory` read, автор тоже |
| `subscription-notice` | `billing.subscription-notice-due` | | `SUBSCRIPTION_NOTICE` | `SUBSCRIPTION` | владельцы бренда; строка бренда |
| `ai-notice` | `ai.notice-due` | | `AI_NOTICE` | `SUBSCRIPTION` | владельцы бренда; строка бренда |
| `requests-unanswered` | `booking.requests-unanswered` | есть заявки | `REQUESTS_UNANSWERED` | `REQUESTS_UNANSWERED` | мастера (свои заявки) + «Все записи» (все) |
| `schedule-ending` | `staff.schedule-ending` | есть мастера | `SCHEDULE_ENDING` | `SCHEDULE_ENDING` | `staff` write (все) + сам мастер (своя строка) |
| `sms-balance-low` | `sms.balance-low` | | `SMS_BALANCE_LOW` | `SMS_BALANCE` | `location.settings` write |
| `transfer-received` | `inventory.transfer-received` | документ есть | `TRANSFER_RECEIVED` | `TRANSFERS` | `inventory` read в филиале-получателе |
| `transfer-cancelled` | `inventory.transfer-receipt-voided` | документ есть | `TRANSFER_CANCELLED` | `TRANSFERS` | `inventory` read в филиале-получателе |
| `invitation-accepted` | `access.invitation-accepted` | | `INVITATION_ACCEPTED` | `TEAM` | кто пригласил + владельцы; строка бренда, если `locationId` события null |
| `certificates-expiring` | `loyalty.certificates-expiring` | `count > 0` | `CERTIFICATES_EXPIRING` | `CERTIFICATES` | `loyalty` read |
| `client-waiting` | `client-bot.question-asked` | | `CLIENT_WAITING` | `CLIENT_WAITING` | `booking` write (ведёт все записи филиала), иначе владельцы |
| `time-closed` | `calendar-block.created`, `calendar-block.deleted` | автор - сам сотрудник блока | `TIME_CLOSED` | `TIME_CLOSED` | `calendar.blocks` write, без автора |
| `client-bot-notice` | `client-bot.troubled` | | `CLIENT_BOT_NOTICE` | `SUBSCRIPTION` | владельцы бренда; строка бренда |

`booking.completed` и `booking.paid` уведомлений не дают. Клиентское действие с удалённой записью ничего не сообщает.
Автор события строку не получает (кто провёл перемещение, кто принял приглашение), кроме «Заканчивается товар»: кто
провёл документ склада, тоже его получает (как до событий). Определение филиала, у события которого нет `locationId`,
ничего не создаёт.

## Идемпотентность

Событие доставляется не меньше одного раза и без порядка.

- Каждое определение отмечает событие в `DomainEventInbox` (consumer - очередь и имя определения) в той же транзакции,
  что и свои строки. Повтор события не создаёт строк, не сдвигает ожидающие и ничего не шлёт. Это верно и тогда, когда
  строки уже нет: при выключенном колокольчике она удаляется после письма или карточки.
- Уникальный индекс (`sourceEventId`, `userId`, `kind`) остаётся: у человека одна строка на событие и вид.

## Получатели

Для события по записи:

1. «Мои записи»: пользователи, связанные с мастерами записи (`Staff.userId`). Получают и действия
   клиентов, и действия коллег.
2. «Все записи филиала»: пользователи с `booking` read в филиале и подпиской `ALL`. Получают только
   действия клиентов, подтверждение клиентом, отзывы и `SMS_FAILED`.
3. Автор действия коллеги исключается. Один человек - одно уведомление.
4. Уведомление отбрасывается для человека, у которого в настройках выключены оба канала его темы.
5. Права проверяются и при создании, и при доставке.

Права - `StaffNotificationAccess` (`access/interfaces/`), считаются для любого человека с каким-нибудь доступом в
филиале; null - доступа в филиале нет совсем:

```ts
type StaffNotificationAccess = {
  bookings: 'ALL' | 'OWN' | null; // booking read / booking.own read / нет
  manageSettings: boolean;        // location.settings write
  inventory: boolean;             // inventory read
  loyalty: boolean;               // loyalty read (сертификаты)
  staffSchedule: boolean;         // staff write (график)
  manageBlocks: boolean;          // calendar.blocks write (закрытое время филиала)
  manageTeam: boolean;            // access.staff, access.manager или access.owner write (приглашать)
  owner: boolean;                 // владелец бренда
  locationCount: number;          // филиалы с каким-нибудь доступом: письмо называет филиал, если их больше одного
};
```

- `AccessService.staffNotificationReaders(locationId, extra)` - кандидаты строки филиала: участники филиала и бренда
  (кроме роли `STAFF` бренда) и `extra` (мастера, названные люди) с правами в филиале.
- `AccessService.staffNotificationBrandReaders(brandId, extra)` - кандидаты строки бренда: владельцы бренда и `extra`
  с правами в бренде (`staffNotificationBrandAccess`: флаг включён, если он есть хотя бы в одном филиале бренда;
  null - ни доступа в бренде, ни владения).
- Человек без доступа к записям (кладовщик, бухгалтер) получает уведомления своих прав: склад, SMS, сертификаты.

## Склейка действий коллег

Определение `colleague-booking-change` для каждого затронутого пользователя (мастера до и после действия) ищет
недоставленную строку (`userId`, `bookingId`, `deliveredAt = null`, `coalesce = true`).

- Нет строки - создаёт с `baseline` = запись до действия (с точки зрения этого человека), `sourceEventId` события и
  `deliverAt = now + 2 мин`.
- Есть строка - только сдвигает `deliverAt` на `now + 2 мин`. `baseline` не меняется.

«До действия» - `data.before` события; для `booking.status-changed` - запись сейчас со статусом `data.from`; для
`booking.created` - нет записи. Действие, после которого время, длительность, услуги, мастера и «живость» записи
(не отменена и не удалена) те же, ничего не создаёт и не сдвигает: правка цены, клиента, комментария, подтверждение
заявки сотрудником, «Неявка».

При доставке вид считается из `baseline` и текущей записи для этого человека:

| Было (baseline) | Стало | Вид |
|---|---|---|
| нет записи или человек не мастер | человек мастер, запись активна | `BOOKING_CREATED` |
| человек мастер, активна | отменена или удалена | `BOOKING_CANCELLED` |
| человек мастер, активна | человек больше не мастер | `BOOKING_UNASSIGNED` |
| человек мастер, активна | время, длительность или услуги другие | `BOOKING_CHANGED` |
| иначе | | строка удаляется, ничего не уходит |

Отменённая запись в `baseline` считается «нет записи»: восстановили отменённую запись - мастер получает
`BOOKING_CREATED`. Удалённая запись - как отменённая.

## Данные

```prisma
enum StaffNotificationKind {      // бывший StaffNotificationEvent, значения те же
  BOOKING_CREATED
  BOOKING_REQUESTED
  BOOKING_CHANGED
  BOOKING_CANCELLED
  BOOKING_UNASSIGNED
  REVIEW_CREATED
  SMS_FAILED
  SMS_SERVICE_FAILED
  LOW_STOCK
  SUBSCRIPTION_NOTICE
  AI_NOTICE
  REQUESTS_UNANSWERED
  SCHEDULE_ENDING
  SMS_BALANCE_LOW
  TRANSFER_RECEIVED
  TRANSFER_CANCELLED
  INVITATION_ACCEPTED
  CERTIFICATES_EXPIRING
  MEMBER_ABONEMENT_ENDED
  WAITLIST_ENROLLED
  CLIENT_WAITING
  CLIENT_BOT_NOTICE
  CLIENT_LATE
}

enum StaffNotificationTopic {     // строки настроек
  NEW              // BOOKING_CREATED, MEMBER_ABONEMENT_ENDED, WAITLIST_ENROLLED
  REQUESTED        // BOOKING_REQUESTED
  REQUESTS_UNANSWERED // с booking или booking.own read
  CHANGED          // BOOKING_CHANGED, CLIENT_LATE
  CANCELLED        // BOOKING_CANCELLED, BOOKING_UNASSIGNED
  REVIEW
  SMS_FAILED
  SMS_SERVICE      // SMS_SERVICE_FAILED, только с location.settings write
  SMS_BALANCE      // SMS_BALANCE_LOW, только с location.settings write
  LOW_STOCK        // только с inventory read
  TRANSFERS        // TRANSFER_RECEIVED, TRANSFER_CANCELLED, только с inventory read
  SCHEDULE_ENDING  // со staff write или с booking/booking.own read (свой график)
  TIME_CLOSED      // только с calendar.blocks write
  CERTIFICATES     // CERTIFICATES_EXPIRING, только с loyalty read
  TEAM             // INVITATION_ACCEPTED, тема бренда; владельцы и кто может приглашать
  CLIENT_WAITING   // только с booking write
  SUBSCRIPTION     // SUBSCRIPTION_NOTICE, AI_NOTICE, CLIENT_BOT_NOTICE, тема бренда; владельцы
}

model StaffNotification {
  id            String
  userId        String
  brandId       String                  // всегда; бренд филиала
  locationId    String?                 // null - уведомление всего бренда
  kind          StaffNotificationKind?  // null, пока строка коллеги не доставлена
  sourceEventId String?                 // событие домена; null у строк до событий
  byClient      Boolean
  bookingId     String?
  reviewId      String?
  payload       Json                    // StaffNotificationData; {} у ожидающей строки коллеги
  link          Json                    // StaffNotificationLink
  coalesce      Boolean
  baseline      Json?                   // запись до первого склеенного действия
  deliverAt     DateTime
  deliveredAt   DateTime?
  readAt        DateTime?
  emailedAt     DateTime?
  createdAt     DateTime

  @@unique([sourceEventId, userId, kind])
  @@index([userId, locationId, deliveredAt])
  @@index([userId, brandId, deliveredAt])
}
```

Миграция переименовывает enum и колонку, заполняет `brandId` по филиалу, переводит `payload` старых строк в форму
`data` с `kind` и заполняет `link` (`LOW_STOCK` - склад, `SMS_SERVICE_FAILED` - подключение SMS, есть `bookingId` -
запись, иначе - отзывы).

Строки без внешних ключей на запись и отзыв. Связи на `User`, `Brand` и `Location` с `onDelete: Cascade`.
`StaffNotificationSettings`: нет строки - умолчание: `scope = ALL` при `booking` read, иначе `OWN`; все
темы в колокольчике и письмах. В Telegram по умолчанию включено то, что не ждёт: `NEW`, `REQUESTED`,
`REQUESTS_UNANSWERED`, `CHANGED`, `CANCELLED`, `REVIEW`, `SMS_FAILED`, `SMS_SERVICE`, `SMS_BALANCE`, `SUBSCRIPTION`, и оба
ежедневных сообщения (миграция `20261224130000_telegram_bot`), и `CLIENT_WAITING` (миграция `20261225201000_client_bot`).
В сохранённые настройки `CLIENT_WAITING` один раз после релиза дописывает `yarn client-waiting-topic:add`. Миграция этапа B дописала новые темы в `inApp` и `email` сохранённых строк (новые темы
включены, как по умолчанию); отдельной миграцией, потому что новые значения enum можно использовать только после
фиксации миграции, которая их добавила.

`TIME_CLOSED` (миграции `20261230100100_time_closed_notification`, `20261230100200_time_closed_telegram_default`)
включён по умолчанию, в Telegram тоже. В сохранённые настройки его допишет миграция следующего выпуска: код этого
выпуска ещё работает рядом с кодом, который не прочитает новое значение.

## Уведомления бренда

Строка с `locationId = null` принадлежит всему бренду: видна в ленте любого филиала бренда, где у человека есть
доступ, читается один раз (прочитана в одном филиале - прочитана во всех), в `total` колокольчика есть, в
`count` (точки переключателя филиалов) нет.

- **Определение** - `scope: 'brand'` (`subscription-notice`, `ai-notice`, `invitation-accepted`). Источник без филиала даёт строку
  бренда, с филиалом - строку филиала (приглашение в филиал).
- **Получатели** - `staffNotificationBrandReaders`: владельцы бренда и названные люди (кто пригласил) с правами в
  бренде. Дальше - то же правило аудитории.
- **Доставка** перепроверяет `staffNotificationBrandAccess`. Писем у строк бренда нет.
- **Темы бренда.** Темы определений бренда (`SUBSCRIPTION`, `TEAM`) - одна настройка на бренд. «Мои уведомления» показывают их в
  каждом филиале, где тема доступна. Сохранение пишет то же значение в строки настроек человека во всех филиалах
  бренда, где у него есть доступ (upsert; новая строка - умолчание плюс эти темы; остальные темы там не меняются).
  Значение читается из последней сохранённой строки человека в бренде (`updatedAt`), и при показе «Мои уведомления», и при
  создании и доставке: и строк бренда, и строк филиала с темой бренда (приглашение в филиал). Так значение одно, даже
  если филиал появился позже.

## Доставка и очистка

- Очередь `staff-notification-deliver`, задача на `deliverAt` с id строки. Задача перепроверяет права и настройки,
  для склейки считает вид, ставит `kind`, `payload`, `deliveredAt`; письмо уходит, если у вида есть письмо, тема
  включена в `email` и у пользователя есть адрес, затем `emailedAt`. Тема выключена в колокольчике, а письмо
  включено: уходит только письмо, строка удаляется.
- Тема, письмо и право вида берутся из его определения (`coalesce` строки + `kind`).
- При доставке право проверяется по любой части аудитории: `byAccess`, мастер с `booking`/`booking.own` read,
  «Все записи» с `booking` read, названный человек с любым доступом. Данные строки записаны при создании: если между
  созданием и доставкой (обычно миллисекунды) человек потерял право на целое, но остался мастером, он увидит целое;
  принимаем.
- Cron раз в минуту подбирает строки с `deliverAt < now - 1 мин` и `deliveredAt = null` (очередь была
  недоступна).
- Cron раз в сутки удаляет строки с `createdAt` старше 14 дней.

## Telegram

Третий канал рядом с колокольчиком и письмом. Связь человека с ботом, отправка и обновление сообщений - модуль
`telegram`, контракт - [telegram-bot-api](./telegram-bot-api.md). Без настроек бота канала нет.

- **Доставка.** Тема включена в `telegram` и у человека есть живая связь - в одной транзакции со строкой ленты
  создаётся карточка `NOTICE` (`dedupeKey` - связь и id строки). Тема включена только в Telegram: строка ленты
  удаляется, карточка остаётся, всё нужное есть в её `payload`. С 21:00 до 9:00 филиала карточка приходит без звука.
  Не ушла за 24 часа - закрывается.
- **Карточка записи** (`BOOKING_CREATED`, `BOOKING_REQUESTED`, `BOOKING_CHANGED`, `BOOKING_CANCELLED`,
  `WAITLIST_ENROLLED`) показывает запись как она есть сейчас. На заявке с ответом видно, кто ответил: первый шаг статуса
  после последнего ожидания. Завершение визита и неявка ответом не считаются. Имени нет, если ответили клиент или
  система и если решение потом отменили. Визиты клиента видны только до начала активной записи.
- **Нет прав.** Карточка, которая уже в чате, остаётся без кнопок и ссылки: время, услуга, мастер и клиент - из
  `payload`, из текущей записи только состояние (заголовок и тон).
- **Крон, каждые 15 минут.** «Расписание на завтра» - в 20:00 филиала тем, у кого завтра смена: одна карточка на бренд и
  часовой пояс. «Итоги дня» - в 22:00 тем, у кого есть `analytics.location` read: карточка на филиал. `dedupeKey` не
  даёт второй карточки, у кого она уже есть - тех пропускают до чтения смен и прав. Заявки показывают только тому, кто
  может на них ответить: в итогах нужно `booking` write, в своём расписании хватает `booking.own` write.

## API

### Лента филиала

`GET /locations/:locationId/staff-notifications?cursor=&limit=30` - `@Auth()` и любой доступ в филиале (иначе 403).
Колокольчик и «Мои уведомления» есть у каждого, у кого есть хоть какое-то право в филиале: темы зависят от прав.

Доставленные строки текущего пользователя этого филиала и его бренда, новые сверху (`deliveredAt desc, id desc`).
`limit` 1-50, по умолчанию 30. `cursor` - непрозрачная строка из прошлого ответа, неверный - 400.

```ts
type StaffNotificationListDto = { items: StaffNotificationDto[]; nextCursor: string | null };

type StaffNotificationDto = {
  id: string;
  kind: StaffNotificationKind;
  byClient: boolean;              // действие клиента: «Отменена клиентом», «Перенесена клиентом»; true у отзыва
  locationId: string | null;      // null - уведомление всего бренда
  link: StaffNotificationLink;    // куда ведёт клик
  data: StaffNotificationData;    // данные текста на момент события, по kind
  text: StaffNotificationText;    // готовые слова, те же, что в Telegram
  deliveredAt: string;
  readAt: string | null;
};

type StaffNotificationText = {
  tone: 'good' | 'wait' | 'bad' | 'check'; // хорошо, ждёт решения, отменено или сломалось, нейтрально
  title: string; // «Перенесена клиентом, ждёт подтверждения»
  subject: string | null; // кто или что: «Анна К.»
  when: string | null;
  changes: { label: string; value: string }[]; // «Было», «Стало»
  lines: string[];
  quote: string | null; // слова клиента
  place: string | null; // филиал
};

// oneOf, discriminator `type`
type StaffNotificationLink =
  | { type: 'BOOKING'; locationId: string; bookingId: string }  // карточка записи
  | { type: 'REVIEWS'; locationId: string }                     // отзыв без записи
  | { type: 'INVENTORY_LOW_STOCK'; locationId: string }         // склад с фильтром «Мало»
  | { type: 'SMS_CONNECTION'; locationId: string }              // раздел «Уведомления» филиала
  | { type: 'BILLING' }                                         // подписка бренда строки
  | { type: 'CALENDAR_DAY'; locationId: string; day: string }   // календарь филиала на день YYYY-MM-DD
  | { type: 'STAFF_SCHEDULE'; locationId: string; staffId: string | null } // вкладка «График» мастера; null - список сотрудников
  | { type: 'INVENTORY_DOCUMENT'; locationId: string; documentId: string } // документ склада в филиале строки
  | { type: 'TEAM_MEMBER'; locationId: string | null; userId: string }     // человек команды; null - доступ на бренд
  | { type: 'CERTIFICATES_EXPIRING'; locationId: string }       // сертификаты филиала с фильтром «Истекают»
  | { type: 'CLIENT_DIALOG'; locationId: string; chatId: string } // «Диалоги» филиала, открыт этот чат
  | { type: 'CLIENT_BOT' };                                     // «Бот в Telegram» бренда строки

// oneOf, discriminator `kind`
type StaffNotificationData =
  | {
      kind: 'BOOKING_CREATED' | 'BOOKING_REQUESTED' | 'BOOKING_CHANGED' | 'BOOKING_CANCELLED'
        | 'BOOKING_UNASSIGNED' | 'MEMBER_ABONEMENT_ENDED' | 'WAITLIST_ENROLLED' | 'CLIENT_LATE';
      clientName: string | null;      // «Анна К.»
      serviceTitle: string | null;    // «Стрижка, укладка»
      staffName: string | null;       // мастера через запятую
      startAt: string;                // время записи после события
      endAt: string;
      previousStartAt: string | null; // перенос: начало до него
      lateMinutes?: number;           // CLIENT_LATE: на сколько минут
      viaBot?: boolean;               // true: запись из бота салона в Telegram, иначе поля нет
    }
  | {
      kind: 'REVIEW_CREATED';
      rating: number;                 // 1-5
      clientName: string | null;      // автор отзыва
      serviceTitle: string | null;    // поля визита null у отзыва без записи
      staffName: string | null;
      startAt: string | null;
      endAt: string | null;
    }
  | {
      kind: 'SMS_FAILED';
      smsKind: SmsMessageKind;
      clientName: string | null;
      serviceTitle: string | null;
      staffName: string | null;
      startAt: string;
      endAt: string;
    }
  | { kind: 'SMS_SERVICE_FAILED'; smsProvider: SmsProviderKind; smsError: SmsServiceError }
  | {
      kind: 'LOW_STOCK';
      products: { name: string; unit: ProductUnit; quantityOnHand: string; reorderLevel: string }[]; // все, по имени
    }
  | { kind: 'SUBSCRIPTION_NOTICE'; notice: SubscriptionNoticeKind; endsAt: string | null }
  | {
      kind: 'AI_NOTICE';
      notice: AiNoticeKind;
      requests: { used: number; limit: number; renewsOn: string | null }; // null: пробные, не обновятся
    }
  | {
      kind: 'REQUESTS_UNANSWERED';
      day: string;                    // день филиала, YYYY-MM-DD
      count: number;                  // заявки, которые видит этот человек
      clientNames: string[];          // «Анна К.» первых по времени заявок, до 3; заявки без имени пропущены
    }
  | {
      kind: 'SCHEDULE_ENDING';
      staff: { name: string; lastShiftDay: string }[]; // по дню, затем по имени
      own: boolean;                   // строка только о своём графике читателя
    }
  | { kind: 'SMS_BALANCE_LOW'; smsLeft: number | null; moneyLeft: string | null; daysLeft: number }
  | {
      kind: 'TRANSFER_RECEIVED' | 'TRANSFER_CANCELLED';
      documentId: string;
      sourceLocationName: string;     // откуда перемещение
      productCount: number;           // разных товаров в документе
    }
  | { kind: 'INVITATION_ACCEPTED'; name: string; roleTitle: string | null }
  | {
      kind: 'CERTIFICATES_EXPIRING';
      count: number;
      balance: string;                // сумма остатков, десятичная строка
      currency: string;
      until: string;                  // самый поздний срок среди них, день филиала YYYY-MM-DD
    }
  | {
      kind: 'CLIENT_WAITING';
      conversationId: string;
      clientName: string;             // имя в Telegram, может быть пустым
      messageText: string | null;     // начало последних слов; null - фото без подписи
      isReminder: boolean;            // 15 рабочих минут без ответа
    }
  | { kind: 'CLIENT_BOT_NOTICE'; trouble: 'BROKEN' | 'OWNER_LOST' } // Telegram не принимает токен; создатель бота больше не владелец
  | {
      kind: 'TIME_CLOSED';
      closed: boolean;                // false - время снова открыто
      staffName: string;
      startAt: string;                // у серии - первый повтор
      endAt: string;
      repeating: boolean;             // серия по неделям
      bookingCount: number;           // записи внутри закрытого времени; при открытии 0
    };
```

В OpenAPI `link` и `data` - `oneOf` с `discriminator` и `mapping` (все виды записи ведут на одну схему
`StaffNotificationBookingDataDto`). Текст собирает бэкенд (`text`), время - по часам филиала. `data`
остаётся для иконок и старого фронта.

### Непрочитанное

`GET /staff-notifications/unread` - `@Auth()`. По каждому филиалу, где у пользователя сейчас есть любой доступ
(филиалы берутся из прав в токене).

```ts
type StaffNotificationUnreadDto = {
  items: {
    locationId: string;
    count: number;  // непрочитанные строки самого филиала: точка на переключателе филиалов
    total: number;  // вместе с непрочитанными строками бренда: колокольчик филиала
  }[];
};
```

Форма прежняя, добавлено поле `total`. Филиалы с `total = 0` не возвращаются; `count` может быть 0, если есть только
строки бренда.

### Прочитать

- `POST /locations/:locationId/staff-notifications/:id/read` - 204. Строка филиала или его бренда. Чужая или
  несуществующая - 404 `STAFF_NOTIFICATION_NOT_FOUND`. Повтор - 204.
- `POST /locations/:locationId/staff-notifications/read-all` - тело `{ before: string }` (ISO, `deliveredAt`
  самой новой строки, которую видел пользователь), 204. Отмечает строки филиала и его бренда; пришедшие позже - нет.

Права - как у ленты.

### Настройки «Мои уведомления»

`GET /locations/:locationId/staff-notification-settings` - права как у ленты. Человек без доступа к записям видит
темы своих прав (например, `LOW_STOCK`, `TRANSFERS`, `SMS_SERVICE`, `SMS_BALANCE`), `canChooseScope = false`.

Выбор «Все записи филиала» / «Только мои» (`scope`) есть только у того, кто видит все записи (`booking` read) **и**
мастер этого филиала: есть активная запись `Staff` (`status = ACTIVE`) с `userId` пользователя в филиале
(`StaffNotificationAccess.master`; для строк бренда - в любом филиале бренда). Для остальных `scope` следует из прав и
сохранённое значение не учитывается ни в показе, ни при выборе получателей:

| Права | Мастер | `canChooseScope` | Действующий `scope` |
|---|---|---|---|
| все записи | да | `true` | сохранённый, по умолчанию `ALL` |
| все записи | нет | `false` | `ALL` |
| только свои записи или нет записей | любой | `false` | `OWN` |

```ts
type StaffNotificationSettingsDto = {
  scope: StaffNotificationScope;
  canChooseScope: boolean;   // booking read и активный мастер филиала; иначе scope задан правами
  emailAvailable: boolean;   // у пользователя есть email
  telegramConnected: boolean; // бот подключён
  tomorrowSchedule: boolean | null; // «Расписание на завтра»; null - смен быть не может
  daySummary: boolean | null; // «Итоги дня»; null - нет analytics.location read
  weekSummary: boolean | null; // письмо «Итоги недели», филиал входит в него; null - нет analytics.location read
  topics: {
    topic: StaffNotificationTopic;
    inApp: boolean;
    email: boolean | null;   // null - у темы нет письма
    telegram: boolean;
  }[];                       // только доступные темы, в порядке enum
};
```

Доступность считается по определениям: тема есть, если хотя бы одно её определение может дойти до человека при
каком-нибудь `scope` - по праву (`byAccess`), «Мои записи» при `booking` или `booking.own` read, «Все записи
филиала» при `booking` read (`SMS_FAILED` есть только у тех, кто может выбрать `ALL`) или как названный человек
(`TEAM` - у тех, кто может приглашать). Темы бренда (`SUBSCRIPTION`, `TEAM`) - см. «Уведомления бренда». Флагов `canManageSms`, `canSeeInventory` больше нет. Фронт может прятать `SMS_FAILED` при `scope = OWN`.

`PUT /locations/:locationId/staff-notification-settings` - тело
`{ scope?: StaffNotificationScope; topics: { topic; inApp: boolean; email: boolean | null; telegram?: boolean | null }[];
tomorrowSchedule?: boolean; daySummary?: boolean; weekSummary?: boolean }`, ответ - `StaffNotificationSettingsDto`.

- `topics` - любое подмножество тем, без повторов (повтор - 400, валидация DTO).
- Не переданные и недоступные темы сохраняют прежние значения (или умолчание - включены).
- `email` у темы без письма и `email: null` не меняют сохранённое значение.
- `telegram` темы, `tomorrowSchedule`, `daySummary` и `weekSummary` без значения или с `null` не меняют сохранённое.
- `scope` без значения не меняется: переключатель «Итоги дня» шлёт только своё поле.
- Сохранения одного человека идут по очереди (advisory-блокировка), поэтому форма, переключатель и вторая вкладка не стирают
  изменения друг друга.
- `scope` выбирает только тот, у кого `canChooseScope`. Остальные отправляют свой или ничего: `ALL` при `booking` read
  (не мастер), `OWN` без него. Другое значение - 400 `STAFF_NOTIFICATION_SCOPE_FORBIDDEN`.
- Темы бренда сохраняются во все филиалы бренда, где у человека есть доступ.

### Письмо «Итоги недели»

Приходит в понедельник в 9:00 по времени филиалов, одно на человека и бренд, шаблон `staff-week-summary`. Telegram для
него не нужен. Правила и состав - `weekly-summary-plan.md`.

## SMS-сервис не работает

Вид `SMS_SERVICE_FAILED`, тема `SMS_SERVICE`, событие `sms.service-failed`. Не про запись: `link` -
`SMS_CONNECTION`, `byClient = false`.

- **Когда.** Сервис отклонил отправку с `SmsErrorCode` `AUTH_FAILED`, `NO_MONEY`, `BLOCKED` или `BAD_SENDER`: это
  отказ всему аккаунту, а не одному номеру. И когда подключение становится `AUTH_FAILED`, потому что секрет не
  расшифровать. Не для `NO_SENDER` и не для `UNAVAILABLE`.
- **Один раз на поломку** - забота `sms-connection` (`SmsConnection.failureNotifiedAt`): событие публикуется, только
  если поле было null.
- **Без `SMS_FAILED` по каждому сообщению.** Сообщения, упавшие с этими четырьмя кодами, `AUTH_FAILED` из-за
  сломанного подключения и `NO_SENDER` события `sms.message-failed` не публикуют.
- **Кому.** Всем с `location.settings` write в филиале, независимо от `scope`. Сразу, по каналам темы `SMS_SERVICE`.
  Право проверяется и при доставке.
- **Письмо** - шаблон `staff-sms-service-failed`: тема «SMS-сервис не работает», сервис (RocketSMS, SMS-Assistent),
  причина, кнопка на `/app/locations/:id/notifications`.

## Заканчивается товар

Вид `LOW_STOCK`, тема `LOW_STOCK`, событие `inventory.stock-fell`. Не про запись: `link` - `INVENTORY_LOW_STOCK`,
`byClient = false`.

- **Когда.** Операция склада опустила остаток товара с уровня выше минимума до минимума или ниже (решает `inventory`,
  событие публикуется в транзакции операции: откаченная операция никого не уведомляет).
- **Одно уведомление на операцию и филиал.** `data.products` - все товары по имени. Письмо - до 10 строк
  «осталось N · минимум M» и «И ещё товаров: K», шаблон `staff-low-stock`, кнопка на
  `/app/locations/:id/inventory?stock=low`.
- **Кому.** Всем с `inventory` read в филиале, независимо от `scope`, автор операции тоже.

## Этап B

Все - «сразу», по событиям модулей-владельцев (cron публикует их сам). Автор события не получает.

- **Подписка** (`SUBSCRIPTION_NOTICE`, тема `SUBSCRIPTION`). В те же моменты, что письма биллинга. Строка бренда,
  владельцам. Без письма: письма биллинга уже уходят. `link` - `BILLING`.
- **ИИ** (`AI_NOTICE`, тема `SUBSCRIPTION`). Запросы израсходованы на 80% и полностью. Каждое предупреждение - один раз за
  период и лимит (`AiNotice` в `ai-allowance`). Строка бренда, владельцам. Письмо, когда запросы закончились, шлёт
  `ai-allowance` через `BillingMailSender`, от настроек оно не зависит. `link` - `BILLING`, на карточке в Telegram ещё
  «Написать нам», кроме пробных запросов: их становится больше после оплаты тарифа.
- **Заявки без ответа** (`REQUESTS_UNANSWERED`). В 22:00 по часам филиала: заявки этого дня (`PENDING`), время
  которых уже наступило. Сами заявки не отменяются и не завершаются, клиенту надо позвонить. Одна строка на человека:
  мастер - о своих заявках, «Все записи филиала» - обо всех (как у темы `REQUESTED`). Мастер без своих заявок в
  событии строки не получает. `link` - `CALENDAR_DAY`. Письмо есть.
- **Заканчивается график** (`SCHEDULE_ENDING`). Со `staff` write - все мастера события (`own: false`), мастер без
  этого права - только своя строка (`own: true`, мастер по `userId` события). `link.staffId` - мастер, если строка
  ровно об одном (всегда при `own: true`), иначе null. Письмо есть.
- **Заканчиваются деньги на SMS** (`SMS_BALANCE_LOW`, тема `SMS_BALANCE`). С `location.settings` write. `link` -
  `SMS_CONNECTION`. Письмо есть.
- **Перемещение** (`TRANSFER_RECEIVED`, `TRANSFER_CANCELLED`, тема `TRANSFERS`). С `inventory` read в филиале-получателе
  (филиал события). Документ и имя филиала-отправителя читаются при обработке; документа нет - ничего. Без письма.
- **Приглашение принято** (`INVITATION_ACCEPTED`, тема `TEAM`). Кто пригласил и владельцы, никогда - принявший.
  Строка бренда при доступе на бренд, иначе строка филиала. Без письма. `link` - `TEAM_MEMBER`.
- **Сертификаты истекают** (`CERTIFICATES_EXPIRING`, тема `CERTIFICATES`). С `loyalty` read в филиале продажи.
  `link` - `CERTIFICATES_EXPIRING`. Письмо есть.

Своё время мастера:

- **Мастер закрыл время** (`TIME_CLOSED`). Автор создал или удалил блок на своей карточке сотрудника (в том числе один
  день серии). Получают те, у кого `calendar.blocks` write в филиале, кроме автора. Изменение и перенос блока не
  уведомляют, блок всего филиала и блок на другого сотрудника тоже. `link` - `CALENDAR_DAY`. Письмо есть.

Бот салона для клиентов ([client-bot-api](./client-bot-api.md)):

- **Клиент ждёт ответа** (`CLIENT_WAITING`). Приходит сразу и ещё раз через 15 рабочих минут без ответа.
  Если разговор ведёт сотрудник, новые слова клиента видит только он (`leaderId` события): отвечает из Telegram -
  новой карточкой, из кабинета - этим уведомлением. Он не ответил, и разговор вернулся боту - узнаёт вся команда. Письмо - только в
  первый раз. В Telegram это карточка вопроса, её рисует `client-bot-conversations`. `link` - `CLIENT_DIALOG`.
- **Клиент опаздывает** (`CLIENT_LATE`, тема `CHANGED`). «Клиент задержится на 20 мин», `data` - данные записи и `lateMinutes`.
  Карточка в Telegram с кнопкой «Ждём» (`POST /telegram/cards/:id/wait`): клиент видит ответ в боте, карточки коллег показывают, кто
  ответил. Запись перенесли, отменили или закрыли - карточка снова обычная. `link` - `BOOKING`. Письмо есть.
- **Бот отключён** или **его создатель больше не владелец** (`CLIENT_BOT_NOTICE`, тема `SUBSCRIPTION`). Владельцам, без
  письма. `link` - `CLIENT_BOT`.

## Письма

Письмо вида задаёт определение (`emails/`): `staffBookingEmail(variant)` для записей, отзывов и `SMS_FAILED`,
`staffSmsServiceEmail`, `staffLowStockEmail`, `staffRequestsUnansweredEmail`, `staffScheduleEndingEmail`, `staffTimeClosedEmail`,
`staffSmsBalanceEmail`, `staffCertificatesExpiringEmail`, `staffClientWaitingEmail`. Имя клиента коротко («Анна К.»), без телефона; филиал назван, если у
человека доступ к записям больше чем в одном филиале. Варианты письма о записи - `StaffBookingEvent`
(`CREATED_ONLINE`, `CREATED_IN_BOT`, `REQUESTED`, `REQUESTED_IN_BOT`, `RESCHEDULED_BY_CLIENT`, `CANCELLED_BY_CLIENT`, `CREATED`,
`CHANGED`, `CANCELLED`, `UNASSIGNED`, `REVIEW`, `SMS_FAILED`, `CLIENT_LATE`). Письмо уходит в той же транзакции, что `deliveredAt`
и `emailedAt`.

Письма этапа B (тексты - `ru.json`, `email.<шаблон>`; дни - «4 дек», год только не текущий; деньги - две цифры):

| Шаблон | Вариант | Тема | Кнопка и ссылка |
|---|---|---|---|
| `staff-requests-unanswered` | `ONE`, `MANY` | «Заявка без ответа: 4 дек», «Заявки без ответа: 3 за 4 дек» | «Открыть календарь» - `/app/locations/:id/calendar?date=YYYY-MM-DD` |
| `staff-schedule-ending` | `OWN`, `ONE`, `MANY` | «Ваш график заканчивается 11 дек», «Заканчивается график: Ольга, Дмитрий и ещё 2» | «Открыть график» - `/app/locations/:id/staff/:staffId?tab=shifts`; «Открыть сотрудников» - `/app/locations/:id/staff` |
| `staff-sms-balance-low` | `DAYS`, `SOON` | «SMS хватит примерно на 5 дней», «SMS скоро закончатся» | «Открыть настройки SMS» - `/app/locations/:id/notifications` |
| `staff-certificates-expiring` | `ONE`, `MANY` | «Сертификат истекает 18 дек», «Сертификаты истекают: 2 до 18 дек» | «Открыть сертификаты» - `/app/brands/:brandId/loyalty` |
| `staff-client-waiting` | | «Клиент ждёт ответа» | «Ответить» - `/app/locations/:id/client-dialogs?chat=<chatId>` |

Остаток SMS в письме - «210 SMS», если сервис считает сообщения, иначе деньги в BYN (оба сервиса ведут баланс в BYN).

## Коды ошибок

- `STAFF_NOTIFICATION_NOT_FOUND` (404)
- `STAFF_NOTIFICATION_SCOPE_FORBIDDEN` (400)
- `TELEGRAM_NOT_CONNECTED` (404), `TELEGRAM_BRAND_CLOSED` (409) - `POST /telegram/cards`

## Фронт

- `entities/staff-notification`: API, ключи (`staffNotificationKeys.list(locationId)`, `.unread()`,
  `.settings(locationId)`), хуки ленты (бесконечная), непрочитанного (опрос 30 с и при возврате на вкладку),
  прочитать, прочитать все, настройки.
- Слова уведомления - из `text`, на каждый `kind` - иконка. На каждый `link.type`: маршрут из `paths`
  (`BOOKING` - `paths.app.locationRoot(locationId).booking(bookingId)`, `REVIEWS` - отзывы филиала,
  `INVENTORY_LOW_STOCK` - склад с фильтром «Мало», `SMS_CONNECTION` - `paths.app.locationRoot(locationId).notifications`,
  `BILLING` - `paths.app.brandRoot(brandId).billing`, `CALENDAR_DAY` - `calendarDay(day)`, `STAFF_SCHEDULE` -
  вкладка «График» `staffMember(staffId)` или `staff`, `INVENTORY_DOCUMENT` - `inventoryDocument(documentId)`,
  `TEAM_MEMBER` - доступы филиала или бренда, `CERTIFICATES_EXPIRING` - сертификаты бренда с фильтром «Истекают»).
  Запись не найдена - тост «Запись удалена».
- Колокольчик активного филиала показывает `total`, точка и число на переключателе филиалов - `count`.
- Форма «Мои уведомления» строится по `topics` из ответа; колонка «Email» у темы с `email: null` пустая.
