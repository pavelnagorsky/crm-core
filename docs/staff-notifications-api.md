# Уведомления сотрудникам: контракт

Статус: контракт 2026-12-02, реализован 2026-12-03 (миграция `20261203120000_staff_notifications`), отличия от
первой версии - в разделе «Уточнения при реализации». Решения: [план](./staff-notifications-plan.md).
Макет: Figma, страница CRM, секция «Уведомления сотрудникам» (`1488:1496`). Ответы - в `BaseResponseDto`,
даты - UTC ISO.

## Модули

- `src/modules/staff-notifications` - новый модуль: настройки, лента, склейка действий коллег, доставка
  (очередь pg-boss), письма, очистка старых строк.
- `bookings`, `reviews`, `client-notifications` вызывают `StaffNotificationsFacade`.
- `BookingStaffNotificationService` и вызовы `notifyStaff` удаляются, их заменяет фасад.
  `StaffBookingNotification` и шаблон `staff-booking-event.hbs` переделываются под новые события.

## Фасад

`StaffNotificationsModule` экспортирует `StaffNotificationsFacade`. Все методы не бросают исключений
(ошибка - в лог) и не задерживают основное действие.

- `clientBookingAction(bookingId, action, details?)` - действие клиента, доставка сразу.
  `action`: `CREATED` (онлайн-запись, сразу подтверждена), `REQUESTED` (онлайн-запись «Ожидает»),
  `RESCHEDULED` (`details.previousStartAt`), `CANCELLED`, `CONFIRMED` (по ссылке).
- `staffBookingChange(bookingId, before: StaffNoticeSnapshot | null, actorUserId)` - коллега создал
  (`before = null`), изменил или отменил запись. Вызывается после сохранения с состоянием до изменения.
- `reviewCreated(reviewId)` - новый отзыв клиента (не импорт, не правка).
- `smsFailed(smsMessageId)` - сообщение клиенту о записи получило `FAILED`. Не для `TEST`.
- `smsServiceFailed(locationId, provider, error)` - SMS-сервис филиала отказывает всем сообщениям. Один раз на
  поломку, это проверяет `sms-connection` (см. «SMS-сервис не работает»).

`StaffNoticeSnapshot` (`interfaces/staff-notice-snapshot.interface.ts`):
`{ status: BookingStatus; startAt: Date; endAt: Date; staffIds: string[]; serviceIds: string[] }`. Мастера - id
сотрудников (`Staff.id`): у `bookings` под рукой они, пользователей фасад находит сам в момент вызова и хранит в
`baseline` как `staffUserIds`.

Кто вызывает:

- `clientBookingAction`: онлайн-запись (`BookingCreateFacade.createPublicBooking`), перенос клиентом
  (`BookingClientService.rescheduleByClient`), отмена клиентом и подтверждение по ссылке (`BookingLifecycleService`).
- `staffBookingChange`: запись из кабинета (`createManualBooking`), правка времени, длительности или мастеров
  (`BookingMutationService.update`), отмена сотрудником, удаление, восстановление отменённой записи сменой статуса.
  Другие смены статуса и правки цены, клиента, комментария фасад не вызывают.
- `reviewCreated`: `BookingClientService.submitReview`, когда `ReviewsFacade.submitForBooking` вернул `created`
  (это единственный путь к созданию отзыва клиентом).
- `smsFailed`: `SmsDeliveryService` (итоговый `FAILED`) и `SmsStatusCron` (оператор вернул `NOT_DELIVERED`).

## Получатели

Для события по записи:

1. «Мои записи»: пользователи, связанные с мастерами записи (`Staff.userId`). Получают и действия
   клиентов, и действия коллег.
2. «Все записи филиала»: пользователи с `booking` read в филиале и подпиской `ALL`. Получают только
   действия клиентов, подтверждение клиентом, отзывы и `SMS_FAILED`.
3. Автор действия исключается. Один человек - одно уведомление.
4. Событие отбрасывается для человека, у которого в настройках выключены оба канала этого события.
5. Права проверяются и при создании, и при доставке.

