# Уведомления клиентам: контракт

Статус: реализуется с 2026-12-02. Решения: [решения](./client-notifications-decisions.md), [план](./client-notifications-plan.md).
Макет: Figma, страница CRM, секция «Уведомления» (`1445:712`). Ответы - в `BaseResponseDto`, даты - UTC ISO.

## Модули

- `src/shared/sms` - адаптеры сервисов. `SmsProvider` остаётся для кода подтверждения на ключах платформы.
  Для подключений салонов - `SmsGateway` и фабрика `createSmsGateway(provider, credentials)`.
- `src/modules/sms-connection` - каталог сервисов, подключение филиала, тестовая SMS, шифрование секрета.
- `src/modules/client-notifications` - настройки, тексты, напоминания, ночь, очередь и журнал `SmsMessage`,
  опрос статусов.
- `src/modules/bookings` - публикует события записи (`bookings/events/booking.events.ts`); письма и SMS клиенту о записи
  ставит подписчик `BookingEventsSubscriber` в `client-notifications` (с 2026-12-04). Отметка «Предупреждён».

## Связи модулей

`SmsConnectionModule` экспортирует `SmsConnectionFacade`:
- `active(locationId): Promise<{ gateway: SmsGateway; provider: SmsProviderKind; sender: string | null; status: SmsConnectionStatus } | null>`
- `markAuthFailed(locationId): Promise<void>`
- `view(locationId): Promise<SmsConnectionDto | null>` - с балансом, для `GET client-notifications`.
- `hasActive(locationId): Promise<boolean>`

`ClientNotificationsModule` (импортирует `SmsConnectionModule`) экспортирует `ClientNotificationsFacade`:
- `pendingNotice(booking)`, `pendingNotices(bookings)`: the notice of a staff change still waiting (`BookingClientNotice.dueAt` against what the client knows).
- `knownBooking(bookingId)`: what the client knows of the booking, read before a write.
- `expectedNotice(known, booking, at)`: the notice a staff write leaves, for its answer; nothing is written.
- `smsSummary(bookingIds: string[]): Promise<Map<string, { problem: boolean; recent: BookingSmsDto[] }>>`
- При доставке напоминания шлёт событие `sms.reminder.delivered` (`{ bookingId, deliveredAt }`) через `EventEmitter2`;
  `bookings` ставит отметку, если её нет.
- `SmsBooking` (`interfaces/sms-booking.interface.ts`): `id, locationId, status, startAt, createdAt, clientPhone,
  clientFirstName, clientLastName, staffNames: string[]`.
- Окно уведомления о действии сотрудника целиком в `client-notifications` (Ф4, docs/refactoring-plan.md, D11).

`bookings` импортирует `ClientNotificationsModule`. Тестовая SMS и журнал живут в `client-notifications`.

## Данные (миграция `20261202120000_client_notifications`)

