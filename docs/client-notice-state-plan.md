# Подписчики, независимые от порядка событий

План на исполнение. Затрагивает crm-core (части 1-6) и crm-frontend (часть 7). В crm-frontend он не
дублируется: исполнитель работает по этому файлу в обоих репозиториях.
Перед началом прочитать `CLAUDE.md` обоих репозиториев. В crm-core особенно разделы про события и порядок
блокировок, во frontend - `Forms` и `Errors`.

Коммит и пуш только по команде пользователя. Коммитить только свои пути: `git commit -- <paths>`.

## 0. Зачем

События доставляются не меньше одного раза и не по порядку: воркер берёт до 3 job'ов сразу
(`DOMAIN_EVENT_WORKER_CONCURRENCY`), упавший job уходит в retry, подвисший перезапускается через
`expireInSeconds`, dead-letter переигрывается. `withSubjectLock` не даёт обработчикам одного субъекта
выполняться одновременно, но порядок не восстанавливает.

Правило в `CLAUDE.md` уже требует «A subscriber syncs to the current state, it does not add». Нарушение
нашлось в уведомлениях клиенту: `BookingNoticeScheduler` склеивает ожидающее уведомление с `event.data.before`
через шесть функций в `client-notifications/rules/booking-notice.rules.ts`.

Воспроизведение. Запись 10:00, подтверждена. Администратор переносит её на 12:00 (событие П), потом
отменяет (событие О).

* Порядок П, О: ожидает «перенос с 10:00», затем «отмена». Отправлено «отменена». Верно.
* Порядок О, П: ожидает «отмена», затем `staffMovedNotice` перезаписывает её на «перенос с 10:00».
  `noticeToSend` видит перенос неактивной записи и ничего не шлёт. **Клиент не узнаёт об отмене.**

Чинить это точечно нельзя: следующий подписчик ошибётся так же. Поэтому делается общий механизм (части 1-3),
уведомления становятся его первым применением (часть 4), остальные подписчики проверяются тем же
механизмом (часть 5).

## 1. Версия субъекта в конверте события

### 1.1 Конверт

* `DomainEventSubject` получает необязательное поле `version: number`.
* В `DomainEvent` добавляется колонка `subjectVersion Int?`. Публикатор пишет её из `input.subject.version`,
  relay кладёт её в `DomainEventMessage.subject.version` (`toMessage`).
* `DomainEventTestBus` и `RecordingPublisher` передают поле так же.

Смысл: версия субъекта сразу после операции, которая опубликовала событие. Версии одного субъекта
строго растут, поэтому подписчик может сравнить два события или событие со своей пометкой без часов.

### 1.2 Версия записи

* `Booking.version Int @default(0)`.
* Версию повышает **только** `BookingEventsService` в своём приватном `publish` (сейчас строка ~372) перед
  публикацией: `UPDATE "Booking" SET "version" = "version" + 1 WHERE "id" = $1 RETURNING "version"`, затем
  публикация с `subject: { type: BOOKING, id, version }`. Каждый путь изменения записи обязан публиковать
  событие (правило `CLAUDE.md`), поэтому одна точка покрывает все пути, включая изменения позиций, а забыть
  повысить версию нельзя. Проверить, что все события записи идут через этот `publish`, включая
  `booking-cron.service.ts` и `booking-requests-unanswered.cron.ts`. Событие без изменения записи (например,
  `BookingRequestsUnanswered` о нескольких записях) версию не трогает и `version` не передаёт.
* Если одна операция публикует несколько событий одной записи, каждое получает свою версию по порядку
  публикации. Это правильно: порядок внутри операции известен.
* `BookingWriteLockService.lockUnchangedBooking` сравнивает `version` вместо пары `status + updatedAt`.
  Код ошибки тот же (`BOOKING_CONCURRENT_UPDATE`).

Другие агрегаты (заказ, счёт лояльности) подключаются так же, когда их подписчикам понадобится версия. В этой
задаче не подключать.

### 1.2.1 Версия из кабинета: одновременная правка двумя сотрудниками