Отзыв: «Мои записи» - мастера отзыва (`Review.staffId`, иначе мастера записи), «Все записи филиала» - все.
`SMS_FAILED`: только «Все записи филиала».

## Склейка действий коллег

`staffBookingChange` для каждого затронутого пользователя (мастера до и после изменения) ищет
недоставленную строку (`userId`, `bookingId`, `deliveredAt = null`, `coalesce = true`).

- Нет строки - создаёт с `baseline` = снимок `before` (с точки зрения этого человека) и
  `deliverAt = now + 2 мин`.
- Есть строка - только сдвигает `deliverAt` на `now + 2 мин`. `baseline` не меняется.

При доставке событие считается из `baseline` и текущей записи для этого человека:

| Было (baseline) | Стало | Событие |
|---|---|---|
| нет записи или человек не мастер | человек мастер, запись активна | `BOOKING_CREATED` |
| человек мастер, активна | отменена или удалена | `BOOKING_CANCELLED` |
| человек мастер, активна | человек больше не мастер | `BOOKING_UNASSIGNED` |
| человек мастер, активна | время, длительность или услуги другие | `BOOKING_CHANGED` |
| иначе | | строка удаляется, ничего не уходит |

Смена статуса на «Подтверждена», «Завершена», «Неявка», правка цены и комментария не уведомляют.

## Данные

```prisma
enum StaffNotificationEvent {
  BOOKING_CREATED
  BOOKING_REQUESTED
  BOOKING_CHANGED
  BOOKING_CANCELLED
  BOOKING_UNASSIGNED
  BOOKING_CONFIRMED_BY_CLIENT
  REVIEW_CREATED
  SMS_FAILED
  SMS_SERVICE_FAILED
}

/// Строки настроек: событие из настроек может покрывать несколько событий ленты.
enum StaffNotificationTopic {
  NEW            // BOOKING_CREATED
  REQUESTED      // BOOKING_REQUESTED
  CHANGED        // BOOKING_CHANGED
  CANCELLED      // BOOKING_CANCELLED, BOOKING_UNASSIGNED
  CLIENT_CONFIRMED
  REVIEW
  SMS_FAILED
  SMS_SERVICE    // SMS_SERVICE_FAILED, только с location.settings write
}

enum StaffNotificationScope { ALL OWN }

model StaffNotification {
  id          String                  @id @default(uuid())
  userId      String
  locationId  String
  event       StaffNotificationEvent? // null, пока строка коллеги не доставлена
  byClient    Boolean                 @default(false)
  bookingId   String?
  reviewId    String?
  payload     Json                    // снимок для текста, см. StaffNotificationDto
  coalesce    Boolean                 @default(false)
  baseline    Json?                   // StaffNoticeSnapshot для склейки
  deliverAt   DateTime
  deliveredAt DateTime?
  readAt      DateTime?
  emailedAt   DateTime?
  createdAt   DateTime                @default(now())

  @@index([userId, locationId, deliveredAt])
  @@index([userId, bookingId])
  @@index([deliverAt])
}

model StaffNotificationSettings {
  userId     String
  locationId String
  scope      StaffNotificationScope
  inApp      StaffNotificationTopic[]
  email      StaffNotificationTopic[]
  updatedAt  DateTime @updatedAt

  @@id([userId, locationId])
}
```

Строки без внешних ключей на запись и отзыв: запись может быть удалена, уведомление живёт своё время.
Связи на `User` и `Location` с `onDelete: Cascade`.

Нет строки настроек - умолчание: `scope = ALL` при `booking` read, иначе `OWN`; все темы в обоих каналах.

## Доставка и очистка

- Очередь `staff-notification-deliver`, задача на `deliverAt` с id строки. Задача перепроверяет права,
  для склейки считает событие, ставит `event`, `payload`, `deliveredAt`; email уходит, если тема включена
  в `email` и у пользователя есть адрес, затем `emailedAt`.
- Cron раз в минуту подбирает строки с `deliverAt < now - 1 мин` и `deliveredAt = null` (очередь была
  недоступна).