```prisma
enum SmsProviderKind { ROCKET_SMS SMS_ASSISTENT }
enum SmsConnectionStatus { ACTIVE AUTH_FAILED }
enum SmsMessageKind { SELF_BOOKED SELF_RESCHEDULED REQUEST_CONFIRMED STAFF_CREATED STAFF_RESCHEDULED STAFF_CANCELLED REMINDER TEST }
enum SmsMessageStatus { QUEUED SENT DELIVERED NOT_DELIVERED FAILED UNKNOWN CANCELLED }
enum SmsReminderKind { DAYS_AT_TIME HOURS_BEFORE }

model SmsConnection {
  id           String              @id @default(uuid())
  locationId   String              @unique
  provider     SmsProviderKind
  login        String              @db.VarChar(100)
  secret       String              @db.VarChar(500)  // AES-256-GCM: base64(iv|tag|data), ключ SMS_CREDENTIALS_KEY
  sender       String?             @db.VarChar(25)   // null - имени ещё нет, отправка не идёт
  status       SmsConnectionStatus @default(ACTIVE)
  checkedAt    DateTime
  connectedById String?
  createdAt    DateTime            @default(now())
  updatedAt    DateTime            @updatedAt
}

model LocationClientNotifications {
  locationId              String  @id
  emailStaffCreated       Boolean @default(true)
  emailStaffRescheduled   Boolean @default(true)
  emailStaffCancelled     Boolean @default(true)
  smsSelfBooked           Boolean @default(false)
  smsSelfRescheduled      Boolean @default(false)
  smsRequestConfirmed     Boolean @default(false)
  smsStaffCreated         Boolean @default(false)
  smsStaffRescheduled     Boolean @default(false)
  smsStaffCancelled       Boolean @default(false)
  // Текст SMS: null - текст по умолчанию.
  textSelfBooked          String? @db.VarChar(300)
  textSelfRescheduled     String? @db.VarChar(300)
  textRequestConfirmed    String? @db.VarChar(300)
  textStaffCreated        String? @db.VarChar(300)
  textStaffRescheduled    String? @db.VarChar(300)
  textStaffCancelled      String? @db.VarChar(300)
  textReminder            String? @db.VarChar(300)
  updatedAt               DateTime @updatedAt
}

model LocationSmsReminder {
  id         String          @id @default(uuid())
  locationId String
  position   Int             // 1..3, порядок на экране
  enabled    Boolean         @default(false)
  kind       SmsReminderKind
  days       Int?            // DAYS_AT_TIME: 1..3
  time       String?         @db.VarChar(5) // DAYS_AT_TIME: "HH:MM", время филиала, шаг 30 минут
  hours      Int?            // HOURS_BEFORE: 1, 2, 3, 6, 12
  @@unique([locationId, position])
}

model SmsMessage {
  id                String           @id @default(uuid())
  locationId        String
  bookingId         String?          // null у TEST
  phone             String           @db.VarChar(30)
  clientName        String?          @db.VarChar(201)
  kind              SmsMessageKind
  reminderKey       String?          @db.VarChar(64) // REMINDER: "<startAt ISO>|<sendAt ISO>"
  text              String           @db.VarChar(1000)
  segments          Int
  provider          SmsProviderKind
  sender            String?          @db.VarChar(25)
  providerMessageId String?          @db.VarChar(64)
  status            SmsMessageStatus
  errorCode         String?          @db.VarChar(50)  // код сервиса или наш (AUTH_FAILED, NO_SENDER)
  sendAt            DateTime         // когда отправлять (уже с учётом ночи)
  sentAt            DateTime?
  finishedAt        DateTime?        // окончательный статус
  jobId             String?
  createdAt         DateTime         @default(now())
  @@unique([bookingId, reminderKey])
  @@index([locationId, createdAt])
  @@index([status, sendAt])
  @@index([bookingId, createdAt])
}

// Booking
clientWarnedAt   DateTime?
clientWarnedById String?   // null при отметке доставленным напоминанием
// ClientNoticeType: + CANCELLED (с Ф4 - BookingClientNoticeType в таблице BookingClientNotice)
// Удаляются: Booking.reminderDueAt, Booking.reminderSentAt, Location.notifyClientOnStaffChanges
```

Миграция переносит `Location.notifyClientOnStaffChanges` в `emailStaffCreated` и `emailStaffRescheduled` новой строки
`LocationClientNotifications` каждого филиала; `emailStaffCancelled = true`. Напоминания при подключении первого
сервиса: позиция 1 - `DAYS_AT_TIME`, 1 день, `12:00`; позиция 2 - `HOURS_BEFORE`, 1 час; обе выключены.
`SmsMessage` старше 12 месяцев удаляется ежедневным cron.

## Тексты

Переменные в хранимом тексте: `{salon}` (название бренда), `{date}` (`ДД.ММ`), `{time}` (`ЧЧ:ММ`), `{clientName}`
(имя клиента), `{staff}` (мастера через запятую), `{address}` (город и адрес филиала), `{locationPhone}`. Время и
дата - по зоне филиала, у переноса - новые.

По умолчанию (`src/modules/client-notifications/constants/sms-default-texts.ts`):

| Kind | Текст |
|---|---|
| SELF_BOOKED, STAFF_CREATED | `{salon}: вы записаны на {date} в {time}` |
| SELF_RESCHEDULED, STAFF_RESCHEDULED | `{salon}: запись перенесена на {date} в {time}` |
| REQUEST_CONFIRMED | `{salon}: запись на {date} в {time} подтверждена` |
| STAFF_CANCELLED | `{salon}: запись на {date} в {time} отменена` |
| REMINDER | `{salon}: ждём вас {date} в {time}` |

Длина (`rules/sms-length.rules.ts`, общая для сервера и копии на фронтенде):
- Подстановка худшего случая: `{salon}` и `{address}`, `{locationPhone}` - фактические значения, `{staff}` - самое
  длинное имя активного мастера филиала, `{clientName}` - 20 знаков, `{date}` 5, `{time}` 5.
- GSM-7 (только латиница и знаки GSM): 160 на одну SMS, 153 на часть. Иначе UCS-2: 70 и 67.
- Сохранение: худший случай больше 134 знаков (UCS-2) или 306 (GSM-7) - `SMS_TEXT_TOO_LONG`. Неизвестная переменная -
  `SMS_TEXT_UNKNOWN_VARIABLE`. Пустой текст - `SMS_TEXT_EMPTY`.

## Ночь