Сейчас `lockUnchangedBooking` защищает только промежуток внутри одного запроса. Если два администратора
открыли одну запись и оба сохранили, второй молча затирает правку первого. Закрываем это так:

* `version` отдаётся во всех ответах кабинета, где есть запись: детали записи, элементы календаря, строки
  списка записей, ответы create, PUT, status, cancel, payment.
* Запросы кабинета, меняющие **одну** запись, принимают обязательное `expectedVersion: number`:
  `PUT /locations/:locationId/bookings/:id`, `PATCH .../bookings/:id/status`, `POST .../bookings/:id/cancel`,
  `DELETE .../bookings/:id`, `PUT .../bookings/:id/payment`, `POST .../bookings/:id/payment/undo`,
  `POST .../bookings/:id/items`. Список сверить с контроллерами: туда входит каждый путь кабинета, который
  доходит до `lockUnchangedBooking` или меняет запись.
* `lockUnchangedBooking` сравнивает версию строки под `FOR UPDATE` с `expectedVersion`; не совпала - 409
  `BOOKING_CONCURRENT_UPDATE`, как сейчас.
* Массовые действия (`POST .../bookings/confirm`, `POST .../bookings/cancel`) и действия клиента по ссылке
  (`booking-client.controller.ts`) версию не принимают: массовые меняют каждую запись по её текущему
  состоянию, а у клиента своя проверка состояния. Так и записать в документации.
* DTO, Swagger и `docs/openapi.json` обновить. Поле обязательное, без fallback для запросов без версии.

### 1.3 Снимок «после» во всех событиях записи

* Рядом с `BookingBefore` появляется `BookingAfter`: те же поля плюс `servicesTotal` (decimal string,
  `customPrice ?? chargedPrice`). Строится одной функцией в `BookingEventsService.publish` из записи, прочитанной
  в транзакции после изменения.
* Каждое событие состояния записи несёт `after`. Подписчик использует его только для одного: **что видел
  инициатор операции в момент операции**. Решения о текущем состоянии принимаются по базе.
* Поднять `version` изменённых событий по правилу «Versions» в `CLAUDE.md` и обновить подписчиков на новую
  версию. События старой версии, лежащие в очереди при деплое, уходят в dead-letter, а после деплоя
  переигрываются (`yarn events:replay` и автоматический replay при старте). Fallback-ветку для старых событий
  не писать.

## 2. Общая пометка «до какой версии сделано»

В `domain-events` появляется помощник для необратимых действий, которым нужно хранить, что уже сделано.
Подпись выбрать по месту. Требования:

* пометка - строка модуля-подписчика с колонкой версии (таблица своя у каждого модуля, типизированная);
* `advance` записывает новое состояние, **только если** пришедшая версия больше сохранённой (или
  сохранённой нет), одним условным `updateMany` или `upsert`, без чтения и сравнения в коде;
* возвращает, было ли продвижение.

Это единственный способ менять такие пометки. Уведомления (часть 4) первые его используют.

## 3. Тест на перестановку для любого подписчика

В `domain-events/testing` появляется помощник, например `expectOrderIndependent`:

* принимает подписчика, набор событий (до 4-5) и функцию, читающую итоговое состояние того, что подписчик
  ведёт (строки базы, поставленные сообщения);
* прогоняет события **во всех порядках** и ещё раз с повтором каждого события;
* проверяет, что итог во всех прогонах одинаковый.

Работает на unit-уровне с теми же фабриками, что существующие spec, или поверх `DomainEventTestBus` в e2e.
Выбрать тот уровень, где подписчика проще поднять, но один помощник на всех.

## 4. Уведомления клиенту: первое применение

### 4.1 Данные

`BookingClientNotice` (одна строка на запись) меняется на:

| Поле | Тип | Смысл |
| --- | --- | --- |
| `bookingId` | String @id | как сейчас |
| `knownStatus` | BookingStatus? | статус, который знает клиент; null - клиент о записи не знает |
| `knownStartAt` | DateTime? | время, которое знает клиент |
| `knownTotal` | Decimal(10,2)? | сумма услуг, которую знает клиент |
| `knownStaffIds` | Json? | кто ведёт, как знает клиент (с 2026-12-20, нужно занятиям: `STAFF_CHANGED`) |
| `knownVersion` | Int? | версия записи, которую знает клиент (пометка из части 2) |
| `dueAt` | DateTime? | когда проверить и отправить; null - не запланировано |
| `updatedAt` | DateTime @updatedAt | как сейчас |

Поля `type`, `sendAt`, `fromStartAt`, `fromTotal` удаляются: тип уведомления вычисляется, а не хранится.

### 4.2 Правило: одна чистая функция

В `rules/booking-notice.rules.ts` остаются `noticeSendAt`, `canReachClient`, `isActive` и одна новая функция:

```ts
noticeFor(known: KnownBooking | null, now: NoticeBooking, at: Date): BookingClientNoticeType | null
```

1. Визит уже начался (`now.startAt <= at`): null.
2. `known` null: `CREATED`, если запись активна, `notifyClient` и клиент достижим; иначе null.
3. Клиент знал активную запись, а сейчас она `CANCELLED`: `CANCELLED`. `notifyClient` не учитывается, как сейчас.
4. Клиент знал активную запись, а сейчас она не активна и не `CANCELLED`: null.
5. Клиент знал неактивную запись, а сейчас она активна (восстановили): то же, что шлётся сейчас при
   восстановлении. Если его уже шлёт `BookingEventsSubscriber`, здесь null.
6. Обе активны и `known.startAt !== now.startAt`: `RESCHEDULED`, если `notifyClient`.
7. Обе активны, запись на групповое занятие и ведёт другой человек: `STAFF_CHANGED`, если `notifyClient`.
8. Иначе null.

Активные статусы - `NOTICE_ACTIVE_STATUSES`. `PENDING → CONFIRMED` не уведомление этого модуля (его шлёт
`BookingEventsSubscriber.onConfirmed`). Строки «было» в тексте переноса берутся из known.

Удаляются `createdNotice`, `staffMovedNotice`, `staffCancelledNotice`, `restoredNotice`, `clientMovedNotice`,
`noticeToSend` и их тесты.

### 4.3 Кто продвигает known (через `advance` из части 2)

1. **Отправитель** после решения: known = текущая запись с её `version`, даже если ничего не отправил
   (`notifyClient = false` значит, что администратор сообщил клиенту сам).
2. **`BookingEventsSubscriber`** после постановки сообщения клиенту: known = текущая запись с её `version`,
   ведь текст описывает запись на момент обработки. В той же транзакции, под `withSubjectLock` (сейчас его
   там нет, добавить).
3. **Событие с `actor.role = CLIENT`**: known = `event.data.after` с `event.subject.version`. Клиент видел
   именно это состояние, даже если запись потом изменилась.

Из-за правила «только вперёд» эти три пути можно выполнять в любом порядке.

### 4.4 Планировщик

`BookingNoticeScheduler` - один обработчик на все события состояния записи:

```text
tx:
  inbox.claim(event); повтор - выход
  withSubjectLock(BOOKING, bookingId)
  событие клиента или изменение вместе с серией (origin SERIES, SERIES_MEMBER) -
    advance(known из after, subject.version); о серии говорит одно сообщение GroupSeriesNoticeSender
  dueAt = max(row.dueAt, noticeSendAt(event.occurredAt, timezone))   # только вперёд
  если dueAt изменился - сохранить и опубликовать BookingNoticeDue { bookingId, sendAt: dueAt } с deliverAt
```

Тип уведомления планировщик не решает. Отсутствующая строка у записи, созданной администратором, значит
known = null.

### 4.5 Отправитель

```text
tx:
  inbox.claim(event); повтор - выход
  withSubjectLock(BOOKING, bookingId)
  row = find; нет строки или row.dueAt !== event.sendAt - выход (устаревшее событие)
  booking = текущая запись; удалена - удалить строку, выход
  онлайн-запись (channel != MANUAL) без knownVersion: событие создания ещё не обработано - бросить ошибку,
    pg-boss повторит
  type = noticeFor(known, booking, now); есть тип - поставить email/SMS как сейчас, «было» из known
  advance(текущая запись, booking.version); dueAt = null
```

