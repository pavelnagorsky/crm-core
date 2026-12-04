# Уведомления сотрудникам: контракт

Статус: контракт 2026-12-02, реализован 2026-12-03 (миграция `20261203120000_staff_notifications`). Переход на события
домена 2026-12-04 (миграция `20261204160000_staff_notifications_events`, [план](./staff-notifications-events-plan.md)):
ломающий контракт ленты и настроек, фронт меняется вместе. Решения: [план](./staff-notifications-plan.md). Макет:
Figma, страница CRM, секция «Уведомления сотрудникам» (`1488:1496`). Ответы - в `BaseResponseDto`, даты - UTC ISO.

## Модули

- `src/modules/staff-notifications` - подписчик событий домена, реестр уведомлений, настройки, лента, склейка действий
  коллег, доставка (очередь pg-boss), письма, очистка старых строк. Модуль ничего не экспортирует: другие модули
  только публикуют события (`DomainEventPublisher`), фасада больше нет.
- Каталог событий (контракт): `bookings/events/booking.events.ts`, `reviews/events/review.events.ts`,
  `inventory/events/inventory.events.ts`, `sms-connection/events/sms-connection.events.ts`,
  `client-notifications/events/client-notifications.events.ts`.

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
  source: (event, reader) => ...,                    // что нужно тексту; null - событие ничего не сообщает
  audience: { byAccess: (access) => access.inventory }, // или { own: (source) => userIds, toAll: true }
  data: (source, event) => ({ kind: 'LOW_STOCK', products }),
  link: (source) => ({ type: 'INVENTORY_LOW_STOCK', locationId }),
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

- `audience.own` - «Мои записи» (мастера записи), `toAll` - подписка «Все записи филиала», `byAccess` - все, у кого
  есть право, без подписки; право проверяется и при доставке.
- Тема - строка настроек. Несколько определений делят тему (`BOOKING_CANCELLED` и `BOOKING_UNASSIGNED` - `CANCELLED`).
- При старте реестр проверяется: вид (`kind`) создаётся сразу только одним определением, склеивающее определение одно,
  определений бренда пока нет.

### Определения

| Определение | Событие | Условие | Вид | Тема | Кому |
|---|---|---|---|---|---|
| `client-booking-created` | `booking.created` | клиент, статус не `PENDING` | `BOOKING_CREATED` | `NEW` | мастера + «Все записи» |
| `client-booking-requested` | `booking.created` | клиент, статус `PENDING` | `BOOKING_REQUESTED` | `REQUESTED` | мастера + «Все записи» |
| `client-booking-rescheduled` | `booking.rescheduled` | клиент | `BOOKING_CHANGED` | `CHANGED` | мастера + «Все записи» |
| `client-booking-cancelled` | `booking.cancelled` | клиент | `BOOKING_CANCELLED` | `CANCELLED` | мастера + «Все записи» |
| `client-booking-confirmed` | `booking.confirmed` | клиент | `BOOKING_CONFIRMED_BY_CLIENT` | `CLIENT_CONFIRMED` | мастера + «Все записи» |
| `colleague-booking-change` | `booking.created`, `rescheduled`, `updated`, `confirmed`, `cancelled`, `restored`, `deleted`, `status-changed` | не клиент | склейка | `NEW`, `CHANGED`, `CANCELLED` | мастера до и после, кроме автора |
| `review-created` | `review.created` | не импорт | `REVIEW_CREATED` | `REVIEW` | мастера отзыва + «Все записи» |
| `sms-failed` | `sms.message-failed` | не `TEST`, есть запись | `SMS_FAILED` | `SMS_FAILED` | «Все записи» |
| `sms-service-failed` | `sms.service-failed` | | `SMS_SERVICE_FAILED` | `SMS_SERVICE` | `location.settings` write |
| `low-stock` | `inventory.stock-fell` | есть товары | `LOW_STOCK` | `LOW_STOCK` | `inventory` read |

`booking.completed` и `booking.paid` уведомлений не дают. Клиентское действие с удалённой записью ничего не сообщает.
У уведомлений «сразу» автора не исключаем (как до событий): кто провёл документ склада, тоже получает «Заканчивается
товар».

## Идемпотентность

Событие доставляется не меньше одного раза и без порядка.

- **Сразу.** Строка хранит `sourceEventId` (id события), уникальный индекс (`sourceEventId`, `userId`, `kind`).
  Строки создаются `createManyAndReturn({ skipDuplicates: true })`: повтор события не создаёт ничего, задачи
  доставки ставятся только для строк, созданных сейчас.