`rules/sms-night.rules.ts`, чистые функции, время филиала:
- `isNight(t)`: 21:00 <= t или t < 9:00.
- `reminderSendAt(due)`: `due` ночью - ближайшие 20:30 не позже `due`; иначе `due`.
- `eventSendAt(at)`: `at` ночью - ближайшие 9:00 после `at`; иначе `at`.
- Напоминание пропускается, если `reminderSendAt(due) < booking.createdAt` или визит уже начался.
- Сообщение о записи пропускается, если в момент отправки визит уже начался.

## Отправка

### События записи (с 2026-12-04)

Подписчик `BookingEventsSubscriber` (очередь `client-notifications.events`). Текст - по записи в момент обработки;
удалённая запись, удалённый филиал или начавшийся визит - ничего.

| Событие | Условие | Письмо | SMS |
|---|---|---|---|
| `booking.created` | actor `CLIENT`, статус записи всё ещё `data.status` | `PENDING` - «ждёт подтверждения», `CONFIRMED` - «вы записаны» | `SELF_BOOKED` (только `CONFIRMED`) |
| `booking.rescheduled` | actor `CLIENT`, запись `PENDING`/`CONFIRMED`, время не равно `before.startAt` | `RESCHEDULED`: прежнее время `before.startAt`, цена от `previousServicesTotal` | `SELF_RESCHEDULED` |
| `booking.confirmed` | actor не `CLIENT`, `before.status = PENDING`, запись `CONFIRMED` | `CONFIRMED` | `REQUEST_CONFIRMED` |
| `booking.restored`, `booking.status-changed` (`to = CONFIRMED`, `from` не `PENDING`) | actor не `CLIENT`, запись `CONFIRMED` | `CONFIRMED` | нет |
| `client-notifications.booking-notice-due` (отложенное, только с текущим `sendAt` уведомления) | `CREATED`/`RESCHEDULED`: `notifyClient`, запись `PENDING`/`CONFIRMED`, для переноса время не равно `fromStartAt`; `CANCELLED`: запись `CANCELLED` | по `emailStaffCreated` / `emailStaffRescheduled` / `emailStaffCancelled` | `STAFF_CREATED` / `STAFF_RESCHEDULED` / `STAFF_CANCELLED` |
| `booking.review-request-due` | запись `COMPLETED`, отзывы филиала включены, отзыва нет | review-request | `REVIEW_REQUEST` |

- Письмо - только при email клиента; SMS - по своим условиям ниже (настройка, подключение, телефон, ночь).
- Повтор события ничего не шлёт второй раз: отметка `DomainEventInbox(eventId, consumer = 'client-notifications.events')`
  (`INSERT ... ON CONFLICT DO NOTHING`, `DomainEventInbox.claim`), письмо и SMS - одна транзакция. Отметки хранятся 30 дней.
- Окончательно не ушедшая SMS (`FAILED` не из-за подключения, `NOT_DELIVERED`) публикует `sms.message-failed`
  в транзакции, которая ставит статус. Тестовая SMS - нет.


- **Самостоятельные события** (`SELF_BOOKED` при создании подтверждённой онлайн-записи, `SELF_RESCHEDULED` при переносе
  клиентом, `REQUEST_CONFIRMED` при подтверждении заявки салоном): `SmsMessage` при обработке события записи,
  `sendAt = eventSendAt(now)`. Заявка (`PENDING`) SMS не получает.
- **Действия сотрудника** (`STAFF_CREATED`, `STAFF_RESCHEDULED`, `STAFF_CANCELLED`): одно ожидающее уведомление на
  запись (`BookingClientNotice`, 2 минуты, склейка серии) общее для письма и SMS. `BookingNoticeScheduler` ведёт его по
  событиям записи: `sendAt = eventSendAt(occurredAt + 2 мин)`, для клиента с чатом в боте салона - через 2 минуты и
  ночью; «было» - от того, что клиент знает. Отмена сотрудником
  ставит `CANCELLED`. Каждый новый `sendAt` публикует отложенное `client-notifications.booking-notice-due`
  (`deliverAt`); `BookingNoticeSender` отправляет только событие с текущим `sendAt` и решает по
  текущему состоянию: письмо - по `email*` и наличию email; сообщение - одно, бот салона по `telegram*` или SMS по
  `sms*`, подключению и телефону (раздел «Telegram-бот салона»). Отменённая
  после создания запись в одной серии - ничего.
- **Напоминания**: на запись одна строка `BookingReminder` - следующее напоминание впереди (`sendAt`, `reminderKey`).
  `BookingReminderScheduler` пересчитывает её по каждому событию записи, `BookingReminderService.resyncLocation` - после
  правки настроек. Момент, прошедший до того, как строка появилась (визит перенесли ближе, филиал добавил напоминание),
  не навёрстывается. В `sendAt` приходит отложенное `client-notifications.booking-reminder-due`, и
  `BookingReminderSender` шлёт: бот салона, если клиент там, иначе SMS. SMS не подключены - ещё раз через 15 минут, до
  начала визита. `due` = `startAt - hours` или «за N дней в ЧЧ:ММ» по зоне филиала, ночью - по правилу выше. Несколько
  напоминаний с одинаковым `sendAt` - одно сообщение (первая позиция). Получают `PENDING` и `CONFIRMED`.