### 4.6 Превью для ответов API

`BookingNoticePreviewService` и методы фасада `expectedNoticeOnCreate`, `expectedNoticeAfterEdit`,
`expectedNoticeOnCancel` сводятся к одному: `expectedNotice(row, bookingAfter)` = `noticeFor(known из строки до
записи, состояние после)`, `sendAt = noticeSendAt(updatedAt)`. Вызовы в модуле bookings упростить: `pending` и
`before` больше не нужны.

**Форма ответа не меняется** (`clientNotice` в ответах create, PUT и cancel, `cancel-preview`, `pendingNotice`,
`pendingNotices`): `type`, `sendAt`, `fromStartAt`, `fromTotal` собираются из вычисленного типа, `dueAt` и known.
Сверить с `docs/openapi.json` фронтенда.

### 4.7 Миграция

* `Booking.version = 0`, `DomainEvent.subjectVersion = null` для старых строк.
* `BookingClientNotice` у записей с `startAt > now()`, не удалённых:
  * строка `CREATED`: known = null, `dueAt = sendAt`;
  * строка `RESCHEDULED`: known = `{ CONFIRMED, fromStartAt, fromTotal }`, `knownVersion = -1`, `dueAt = sendAt`;
  * строка `CANCELLED`: known = `{ CONFIRMED, fromStartAt ?? booking.startAt, fromTotal ?? сумма записи }`,
    `knownVersion = -1`, `dueAt = sendAt`;
  * строки нет: known = текущая запись, `knownVersion = 0`, `dueAt = null`.
* Строки прошедших записей удалить.
* Уже опубликованные `BookingNoticeDue` остаются валидными: отправитель сверяет `sendAt` с `dueAt`.

### 4.8 Тесты уведомлений

* `noticeFor`: таблица `known × текущее состояние → тип` (null known, все переходы статусов, перенос, перенос
  обратно, `notifyClient`, прошедший визит).
* `expectOrderIndependent` для планировщика с отправителем и `BookingEventsSubscriber` на сценариях:
  «перенос + отмена», «отмена + восстановление», «создание администратором + перенос», «перенос клиентом +
  перенос администратором», «онлайн-запись + перенос администратором».
* e2e через `DomainEventTestBus`: перенос, затем отмена реальными вызовами API, после окна ушло одно «отменена».
* Отправитель повторяет попытку для онлайн-записи без базового состояния.

## 5. Аудит остальных подписчиков

Пройти все классы с `@DomainEventSubscriber` (16 файлов). Для каждого обработчика заполнить таблицу в конце
документа: что берётся из `event.data` кроме ключей и `after`; есть ли `inbox.claim` и `withSubjectLock`;
результат `expectOrderIndependent`.

* Каждому подписчику, где порядок может влиять, написать тест `expectOrderIndependent`. Упавший тест
  исправить в этой же задаче: решение по базе, необратимое - через пометку из части 2.
* Если подписчик только пересчитывает по базе (активность клиента, снятие абонемента с записей), тест всё
  равно нужен: он защищает от будущих правок.
* Особо проверить `BookingEventsSubscriber`: перенос клиентом, обработанный после отмены администратором,
  не должен слать «вы перенесли запись» по отменённой записи.

## 6. Правила в `CLAUDE.md` crm-core

Заменить пункт «A subscriber syncs to the current state, it does not add» развёрнутым правилом:

* обработчик: `inbox.claim`, затем `withSubjectLock`, затем чтение текущего состояния из базы;
* из события берутся ключи, `subject.version` и `after`; `after` означает только «что видел инициатор»;
* необратимое действие (сообщение, деньги) хранит пометку с версией и меняет её только через помощник из
  части 2; действие - разница между пометкой и текущим состоянием;