- Cron раз в сутки удаляет строки с `createdAt` старше 14 дней.

## API

### Лента филиала

`GET /locations/:locationId/staff-notifications?cursor=&limit=30` -
`@Permissions([Read(Claim.BOOKING), Read(Claim.BOOKING_OWN)])`.

Только доставленные строки текущего пользователя, новые сверху (`deliveredAt desc, id desc`).
`limit` 1-50, по умолчанию 30. `cursor` - непрозрачная строка из прошлого ответа.

```ts
type StaffNotificationListDto = { items: StaffNotificationDto[]; nextCursor: string | null };

type StaffNotificationDto = {
  id: string;
  event: StaffNotificationEvent;
  byClient: boolean;            // действие клиента: «Отменена клиентом», «Перенесена клиентом»
  bookingId: string | null;     // переход по клику; для отзыва - запись отзыва; null у SMS_SERVICE_FAILED
  clientName: string | null;    // «Анна К.»: имя и первая буква фамилии
  serviceTitle: string | null;  // «Стрижка, укладка»
  staffName: string | null;     // мастера через запятую
  startAt: string | null;       // время записи после события
  endAt: string | null;
  previousStartAt: string | null; // BOOKING_CHANGED и перенос клиентом
  rating: number | null;        // REVIEW_CREATED, 1-5
  smsKind: SmsMessageKind | null; // SMS_FAILED
  smsProvider: SmsProviderKind | null; // SMS_SERVICE_FAILED
  smsError: SmsServiceError | null;    // SMS_SERVICE_FAILED: AUTH_FAILED | NO_MONEY | BLOCKED | BAD_SENDER
  deliveredAt: string;
  readAt: string | null;
};
```

Текст собирает фронт по `event`, `byClient` и полям. Время показывается по часам филиала.

### Непрочитанное

`GET /staff-notifications/unread` - `@Auth()`. Число непрочитанных доставленных уведомлений по каждому
филиалу, где у пользователя сейчас есть `booking` или `booking.own` read. Филиалы без непрочитанного
не возвращаются.

```ts
type StaffNotificationUnreadDto = { items: { locationId: string; count: number }[] };
```

### Прочитать

- `POST /locations/:locationId/staff-notifications/:id/read` - 204. Чужая или несуществующая строка -
  404 `STAFF_NOTIFICATION_NOT_FOUND`. Повтор - 204.
- `POST /locations/:locationId/staff-notifications/read-all` - тело `{ before: string }` (ISO, `deliveredAt`
  самой новой строки, которую видел пользователь), 204. Пришедшие позже не отмечаются.

Права - как у ленты.

### Настройки «Мои»

`GET /locations/:locationId/staff-notification-settings` - права как у ленты.

```ts
type StaffNotificationSettingsDto = {
  scope: StaffNotificationScope;
  canChooseScope: boolean;      // есть booking read; иначе scope всегда OWN
  canManageSms: boolean;        // есть location.settings write: получает SMS_SERVICE_FAILED
  emailAvailable: boolean;      // у пользователя есть email
  topics: { topic: StaffNotificationTopic; inApp: boolean; email: boolean }[]; // все 8, в порядке enum
};
```

`PUT /locations/:locationId/staff-notification-settings` - тело
`{ scope: StaffNotificationScope; topics: { topic; inApp; email }[] }`, ответ - `StaffNotificationSettingsDto`.

- `scope = ALL` без `booking` read - 400 `STAFF_NOTIFICATION_SCOPE_FORBIDDEN`.
- `topics` - все 8 тем без повторов, иначе 400 (валидация DTO).

Фронт показывает строку `SMS_FAILED` только при `scope = ALL`, строку `SMS_SERVICE` - только при `canManageSms`;
скрытые значения сохраняются как есть.

## SMS-сервис не работает

Событие `SMS_SERVICE_FAILED`, тема `SMS_SERVICE`. Не про запись: `bookingId`, `clientName`, `startAt` и другие
поля записи - null, `byClient = false`.