- `SmsMessage` создаётся со статусом `QUEUED` и заданием pg-boss `sms-send` (`startAfter = sendAt`). Обработчик:
  подключение не `ACTIVE` или нет имени - `FAILED` с `errorCode` `AUTH_FAILED` / `NO_SENDER`; визит уже начался или
  запись изменилась - строка удаляется; иначе `send`. `SENT` - `providerMessageId`; отказ - `FAILED` с кодом; неясно - `UNKNOWN` без повтора.
  Ошибка сети до отправки - повтор до 3 раз через 1 минуту. Отказ входа - подключение `AUTH_FAILED`.
- Без `SMS_CREDENTIALS_KEY` модуль не стартует. При `CLIENT_NOTIFICATIONS_ENABLED=false` текст пишется в лог,
  статус `SENT`, `providerMessageId = null`.
- **Статусы**: cron раз в минуту для `SENT` с `providerMessageId`, `sentAt` не старше 48 часов, пачками по 50.
  `DELIVERED` / `NOT_DELIVERED` (RocketSMS `FAILED`; SMS-Assistent `Expired`, `Rejected`, `Unknown`, `Failed`) -
  `finishedAt`. Старше 48 часов без ответа - остаётся `SENT`. Доставленное `REMINDER` ставит
  `Booking.clientWarnedAt = deliveredAt`, `clientWarnedById = null`, если отметки нет.

## SMS-сервисы

```ts
interface SmsGateway {
  check(): Promise<{ ok: true; senders: SmsSenderDto[] } | { ok: false; error: SmsErrorCode }>;
  send(m: { phone: string; text: string; sender: string }): Promise<SmsSendResult>; // никогда не бросает
  statuses(ids: string[]): Promise<Map<string, 'SENT' | 'DELIVERED' | 'NOT_DELIVERED'>>;
  balance(): Promise<{ sms: number | null; money: string | null }>;
}
```
- RocketSMS: `username`, `password` (MD5), `https://api.rocketsms.by/simple`: `send`, `status?id=`, `balance`
  (`credits` - SMS, `balance` - деньги), `senders` (`verified` - годно). Вход не удался - ответ `error` у `balance`.
- SMS-Assistent: `https://userarea.sms-assistent.by/api/v1`: `send_sms/plain`, `statuses/plain`, `credits/plain`
  (`sms: null`: единица не описана), JSON `get_senders` (все годны). Коды: `-2` вход, `-1` нет денег, `-4` номер,
  `-5`/`-17` имя, `-27` аккаунт заблокирован.
- Наши коды `SmsErrorCode`: `AUTH_FAILED`, `NO_MONEY`, `BAD_PHONE`, `BAD_SENDER`, `BLOCKED`, `UNAVAILABLE`, `OTHER`.

## Эндпоинты

Права: всё - `Write(LOCATION_SETTINGS)` (у этого права нет чтения; по умолчанию - владелец). Журнал с телефонами клиентов - тот же круг.

| Метод | Путь | Тело | Ответ |
|---|---|---|---|
| GET | `/sms-providers` | - | `SmsProviderInfoDto[]` |
| GET | `/locations/:id/client-notifications` | - | `ClientNotificationsDto` |
| PUT | `/locations/:id/client-notifications` | `UpdateClientNotificationsDto` | `ClientNotificationsDto` |
| POST | `/locations/:id/sms-connection/check` | `{ provider, login, secret }` | `{ senders: SmsSenderDto[] }` |
| PUT | `/locations/:id/sms-connection` | `{ provider, login, secret?, sender: string \| null }` | `SmsConnectionDto` |
| DELETE | `/locations/:id/sms-connection` | - | 204 |
| POST | `/locations/:id/sms-connection/test` | `{ phone }` | `SmsMessageDto` |
| GET | `/locations/:id/sms-messages` | query `from, to, kind?, status?, search?, page, limit` | `{ items: SmsMessageDto[], total }` |
| PUT | `/locations/:id/bookings/:bookingId/client-warned` | `{ warned: boolean }` | `{ clientWarnedAt, clientWarnedBy }` |

- `check` не сохраняет ничего; ошибки `SMS_AUTH_FAILED` (400), `SMS_PROVIDER_UNAVAILABLE` (502).
- `PUT sms-connection` проверяет вход снова и заменяет подключение в одной транзакции. `secret` можно не передавать
  только при том же сервисе и логине (смена имени отправителя). `sender` должен быть в списке годных, иначе
  `SMS_SENDER_NOT_AVAILABLE`.