* версия записи повышается только в `BookingEventsService.publish`; новый агрегат с версией подключается так же;
* **каждый подписчик, где важен порядок, имеет тест `expectOrderIndependent`**; без него подписчик не
  принимается.

Обновить `docs/architecture/booking-write-flows.md` (абзац про undo window, `BookingWriteLockService`) и
`docs/client-notifications-*.md`, где описан `BookingClientNotice`.

## 7. crm-frontend

Перед началом скопировать обновлённый `docs/openapi.json` из crm-core во фронтенд (в рабочей копии фронтенда
он уже изменён: сначала посмотреть `git diff docs/openapi.json`, чужие правки не потерять).

### 7.1 Версия записи в запросах изменения

* Типы записи (детали, элемент календаря, строка списка) получают `version: number`.
* Каждый вызов из 1.2.1 передаёт `expectedVersion` - версию записи, которую показывал экран, когда сотрудник
  начал действие: окно записи (правка, оплата, товары), смена статуса, отмена, удаление, перенос
  перетаскиванием в календаре, отмена оплаты. Найти все вызовы мутаций записи в `entities/booking` и их
  потребителей. Версию брать из тех же данных, что видит пользователь, а не перечитывать перед запросом.
* Ответ 409 `BOOKING_CONCURRENT_UPDATE` (`isApiError`) обрабатывается одинаково во всех местах, одним общим
  хуком или функцией в `entities/booking` (не копировать по местам):
  * перезапросить запись и связанные списки через ключи `bookingKeys` и `calendarKeys`;
  * открытое окно записи пересоздаётся с новыми данными (`key` по версии), введённое не сохраняется: иначе
    повторное сохранение затрёт чужую правку;
  * сообщение: «Запись изменили, пока окно было открыто. Показали новые данные, внесите правку ещё раз».
    Для действий без окна (статус, перетаскивание): «Запись уже изменили. Показали новые данные».
    Тексты сверить с правилами UI copy из `CLAUDE.md`.
* Проверить, где фронтенд сейчас обрабатывает `BOOKING_CONCURRENT_UPDATE`, и заменить на общий обработчик.

### 7.2 Ключ идемпотентности при ручном создании

`src/features/booking-window/model/use-create-booking-submit.ts` шлёт ключ только для оплаты. Если ответ
потерялся и запрос повторили, запись со «Своим временем» создаётся дважды: эта запись не проверяет занятость.

* Всегда отправлять `request.idempotencyKey` из `useIdempotencyKey` (`src/shared/lib/idempotency-key.ts`).
  Intent - весь запрос без `adjustMissingStock`: бэкенд исключает его из хеша (`manualBookingRequestHash`).
* Ключ оплаты остаётся отдельным: второй экземпляр хука, свой intent, как сейчас.
* `resetKey` после успеха, как сейчас.
* Обработать `BOOKING_IDEMPOTENCY_CONFLICT` через `isApiError`. Текст по правилам UI copy из `CLAUDE.md`,
  например: «Запись уже изменилась. Откройте окно заново».
* Проверить поле в `docs/openapi.json` (`ManualCreateBookingDto.idempotencyKey`) и тип во фронтенде.

### 7.3 Проверка фронтенда

`yarn tsc:check`. Lint не запускать. Затем один прогон в браузере по `CLAUDE.md` фронтенда (светлая тема):
правка записи в окне, смена статуса, отмена, перетаскивание в календаре, создание с повтором после ошибки.
Конфликт проверить двумя вкладками: в первой открыть запись, во второй изменить и сохранить, в первой
сохранить - должно появиться сообщение и новые данные. После прогона остановить `yarn dev`.

## 8. Порядок и готовность

1. Конверт и версия записи (1.1, 1.2), версия из кабинета (1.2.1), снимок `after` и подъём версий событий (1.3).
2. Помощник пометки (2) и помощник теста (3) со своими тестами.
3. Уведомления: схема и миграция (4.1, 4.7), `noticeFor` (4.2), планировщик, отправитель, продвижение known
   (4.3-4.5), превью (4.6), удаление старых правил.