- **Когда.** Сервис отклонил отправку с `SmsErrorCode` `AUTH_FAILED`, `NO_MONEY`, `BLOCKED` или `BAD_SENDER`: это
  отказ всему аккаунту, а не одному номеру. И когда подключение становится `AUTH_FAILED`, потому что секрет не
  расшифровать (`SmsConnectionService.readable`). Не для нашего `NO_SENDER` (подключено без имени отправителя
  намеренно) и не для `UNAVAILABLE`.
- **Один раз на поломку.** `SmsConnection.failureNotifiedAt`: уведомление уходит, только если поле было null, и
  поле ставится атомарно (`updateMany ... where failureNotifiedAt = null`), поэтому параллельные задачи шлют одно.
  Поле очищается, когда сервис принял сообщение (`SENT`), и при подключении или смене сервиса (`connect`).
  Отправка без подключения или при уже `AUTH_FAILED` уведомлений не шлёт: о поломке уже сказали.
- **Без `SMS_FAILED` по каждому сообщению.** Сообщения, упавшие с этими четырьмя кодами, `AUTH_FAILED` из-за
  сломанного подключения и `NO_SENDER` уведомление `SMS_FAILED` не создают. `NOT_DELIVERED` от оператора
  (`SmsStatusCron`) - как раньше.
- **Кому.** Всем с `location.settings` write в филиале (могут починить подключение), независимо от `scope`,
  автора нет. Сразу, через ту же очередь, по каналам темы `SMS_SERVICE` (по умолчанию оба включены). Право
  проверяется и при доставке. Кандидаты - те же `bookingReaders`: человек без доступа к записям в филиале ленту
  не видит и не получает.
- **Письмо** - шаблон `staff-sms-service-failed`: тема «SMS-сервис не работает», сервис (RocketSMS,
  SMS-Assistent), причина, «SMS клиентам не уходят», кнопка на `/app/locations/:id/notifications`.
  Причины: `AUTH_FAILED` «Сервис не принимает логин или пароль», `NO_MONEY` «На балансе нет денег», `BLOCKED`
  «Аккаунт заблокирован», `BAD_SENDER` «Сервис не принимает имя отправителя».
- **Клик в ленте** ведёт в раздел «Уведомления» филиала.

## Уточнения при реализации

- `StaffNoticeSnapshot.staffIds` вместо `staffUserIds` (см. «Фасад»).
- Склейка: отменённая запись в `baseline` считается «нет записи». Восстановили отменённую запись - мастер получает
  `BOOKING_CREATED`. Удалённая запись - как отменённая (`BOOKING_CANCELLED`).
- `SMS_FAILED` уходит и на `NOT_DELIVERED` от оператора: это тоже итог «не доставлена».
- Действия клиентов, отзывы и SMS тоже идут через очередь (`deliverAt = now`), `deliveredAt` ставит задача. Письмо
  ставится в очередь писем в той же транзакции, что `deliveredAt` и `emailedAt`.
- `byClient = true` у действий клиента и у `REVIEW_CREATED`, `false` у действий коллег и `SMS_FAILED`.
- Письмо сотруднику: имя клиента коротко («Анна К.»), без телефона; филиал назван, если у человека доступ к записям
  больше чем в одном филиале. Варианты письма - `StaffBookingEvent` (`CREATED_ONLINE`, `REQUESTED`,
  `RESCHEDULED_BY_CLIENT`, `CANCELLED_BY_CLIENT`, `CONFIRMED_BY_CLIENT`, `CREATED`, `CHANGED`, `CANCELLED`,
  `UNASSIGNED`, `REVIEW`, `SMS_FAILED`).
- `GET /staff-notifications/unread` берёт филиалы из прав в токене.
- Неверный `cursor` - 400. `read-all`: `before` - ISO 8601, иначе 400 (валидация DTO).
- Индексы сверх схемы выше: `StaffNotification(createdAt)` для очистки, `StaffNotificationSettings(locationId)`.
- Тема выключена в колонке «В кабинете», а Email включён: задача доставки отправляет только письмо и удаляет строку, в ленте и счётчике такого уведомления нет.
- Получатели «Все записи филиала» - участники филиала и бренда (кроме роли `STAFF` бренда) с `booking` read:
  `AccessService.bookingReaders`. `AccessService.bookingNotificationRecipients` удалён.