- `test`: не больше 5 в час на филиал (`SMS_TEST_LIMIT`), нужен `ACTIVE` и имя (`SMS_NOT_READY`). Ночью тоже.
- `client-warned`: право менять запись (`Write(BOOKING)` или `Write(BOOKING_OWN)` своей). Снять SMS-отметку можно.

```ts
SmsProviderInfoDto { provider: SmsProviderKind; name: string; cabinetUrl: string;
  loginLabel: string; secretLabel: string; hint: string; secretVisible: boolean }  // RocketSMS: хеш виден
SmsSenderDto { name: string; ready: boolean }    // ready=false: ждёт регистрации, выбрать нельзя
SmsConnectionDto { provider; login; sender: string | null; status: SmsConnectionStatus; checkedAt;
  balance: { sms: number | null; money: string | null } | null }  // null: сервис не ответил
ClientNotificationsDto {
  connection: SmsConnectionDto | null
  clientBot: { sendsNow: boolean } | null   // бот салона в Telegram; null: не открыт клиентам; false: на паузе или не работает
  email: { staffCreated; staffRescheduled; staffCancelled }
  sms: Record<'selfBooked'|'selfRescheduled'|'requestConfirmed'|'staffCreated'|'staffRescheduled'|'staffCancelled',
    { enabled: boolean; telegram: boolean | null; text: string; isDefault: boolean }>  // telegram=null: переключателя нет
  reminders: { id; position; enabled; telegram: boolean; kind; days: number | null; time: string | null; hours: number | null }[]
  reminderText: { text: string; isDefault: boolean }
  defaults: Record<SmsMessageKind без TEST, string>    // для «Вернуть исходный»
  lengthContext: { salon: string; address: string | null; locationPhone: string | null; longestStaff: string;
    clientNameReserve: 20; maxUcs2: 134; maxGsm: 306 }
}
UpdateClientNotificationsDto { email; sms: Record<..., { enabled; telegram?: boolean; text: string | null }>;   // null - по умолчанию
  reminders: { enabled; telegram?: boolean; kind; days?; time?; hours? }[] (0..3, позиции по порядку); reminderText: string | null }
SmsMessageDto { id; kind; status; errorCode; phone; clientName; bookingId; bookingStartAt: string | null;
  text; segments; provider; sendAt; sentAt; finishedAt; createdAt }
```

- `PUT client-notifications` без подключения: SMS-переключатели можно сохранить, они не действуют. Напоминания:
  одинаковые (тот же вид и значения) - `SMS_REMINDER_DUPLICATE`.
- Записи в ответах получают поля:
  - `CalendarEventItemDto`: `clientPhone: string | null` (только при праве на запись), `clientWarned: 'STAFF' | 'SMS' | null`,
    `smsProblem: boolean` - последняя SMS записи `FAILED`, `NOT_DELIVERED` или `UNKNOWN`.
  - `BookingResponseDto`: `clientWarnedAt`, `clientWarned`, `sms: { kind; status; sentAt; finishedAt }[]` (последние 5).
- Удаляется `notifyClientOnStaffChanges` из DTO филиала.

## Коды ошибок

`SMS_AUTH_FAILED`, `SMS_PROVIDER_UNAVAILABLE`, `SMS_SENDER_NOT_AVAILABLE`, `SMS_NOT_READY`, `SMS_TEST_LIMIT`,
`SMS_TEXT_TOO_LONG`, `SMS_TEXT_UNKNOWN_VARIABLE`, `SMS_TEXT_EMPTY`, `SMS_REMINDER_DUPLICATE`.

## Изменения 2026-12-02 (вторая итерация, главнее текста выше)

Статус записи: один смысл подтверждения - «салон и клиент договорились». Решения:
[client-notifications-decisions.md](./client-notifications-decisions.md), раздел «Статусы записи».

- **Отметки «Предупреждён» нет.** Удаляются `Booking.clientWarnedAt`, `clientWarnedById`, `PUT .../client-warned`,
  `ClientWarnedBy`, поля `clientWarned` в ответах, событие `sms.reminder.delivered` и его обработчик.
- **`SmsMessageStatus.CANCELLED` нет.** SMS, которая больше не нужна (визит начался, запись отменили до отправки, ночное
  сообщение устарело), удаляется из таблицы. В журнале только отправленные и ждущие отправки.
- **`Location.isBookingConfirmationRequired` по умолчанию `true`** (новые филиалы). В интерфейсе: «Подтверждать
  онлайн-записи вручную».