- **Склейка.** Под advisory-блокировкой записи: если у человека уже есть строка с этим `sourceEventId` (событие
  создало её раньше), он пропускается. Повтор события, которое только сдвинуло ожидающую строку, сдвигает её ещё раз:
  самое большее ещё 2 минуты ожидания. Если такая строка уже доставлена, повтор создаёт новую строку от `before`
  события; при доставке она сравнивает `before` с текущей записью. Это возможно только при падении процесса между
  фиксацией и подтверждением задачи; принимаем.
- Строка, ушедшая только письмом (колокольчик выключен), удаляется после отправки. Повтор события после этого
  отправит письмо ещё раз: то же окно падения процесса; принимаем.

## Получатели

Для события по записи:

1. «Мои записи»: пользователи, связанные с мастерами записи (`Staff.userId`). Получают и действия
   клиентов, и действия коллег.
2. «Все записи филиала»: пользователи с `booking` read в филиале и подпиской `ALL`. Получают только
   действия клиентов, подтверждение клиентом, отзывы и `SMS_FAILED`.
3. Автор действия коллеги исключается. Один человек - одно уведомление.
4. Уведомление отбрасывается для человека, у которого в настройках выключены оба канала его темы.
5. Права проверяются и при создании, и при доставке.

Кандидаты - `AccessService.bookingReaders`: участники филиала и бренда (кроме роли `STAFF` бренда) с `booking` или
`booking.own` read.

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
  BOOKING_CONFIRMED_BY_CLIENT
  REVIEW_CREATED
  SMS_FAILED
  SMS_SERVICE_FAILED
  LOW_STOCK
}

enum StaffNotificationTopic {     // строки настроек
  NEW              // BOOKING_CREATED
  REQUESTED        // BOOKING_REQUESTED
  CHANGED          // BOOKING_CHANGED
  CANCELLED        // BOOKING_CANCELLED, BOOKING_UNASSIGNED
  CLIENT_CONFIRMED
  REVIEW
  SMS_FAILED
  SMS_SERVICE      // SMS_SERVICE_FAILED, только с location.settings write
  LOW_STOCK        // только с inventory read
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
`StaffNotificationSettings` не менялась: нет строки - умолчание: `scope = ALL` при `booking` read, иначе `OWN`; все
темы в обоих каналах.

## Уведомления бренда

Строка с `locationId = null` принадлежит всему бренду: видна в ленте любого филиала бренда, где у человека есть
доступ к записям, читается один раз (прочитана в одном филиале - прочитана во всех), в `total` колокольчика есть, в
`count` (точки переключателя филиалов) нет. Определение - `scope: 'brand'`. Сейчас их никто не создаёт: правило
получателей бренда (подписка, приглашение) появится вместе с первым таким уведомлением; до тех пор реестр не
принимает определения бренда, а доставка удаляет такую строку.

## Доставка и очистка

- Очередь `staff-notification-deliver`, задача на `deliverAt` с id строки. Задача перепроверяет права и настройки,
  для склейки считает вид, ставит `kind`, `payload`, `deliveredAt`; письмо уходит, если у вида есть письмо, тема
  включена в `email` и у пользователя есть адрес, затем `emailedAt`. Тема выключена в колокольчике, а письмо
  включено: уходит только письмо, строка удаляется.
- Тема, письмо и право вида берутся из его определения (`coalesce` строки + `kind`).
- Cron раз в минуту подбирает строки с `deliverAt < now - 1 мин` и `deliveredAt = null` (очередь была
  недоступна).
- Cron раз в сутки удаляет строки с `createdAt` старше 14 дней.

## API

### Лента филиала

`GET /locations/:locationId/staff-notifications?cursor=&limit=30` -
`@Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])`.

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
  deliveredAt: string;
  readAt: string | null;
};

// oneOf, discriminator `type`
type StaffNotificationLink =
  | { type: 'BOOKING'; locationId: string; bookingId: string }  // карточка записи
  | { type: 'REVIEWS'; locationId: string }                     // отзыв без записи
  | { type: 'INVENTORY_LOW_STOCK'; locationId: string }         // склад с фильтром «Мало»
  | { type: 'SMS_CONNECTION'; locationId: string };             // раздел «Уведомления» филиала