- `BookingReadAccess.manageSettings` - `location.settings` write в филиале: получатели `SMS_SERVICE_FAILED` и
  `canManageSms` настроек.
- `SmsConnectionFacade.markAuthFailed` заменён на `serviceFailed(locationId, provider, error)` и
  `serviceWorks(locationId)`.

## Коды ошибок

- `STAFF_NOTIFICATION_NOT_FOUND` (404)
- `STAFF_NOTIFICATION_SCOPE_FORBIDDEN` (400)

## Фронт

- `entities/staff-notification`: API, ключи (`staffNotificationKeys.list(locationId)`, `.unread()`,
  `.settings(locationId)`), хуки ленты (бесконечная), непрочитанного (опрос 30 с и при возврате на вкладку),
  прочитать, прочитать все, настройки.
- Виджет шапки: колокольчик со счётчиком активного филиала, панель уведомлений справа (420 px, на телефоне
  на весь экран), точка на переключателе филиалов и число в его списке.
- Раздел «Уведомления»: вкладка «Мои» (`?tab=mine`), пункт меню виден всем с доступом к записям;
  «Клиентам» и «Журнал» - только с `location.settings` write.
- Клик по уведомлению: `paths.app.locationRoot(locationId).booking(bookingId)`, отметка прочитанным,
  закрытие панели. Запись не найдена - тост «Запись удалена». `SMS_SERVICE_FAILED` -
  `paths.app.locationRoot(locationId).notifications`.

## Заканчивается товар (2026-12-04)

Событие `LOW_STOCK`, тема `LOW_STOCK`. Не про запись: `bookingId` и поля записи - null, `byClient = false`.

- **Когда.** Операция склада опустила остаток товара с уровня выше минимума до минимума или ниже:
  `before > reorderLevel && after <= reorderLevel` (`inventory/rules/inventory-low-stock.rules.ts`). Остаток и так был
  на минимуме - не новость; следующее уведомление только после роста выше минимума. Товар без минимума (0)
  уведомляет, когда закончился. Состояния в БД нет: правка минимума не может рассинхронизировать флаг.
- **Какие операции.** Проведение документа (списание, перемещение, инвентаризация), отмена проведённого документа
  (в том числе прихода) и продажа (`InventorySalesService.postSale`). Только `trackInventory`, активный товар и его
  позиция в филиале. Возвраты и отмена продажи остаток не уменьшают.
- **Одно уведомление на операцию и филиал.** Товары по имени; в ленте первый товар и число, в письме до 10 строк
  «осталось N · минимум M» и «И ещё товаров: K».
- **Транзакция.** `InventoryLowStockService.announceDrops` вызывает `StaffNotificationsFacade.lowStock(locationId,
  products, tx)` внутри транзакции операции: строки ленты и задачи очереди появляются, только если операция
  зафиксирована. Получатели читаются вне транзакции.
- **Кому.** Всем с `inventory` read в филиале (`BookingReadAccess.inventory`), независимо от `scope`
  (`audience.byAccess`, бывший `managers`). Кандидаты - `bookingReaders`: без доступа к записям ленты нет.
- **Лента** (`StaffNotificationDto`): `productName`, `productCount`, `productUnit`, `quantityOnHand`, `reorderLevel`
  (первого товара). В `payload` - массив `products`.
- **Настройки:** `canSeeInventory` в `StaffNotificationSettingsDto`; фронт показывает строку только при нём. Миграция
  `20261204120100_low_stock_notification_settings` включает тему в сохранённых настройках в обоих каналах.
- **Письмо** - шаблон `staff-low-stock`, варианты `ONE` («Заканчивается {товар}») и `MANY`. Кнопка «Открыть склад»
  ведёт на `/app/locations/:id/inventory?stock=low`.
- **Клик в ленте** - склад филиала с фильтром «Мало».