- **Напоминания** уходят записям `PENDING` и `CONFIRMED` (раньше только `CONFIRMED`).
- **Короткая ссылка** - таблица `BookingShortLink { code (7 знаков [0-9A-Za-z], PK), bookingId (unique), createdAt }`,
  владелец - `client-notifications`. Код создаётся при первой SMS с `{link}` и не меняется.
  - Переменная текста `{link}` = `<host DOMAIN>/v/<code>` без `https://` (`klendo.by/v/Ab3dE7k`). В подсчёте длины -
    фактическая длина (`lengthContext.link`, строка-образец той же длины). Подпись в редакторе - «Ссылка».
  - Напоминание по умолчанию: `{salon}: ждём вас {date} в {time} {link}`.
  - `ClientNotificationsFacade.resolveShortLink(code): Promise<string | null>` - `bookingId`.
- **Публичные эндпоинты** (`bookings`, без входа, `@StrictRateLimit`):
  - `GET /public/booking-links/:code` - `{ token }` (новый токен управления записью) или 404 `BOOKING_LINK_NOT_FOUND`.
    Ссылка удалённой записи - 404.
  - Клиент по ссылке только переносит и отменяет. Подтверждения клиентом нет (решено 2026-12-11): запись подтверждает
    только сотрудник.
- Фронтенд: маршрут `/v/[code]` получает токен и переходит на `/booking/manage#token=...`; на странице управления
  кнопки «Перенести» и «Отменить запись».
- `CalendarEventItemDto`: остаются `clientPhone` и `smsProblem`; `clientWarned` удаляется.

## Просьба об отзыве по SMS (2026-12-02, миграция `20261202150000_review_request_sms`)

План и решения: [review-requests-plan.md](./review-requests-plan.md).

- Данные: `SmsMessageKind.REVIEW_REQUEST` (перед `TEST`), `LocationClientNotifications.smsReviewRequest Boolean @default(false)`,
  `textReviewRequest String? @db.VarChar(300)`.
- Текст по умолчанию `REVIEW_REQUEST`: `{salon}: спасибо за визит! Оцените его: {link}` (одна SMS при названии до 18 знаков).
  `{date}`, `{time}`, `{staff}` - начало и мастера визита.
- Строка `reviewRequest` - последняя в `SMS_EVENT_SETTINGS`: `ClientNotificationsDto.sms.reviewRequest`,
  `UpdateClientNotificationsDto.sms.reviewRequest` (обязательна, как остальные строки, ошибки текста с
  `field: "sms.reviewRequest"`), `defaults.REVIEW_REQUEST`.
- `ClientNotificationsDto.reviewsEnabled: boolean` - «Собирать отзывы» филиала. `false`: строка неактивна, ничего не уходит;
  переключатель всё равно сохраняется.
- Отправка - cron `BookingCronService.sendReviewRequests` (раз в час, визиты, закончившиеся от 2 часов до 7 дней назад,
  `COMPLETED`, не удалены, отзывы филиала включены, отзыва нет). Кандидаты - с email или телефоном. С отметкой
  `reviewRequestSentAt` (один раз на запись) публикует `booking.review-request-due`; подписчик проверяет условия
  снова: письмо - если есть email; SMS, если `smsReviewRequest`, подключение `ACTIVE`
  с именем и есть телефон. `sendAt = eventSendAt(now)`: ночью ждёт 9:00. `{link}` - короткая ссылка записи.
- Доставка: ждущая `REVIEW_REQUEST` уходит, если запись всё ещё `COMPLETED`, отзывы филиала включены и отзыва нет;
  иначе удаляется. Новое событие записи её не удаляет (`deleteWaitingEvents` её пропускает).
- `GET /locations/:locationId/bookings/:id` (`BookingDetailsResponseDto`) получает
  ```ts
  reviewRequest: {
    linkExpiresAt: string;                               // доступ клиента: 14 дней после окончания визита
    email: { status: EmailStatus; at: string } | null;   // последнее письмо review-request; at = sentAt ?? queuedAt
    sms: { status: SmsMessageStatus; at: string } | null; // последняя SMS REVIEW_REQUEST; at = sentAt ?? sendAt
  } | null
  ```
  `null`: отзывы филиала выключены, запись не `COMPLETED` или удалена, отзыв уже есть, доступ клиента истёк.
  Только в карточке записи, не в списках.
- `POST /locations/:locationId/bookings/:id/client-token` (`ClientLinkResponseDto`) получает `shortUrl: string` -
  короткая ссылка записи со схемой (`https://klendo.by/v/Ab3dE7k`) для QR-кода и мессенджеров, в SMS `{link}` та же без схемы; создаётся при первом запросе.
  Ответ публичного создания записи (`PublicBookingCreatedResponseDto`) её не получает.
- Фасады: `ClientNotificationsFacade.latestReviewRequestSms(bookingId)`, `shortLink(bookingId)`;
  `NotificationsService.latestReviewRequest(bookingId)`. `ClientNotificationsModule` импортирует `ReviewsModule`
  (проверка отзыва при доставке).