4. Тесты уведомлений (4.8).
5. Аудит и исправления (5), правила и документация (6).
6. crm-frontend (7): версия в запросах и общий обработчик конфликта (7.1), ключ при создании (7.2), прогон (7.3).

Бэкенд и фронтенд выкатываются вместе: `expectedVersion` обязательный, старый фронтенд с новым бэкендом получит 400.

Готово, когда: все тесты crm-core зелёные, включая e2e на локальной базе, и e2e на конфликт двух правок
(вторая с устаревшей `expectedVersion` получает 409); у каждого подписчика из таблицы есть
`expectOrderIndependent` или записанная причина, почему он не нужен; старого кода склейки уведомлений не
осталось (аудит неиспользуемых экспортов); typecheck обоих репозиториев чистый.

## Таблица аудита подписчиков

Заполняется в шаге 5.

| Подписчик | Обработчик | Из события кроме ключей и `after` | inbox / lock | `expectOrderIndependent` | Исправлено |
| --- | --- | --- | --- | --- | --- |
| `BookingNoticeScheduler` | `onBookingChanged` | `subject.version`, `after` (события клиента), `occurredAt`; чат клиента - по базе | claim + lock | да, `booking-notice-order.spec.ts` (сценарии с отправителем, ночь с чатом в боте и без) | переписан на пометку и `dueAt` |
| `BookingNoticeSender` | `onDue` | `sendAt` | claim + lock | да, в тех же сценариях | переписан: `noticeFor` по пометке; канал (бот салона или SMS) выбирается здесь же |
| `BookingEventsSubscriber` | created, rescheduled, confirmed, restored, status, review | `before.startAt`, `previousServicesTotal`, `data.status`, `actor.role`, `viaBot` (перенос) | claim + lock (lock добавлен) | нет: каждое событие шлёт по текущей записи и проверяет статус и время; повтор закрыт claim; тесты на «после отмены ничего не шлёт» в spec | добавлены lock и продвижение `known` |
| `StaffNotificationsSubscriber` | `handle` (свёртка) | `before` (база свёртки), `subject.version` | claim по `sourceEventId`, lock записи | да, тест на базовую версию в spec | база свёртки брала `before` первого пришедшего события; теперь строка хранит `baselineVersion`, меньшая версия заменяет базу |
| `StaffNotificationsSubscriber` | `handle` (мгновенные) | `data` события | строка на событие (`sourceEventId`) | не нужен: набор строк не зависит от порядка | нет |
| `BookingCardsSubscriber` | `onBookingChanged` | `occurredAt`, `actor.id` (что прочитано) | нет (идемпотентно) | да, в spec: 4 события, с `booking.paid` | новый: карточки Telegram рисуются заново по базе |
| `AiNoticeMailSubscriber` | `onNoticeDue` | `data` события, состояние ИИ сейчас | claim в транзакции с письмом | не нужен: письма о разном не зависят друг от друга, о сроке - только если ИИ всё ещё выключен | новый |
| `BookingPendingEmailsSubscriber` | `onBookingChanged` | `occurredAt` | нет (идемпотентно) | не нужен: отменяет письма, поставленные до `occurredAt`; объединение по событиям не зависит от порядка | нет |
| `BookingReminderScheduler` | `onBookingChanged` | нет | lock | не нужен: пересчёт строки по базе; прошедший момент не планируется, поэтому лишний вызов ничего не отправляет | строка хранит `reminderKey` |
| `BookingReminderSender` | `onDue` | `sendAt` | claim + lock | не нужен: сверка с `sendAt` и `reminderKey` строки, ключи отправленных - в журнале SMS и в сообщениях бота | нет |
| `BotMessageFailedSubscriber` | `onFailed` | `messageId` | claim + lock записи | да, в spec: 3 неудачи одной записи | новый: сверяет время и статус сообщения с записью, как она есть, и шлёт то же по SMS |
| `DefaultRemindersSubscriber` | `onLocationCreated` | `locationId` | нет (идемпотентно) | не нужен: напоминания создаются, только если у филиала их нет | новый |
| `ClientAcquisitionSubscriber` | created, deleted, updated | `changed` (только пропуск лишних событий) | lock записи и клиентов | не нужен: клиент пересчитывается по базе | нет |
| `ClientActivitySubscriber` | `onBooking`, `onOrder` | `before.clientId`, `clientId` (прежний клиент для пересчёта) | lock | не нужен: оба клиента пересчитываются по базе | нет |
| `AbonementBookingEventsSubscriber` | `onBookingChanged` | `actor` | нет (идемпотентно) | не нужен: полная синхронизация записи по базе | нет |
| `PayrollEarningsSubscriber` | booking, order, loyalty, `onGroupSession` | `payrollNote`, `actor` для строк корректировки | внутри `PayrollSourceSyncService` | не нужен: комиссия считается по базе (`syncGroupSession` берёт занятие и посещаемость из базы, ключ - `sessionId`); от порядка зависит только текст заметки строки корректировки | нет |
| `GroupParticipantsSubscriber` | `onSessionChanged`, `onSeriesExtended` | нет (только `sessionId`; `seriesId` и `sessionIds`) | идемпотентно, блокировки внутри `GroupParticipantsSyncService` и `GroupSeriesFillService` | не нужен: `syncSession` приводит записи к текущему занятию, `fill` добавляет постоянных участников только тем занятиям, где их нет; unit-тест на передачу ключей | нет |
| `WaitlistEnrollmentSubscriber` | `onBookingChanged`, `onSessionChanged` | `before.groupSessionId` (только ключ занятия) | блокировка занятия внутри `WaitlistEnrollmentService` | не нужен: запись из листа ожидания смотрит на занятие как оно есть, лишний вызов ничего не меняет; unit-тест на передачу ключей | нет |
| `GroupSeriesNoticeSender` | `onEnrolled`, `onLeft`, `onChanged`, `onEnded` | `data` события, `event.id` как причина | claim на клиента внутри транзакции с постановкой сообщения (бот салона или SMS) | да, `group-series-notice-sender.subscriber.spec.ts` (5 событий: набор сообщений не зависит от порядка и повторов) | нет |
| `BookingAbonementReleaseSubscriber` | abonement events | нет | lock счёта | не нужен: освобождение по текущему состоянию абонемента | нет |
| `AbonementNoticesService`, `CertificateNoticesService` | события абонементов и сертификатов | `data` события | claim | не нужен: одно событие - одно сообщение, события не зависят друг от друга | нет |
| `BillingMailSubscriber` | письма биллинга | `data` события | claim | не нужен: одно событие - одно письмо | нет |
| `PriceRuleTargetCleanupSubscriber` | очистка целей правил | ключи | идемпотентно | не нужен: удаление по текущей базе | нет |
| `BonusEventsSubscriber` | `onProgramUpdated` | `enabledChanged`, `levelsChanged`, `notifyLevelUp` | advisory-блокировка программы в каждом пакете | не нужен: пересчёт по текущей программе и покупкам только повышает, повтор ничего не меняет; от порядка зависит только `notify` повышения | нет |
| `BonusEventsSubscriber` | `onBooking`, `onOrder`, `onSoldAccount`, `onReferralPending` | `actor` (автор строк и фактов) | advisory-блокировка покупки, разделяемая программы, счета в порядке id | не нужен: `syncPurchase` приводит покупку к текущему визиту или продаже и пишет разницу; `loyalty.bonuses-earned` один раз по `earnedEventAt`; тесты повтора, обратного порядка и гонки в `test/loyalty-bonus-purchases.e2e-spec.ts` | нет |
| `BonusNoticesService` | события бонусов и уровней | `data` события, текущий счёт | claim | не нужен: одно событие - одно сообщение; `BonusesExpiring`, `LevelExpiring`, `LevelChanged` перепроверяют счёт (отметка, день сгорания, уровень) и молчат, если он ушёл вперёд; тесты повтора в `test/loyalty-bonus-daily.e2e-spec.ts` | нет |