// oneOf, discriminator `kind`
type StaffNotificationData =
  | {
      kind: 'BOOKING_CREATED' | 'BOOKING_REQUESTED' | 'BOOKING_CHANGED' | 'BOOKING_CANCELLED'
        | 'BOOKING_UNASSIGNED' | 'BOOKING_CONFIRMED_BY_CLIENT';
      clientName: string | null;      // «Анна К.»
      serviceTitle: string | null;    // «Стрижка, укладка»
      staffName: string | null;       // мастера через запятую
      startAt: string;                // время записи после события
      endAt: string;
      previousStartAt: string | null; // перенос: начало до него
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
    };
```

В OpenAPI `link` и `data` - `oneOf` с `discriminator` и `mapping` (все шесть видов записи ведут на одну схему
`StaffNotificationBookingDataDto`). Текст собирает фронт по `kind`, `byClient` и `data`, время - по часам филиала.

### Непрочитанное

`GET /staff-notifications/unread` - `@Auth()`. По каждому филиалу, где у пользователя сейчас есть `booking` или
`booking.own` read (филиалы берутся из прав в токене).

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

### Настройки «Мои»

`GET /locations/:locationId/staff-notification-settings` - права как у ленты.

```ts
type StaffNotificationSettingsDto = {
  scope: StaffNotificationScope;
  canChooseScope: boolean;   // есть booking read; иначе scope всегда OWN
  emailAvailable: boolean;   // у пользователя есть email
  topics: {
    topic: StaffNotificationTopic;
    inApp: boolean;
    email: boolean | null;   // null - у темы нет письма
  }[];                       // только доступные темы, в порядке enum
};
```

Доступность считается по определениям: тема есть, если хотя бы одно её определение может дойти до человека при
каком-нибудь `scope` - по праву (`byAccess`: `SMS_SERVICE` с `location.settings` write, `LOW_STOCK` с `inventory`
read), «Мои записи» или «Все записи филиала» при `booking` read (`SMS_FAILED` есть только у тех, кто может выбрать
`ALL`). Флагов `canManageSms`, `canSeeInventory` больше нет. Фронт может прятать `SMS_FAILED` при `scope = OWN`.

`PUT /locations/:locationId/staff-notification-settings` - тело
`{ scope: StaffNotificationScope; topics: { topic; inApp: boolean; email: boolean | null }[] }`, ответ -
`StaffNotificationSettingsDto`.

- `topics` - любое подмножество тем, без повторов (повтор - 400, валидация DTO).
- Не переданные и недоступные темы сохраняют прежние значения (или умолчание - включены).
- `email` у темы без письма и `email: null` не меняют сохранённое значение.
- `scope = ALL` без `booking` read - 400 `STAFF_NOTIFICATION_SCOPE_FORBIDDEN`.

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

## Письма

Письмо вида задаёт определение (`emails/`): `staffBookingEmail(variant)` для записей, отзывов и `SMS_FAILED`,
`staffSmsServiceEmail`, `staffLowStockEmail`. Имя клиента коротко («Анна К.»), без телефона; филиал назван, если у
человека доступ к записям больше чем в одном филиале. Варианты письма о записи - `StaffBookingEvent`
(`CREATED_ONLINE`, `REQUESTED`, `RESCHEDULED_BY_CLIENT`, `CANCELLED_BY_CLIENT`, `CONFIRMED_BY_CLIENT`, `CREATED`,
`CHANGED`, `CANCELLED`, `UNASSIGNED`, `REVIEW`, `SMS_FAILED`). Письмо уходит в той же транзакции, что `deliveredAt`
и `emailedAt`.

## Коды ошибок

- `STAFF_NOTIFICATION_NOT_FOUND` (404)
- `STAFF_NOTIFICATION_SCOPE_FORBIDDEN` (400)

## Фронт

- `entities/staff-notification`: API, ключи (`staffNotificationKeys.list(locationId)`, `.unread()`,
  `.settings(locationId)`), хуки ленты (бесконечная), непрочитанного (опрос 30 с и при возврате на вкладку),
  прочитать, прочитать все, настройки.
- На каждый `kind`: текст, иконка, цвет из `data`. На каждый `link.type`: маршрут из `paths`
  (`BOOKING` - `paths.app.locationRoot(locationId).booking(bookingId)`, `REVIEWS` - отзывы филиала,
  `INVENTORY_LOW_STOCK` - склад с фильтром «Мало», `SMS_CONNECTION` - `paths.app.locationRoot(locationId).notifications`).
  Запись не найдена - тост «Запись удалена».
- Колокольчик активного филиала показывает `total`, точка и число на переключателе филиалов - `count`.
- Форма «Мои» строится по `topics` из ответа; колонка «Email» у темы с `email: null` пустая.