## Подарочные сертификаты (2026-12-03)

Подробности: [loyalty-stage1-api.md](./loyalty-stage1-api.md), раздел 9.

- `SmsMessageKind` += `CERTIFICATE_LINK`, `CERTIFICATE_REDEEMED`, `CERTIFICATE_EXPIRING`.
- `ClientNotificationsDto.sms` и `UpdateClientNotificationsDto.sms` получают `certificateRedeemed`, `certificateExpiring`
  (по умолчанию выключены); `email` получает `certificateRedeemed`, `certificateExpiring`. SMS со ссылкой на сертификат
  уходит вручную из карточки и переключателя не имеет, её текст - `certificateLinkText` (`{ text, isDefault }` в ответе,
  `string | null` в обновлении). Нет подключения SMS при отправке - `SMS_NOT_CONNECTED`.
- Переменные текстов сертификата: `{salon}`, `{amount}`, `{balance}`, `{validUntil}`, `{code}`, `{link}`. Длина - теми же
  правилами (UCS-2 до 134, GSM-7 до 306), в худшем случае подставляются наибольший номинал, полная дата и реальная ссылка.

## Групповые занятия (2026-12-20, миграции `20261220150000_group_notice_enums`, `20261220150100_group_notices`)

План: [companies-groups-tech.md](./companies-groups-tech.md), 8.3.

### О записи на одно занятие

Запись участника - обычная запись: создание, перенос и отмену сообщает `BookingNoticeSender` через 2 минуты.
Добавлено:

| Что изменилось | `BookingClientNoticeType` | Письмо (`booking-status-changed`) | SMS |
|---|---|---|---|
| занятие ведёт другой человек, время то же | `STAFF_CHANGED` | вариант `STAFF_CHANGED`, по `emailStaffRescheduled` | `SESSION_STAFF_CHANGED` |
| занятие отменили со всеми записями (`booking.sessionCancelled`) | `CANCELLED` | вариант `SESSION_CANCELLED`, по `emailStaffCancelled` | `SESSION_CANCELLED` |

- Кого клиент знает ведущим, хранит `BookingClientNotice.knownStaffIds`. Null (строка до миграции) - замену не
  сообщаем. У записи без занятия смена мастера, как и раньше, молчит.
- Новое время и новый тренер вместе - одно сообщение о переносе.

### О серии

События записей с `origin = SERIES` или `SERIES_MEMBER` сами ничего не шлют: `BookingNoticeScheduler` только
запоминает, что клиент знает. Вместо них `GroupSeriesNoticeSender` (очередь `CLIENT_SERIES_NOTICES_QUEUE`) шлёт одно
сообщение на клиента.

| Событие | Кому | SMS | Письмо (`group-series`) |
|---|---|---|---|
| `group-series.enrolled` | клиенту, если `notifyClient` | `SERIES_ENROLLED` | по `emailStaffCreated` |
| `group-series.changed` | у кого есть будущая запись серии с `notifyClient` | `SERIES_CHANGED` | по `emailStaffRescheduled` |
| `group-series.ended` | всем, у кого отменили записи | `SERIES_ENDED` | по `emailStaffCancelled` |
| `group-series.left` | клиенту | `SERIES_LEFT` | по `emailStaffCancelled` |

- Уходит сразу, без окна в 2 минуты; ночная SMS ждёт 9:00. Текст - по серии, какая она сейчас.
- Отметка `DomainEventInbox` - на клиента; у записи в группу причина - членство (`memberId`), поэтому повторная запись
  того же членства второй раз не сообщает.

### Автозапись из листа ожидания

Когда освободилось место, система записывает первого гостя листа (`booking.created` с `origin = WAITLIST`,
`fromWaitlist`). `BookingClientNoticeType.WAITLIST_ENROLLED`: клиент не знал о записи, она `CONFIRMED`, `notifyClient`.

| Канал | Правило |
|---|---|
| SMS `WAITLIST_ENROLLED` (`waitlistEnrolled`) | по настройке, как остальные; ночная SMS ждёт 9:00, визит до 9:00 ночью не шлётся |
| Письмо `booking-status-changed`, вариант `WAITLIST_ENROLLED` | только если SMS не ушла (выключена, нет подключения или телефона); без своего переключателя, при email клиента |
| Ни SMS, ни письма | остаётся страница гостя по ссылке листа |

- Окна отмены в 2 минуты нет: систему отменить нельзя, занятие скоро. Сообщение уходит сразу.
- Запись из листа в статусе `PENDING` (телефон не подтверждён или филиал подтверждает записи) получает обычное
  сообщение о создании (`CREATED`), не это.
- Запись гостя сотрудником «вне очереди» (`POST .../waitlist/:entryId/enroll`) - обычная запись сотрудником
  (`STAFF_CREATED`), без этого типа.

### Настройки и тексты

`ClientNotificationsDto.sms` и обновление получают `sessionStaffChanged`, `sessionCancelled`, `waitlistEnrolled`,
`seriesEnrolled`, `seriesChanged`, `seriesEnded`, `seriesLeft` (по умолчанию выключены, как остальные SMS о записи).

| Kind | Текст по умолчанию |
|---|---|
| SESSION_STAFF_CHANGED | `{salon}: занятие «{service}» {date} в {time} проведёт {staff}. Ждём вас!` |
| SESSION_CANCELLED | `{salon}: извините, занятие «{service}» {date} в {time} отменено. {reason}` |
| WAITLIST_ENROLLED | `{salon}: место освободилось, вы записаны на «{service}» {date} в {time}. Отменить: {link}` |
| SERIES_ENROLLED | `{salon}: вы записаны на «{service}» {days} в {time}, с {date}` |
| SERIES_CHANGED | `{salon}: «{service}» теперь {days} в {time}, с {date}. Ведёт {staff}` |
| SERIES_ENDED | `{salon}: с {date} нет занятий «{service}». {reason} Запись: {link}` |
| SERIES_LEFT | `{salon}: с {date} вы больше не записаны на «{service}». Записаться снова: {link}` |

- Тексты о занятии знают переменные записи и ещё `{service}`, `{reason}`; у `WAITLIST_ENROLLED` есть `{link}` (страница записи, где гость может отменить). Тексты о серии: `{salon}`, `{service}`,
  `{days}` («по четвергам», «вт, чт», «каждый день»), `{time}`, `{date}` («17.12» или «17.12 по 04.03»), `{staff}`,
  `{reason}`, `{link}` (страница онлайн-записи).
- Пустая причина и пустая ссылка пропадают вместе со словами, которые к ним ведут.

## Telegram-бот салона (2026-12-25)

Сообщение о визите уходит **одним** каналом: в бота салона, если клиент там есть и событие включено для Telegram, иначе
по SMS по правилам выше. Письмо живёт само по себе.

- **Выбор** - `BookingMessengerService.queueEvent` в транзакции события, под локом записи. Чат ищет
  `ClientBotChats.findForNews`: по телефону записи, по клиенту, по открытой записи. Ответ на заявку (подтверждена, не
  принята, занятие отменено до ответа) в боте уходит всегда, переключателя у него нет.
- **Текст** строится перед самой отправкой из записи, какая она сейчас (`telegram/builders`). Время визита другое или
  статус уже не тот - сообщение не уходит. Виды сообщений - `BookingMessageKind`, правила видов -
  `VISIT_MESSAGE_RULES`.
- **Напоминание**: сначала бот, потом SMS. Строка `BookingReminder` есть и у записи без телефона. Отправленные ключи
  читаются из `SmsMessage` и из `ClientBotMessage`.
- **Серия**: один клиент - один канал, решается для каждого отдельно. Сообщения отправляют их задания, а не обработчик
  события: в серии бывают десятки клиентов.
- **Ночь**: если чат есть, проверка идёт через две минуты и ночью, сообщение приходит без звука. Чат пропал к моменту
  проверки - проверка переезжает на 9:00, известное клиенту не меняется.
- **Telegram не принял** (`ClientBotMessageFailed`): `BotMessageFailedSubscriber` под локом записи проверяет ту же
  правду и ставит SMS. Напоминание уходит по SMS, только если оно включено для SMS. SMS тоже невозможна - у записи
  появляется `clientNotReachedAt`; следующее доставленное сообщение её снимает. Версия записи при этом не растёт. Та же
  отметка ставится, когда SMS о записи окончательно не ушла (отказ сервиса, нет подключения), кроме просьбы об отзыве.
  Место из листа ожидания, о котором не сказали ни бот, ни SMS, - уходит письмо.
- **Запись вернули после отмены**: бот пишет «Запись снова в силе», если об отмене клиент уже знал и запись - с
  уведомлениями. SMS об этом нет, письмо уходит как раньше.
- **Действие клиента в боте** второй раз не объявляется: он видит экран бота. Запись узнаётся по каналу `BOT`, перенос -
  по `viaBot` в событии; об отмене самим клиентом сообщений нет ни из какого канала.
  Письмо уходит как раньше.

Новое в ответах: `clientNotice.channel` и `pendingNotice.channel` (`TELEGRAM`, `SMS` или `null`), `clientNotReachedAt` в
подробном ответе записи, `nextTelegramReminderAt` и `confirmationTelegram` в ответе записи гостю.

После выката один раз: `DATABASE_URL=<url> yarn booking-reminders:resync [brandId]` - напоминания включились для
Telegram, и записи, созданные раньше, получают свои строки. Повтор безопасен.
