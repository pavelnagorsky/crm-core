# Групповые занятия: API

Дата: 2026-12-20. Техпроект: `docs/companies-groups-tech.md` (разделы 6, 8, 9a, 11), отклонения - в его конце.
Продукт: `crm-frontend/docs/verticals-plan/`. Этап 3 плана `08-realizaciya.md`, коммиты `ac0fdb6c..ff8c213c`.
Для разработчиков кабинета, страницы записи и виджета. Источник правды - `docs/openapi.json` (`ApiProperty`
в DTO), здесь - смысл и порядок.

## 1. Понятия

- **Занятие** (`GroupSession`): групповая услуга (`Service.kind = GROUP`), тренер, начало и конец, число мест,
  `status` (`SCHEDULED`, `CANCELLED`) и `version`. Занятие занимает время тренера (блок в календаре), смена тренеру
  для него не нужна. Отменённое занятие не восстанавливается, его создают заново.
- **Серия** (`GroupSeries`): правило «по этим дням недели в это время, до такой даты», `status` `ACTIVE` или
  `ENDED`. Занятия серии - отдельные строки. При создании серии появляются занятия на 12 недель вперёд (84 дня),
  дальше их добавляет ночное задание. Дни, когда филиал закрыт, пропускаются (`closedDates`).
- **Места** (`seats`): у занятия, по умолчанию - места услуги, не больше 200. `seatsTaken` - места активных записей,
  может быть больше `seats`, если сотрудник записал сверх лимита.
- **Участник** - обычная запись (`Booking`) с `groupSessionId` и `partySize`: число мест, которые она занимает
  (первое место - клиента, остальные - гости, `docs/booking-party-api.md`). Своей карточки в календаре у участника
  нет. Время, тренер и услуга записи берутся из занятия: общая правка записи отвечает 409
  `BOOKING_GROUP_PARTICIPANT_LOCKED`, менять можно места и занятие (раздел 3.4). Цена не пересчитывается, когда
  занятие переехало или сменило тренера: гость платит то, на что записался.
- **Постоянный участник** (`permanent: true`): клиент записан на каждое занятие серии, будущие занятия получают его
  запись, когда появляются. Выйти из группы - «выписка» (раздел 3.5).
- **Лист ожидания**: у полного занятия гости встают в очередь (строгая, по времени входа). Освободилось место -
  система сама записывает первого, кому хватает мест; если первому не хватает, следующий не записывается.
  Запись из листа: `fromWaitlist: true`, статус `CONFIRMED` (`PENDING`, если телефон не подтверждён или филиал
  подтверждает записи).
- **Места для листа до отсечки.** Пока очередь не пуста и отсечка не прошла, свободные места принадлежат листу.
  Окно занятия и публичные чтения считают так (`seatsAvailability`):
  - `free = max(0, seats - seatsTaken)`;
  - `heldForWaitlist = min(free, число мест в листе)` до отсечки, после неё 0;
  - `seatsLeft = free - heldForWaitlist` - места, которые может занять любой.

  Отсечка - `startAt - waitlistCutoffMinutes` (раздел 6); `waitlistClosesAt` - этот момент, `null`, когда он прошёл.
  После отсечки автозаписи нет, место остаётся для обычной записи. Запись из кабинета на `heldForWaitlist` места
  требует `allowOverbook` (подтверждение), кнопка «Записать» гостя из листа - нет.
- **Версия.** Правки занятия и записи принимают `expectedVersion` (версия на экране, `version` окна занятия).
  Не совпала - 409 `GROUP_SESSION_CONCURRENT_UPDATE` (занятие) или `BOOKING_CONCURRENT_UPDATE` (запись).

## 2. Права и возможность филиала

- Возможность `GROUPS` (`docs/location-features-api.md`): без неё эндпоинты, помеченные `RequiresLocationFeature`,
  отвечают 409 `LOCATION_FEATURE_DISABLED`. Исключения: окно занятия, правки мест и переносов записи и массовые
  действия работают с уже существующими занятиями.
- Claim `group-session` («Расписание занятий»), только запись: создание, правка и отмена занятий. По умолчанию у
  владельца и управляющего, администратору включается в настройках доступа (нужно ещё `booking:read`).
- Окно занятия: `booking:read` или `booking.own:read`. Запись на занятие, места, перенос, постоянная запись,
  выписка, лист ожидания, массовые действия: `booking:write` или `booking.own:write`. С `booking.own` - только
  занятия, которые ведёт сам сотрудник (`GroupSession.staffId` - его карточка), чужое - 403. Расписание тренер не
  правит.
- Публичные эндпоинты - без токена; `BOOKING_NOT_AVAILABLE` (403), когда онлайн-запись филиала закрыта.

## 3. Кабинет

Все пути с префиксом `locations/:locationId`.

### 3.1 Создание занятия и серии

`POST group-sessions` (`group-session:write`, `GROUPS`).

```ts
{
  serviceId: string;            // групповая услуга
  staffId: string;
  startAt: string;              // начало первого занятия, ISO 8601 со смещением
  durationMinutes?: number;     // 1..1440, по умолчанию длина услуги
  seats?: number;               // 1..200, по умолчанию места услуги
  repeat?: { weekdays: number[]; until?: string | null } | null;
  // weekdays: 1 = понедельник ... 7 = воскресенье, 1..7 значений без повторов; until: YYYY-MM-DD включительно, пусто - без конца
}
```

Ответ `CreatedGroupSessionsDto`: `{ sessionId, startAt, seriesId: string | null, count, closedDates: string[] }`
(первое занятие, число созданных, пропущенные дни `YYYY-MM-DD`). Без `repeat` создаётся одно занятие.

Ошибки: 400 `GROUP_SESSION_SERVICE_NOT_GROUP`, `GROUP_SESSION_STAFF_NO_SERVICE`, `GROUP_SERIES_RULE_INVALID` (в
правиле не осталось дней); 409 `GROUP_SESSION_STAFF_BUSY` с `conflicts` (раздел 7), `GROUP_SESSION_LOCATION_CLOSED`
(разовое занятие на закрытый день). Серия при занятом тренере не создаётся: фронтенд показывает список дат.

### 3.2 Правка и отмена

- `GET group-sessions/:sessionId/change-preview?scope=...` - что заденет правка или отмена. Параметры правки те же,
  что в теле `PUT` (ниже, без `expectedVersion`), в строке запроса; для отмены только `scope`. Ответ: `{ sessions, cancelled, created,
  bookings, seats, abonementBookings, conflicts: [{ date, startAt, reason, label }] }` - занятий в области, из них
  отменяется (дни, которых нет в новом правиле), создаётся (новые дни), записи и места этих занятий, записи по
  абонементу, занятость тренера на новое время. 409 `GROUP_SESSION_CLOSED`, `GROUP_SERIES_ENDED`.
- `PUT group-sessions/:sessionId` - правка. Тело `UpdateGroupSessionDto`, отсутствующее поле остаётся как есть:

```ts
{
  scope: 'THIS' | 'FOLLOWING';  // FOLLOWING - это занятие и следующие в серии
  expectedVersion: number;
  startTime?: string;           // HH:mm в зоне филиала, день сохраняется
  durationMinutes?: number;     // 1..1440
  staffId?: string;
  seats?: number;               // 1..200
  weekdays?: number[];          // только FOLLOWING; занятия в других днях отменяются, на новые дни создаются
  endsOn?: string | null;       // только FOLLOWING; YYYY-MM-DD включительно, null - без конца
}
```

  Ответ `{ updated, cancelled, created }`. Записи участников следуют за занятием в фоне (раздел 9), цена остаётся.
  Отдельного `PUT group-series` нет: дни недели и дату окончания меняет «это и следующие».
  Ошибки: 400 `GROUP_SESSION_STAFF_NO_SERVICE`, `GROUP_SERIES_RULE_INVALID` (не осталось дней, либо `weekdays` и
  `endsOn` без `FOLLOWING`); 409 `GROUP_SESSION_CONCURRENT_UPDATE`, `GROUP_SESSION_CLOSED` (отменено или началось),
  `GROUP_SERIES_ENDED`, `GROUP_SESSION_STAFF_BUSY` с `conflicts`, `GROUP_SESSION_SEATS_BELOW_TAKEN` с `{ taken, startAt }`.
- `POST group-sessions/:sessionId/cancel` - `{ scope, expectedVersion, reason? }`, `reason` до 100 знаков, уходит в
  сообщение клиентам. Ответ `{ updated: 0, cancelled, created: 0 }`. Записи отменяются в фоне со статусом `SALON`,
  клиент получает одно сообщение. `FOLLOWING` завершает серию. Ошибки: 409 `GROUP_SESSION_CONCURRENT_UPDATE`,
  `GROUP_SESSION_CLOSED`.

### 3.3 Окно занятия

`GET group-sessions/:sessionId` (`booking:read` или `booking.own:read`; прошедшие и отменённые занятия тоже, и когда у
филиала уже нет `GROUPS`). 404 `GROUP_SESSION_NOT_FOUND`.

```ts
GroupSessionWindowDto {
  id; version;                    // version уходит как expectedVersion
  serviceId; serviceTitle; staffId; staffName;
  startAt; endAt;
  status: 'SCHEDULED' | 'CANCELLED';
  cancellationReason: string | null;
  seats; seatsTaken;              // seatsTaken больше seats при записи сверх лимита
  seatsLeft;                      // места для любого, не меньше 0
  heldForWaitlist;                // свободные места, оставленные листу до отсечки
  waitlistClosesAt: Date | null;  // null - отсечка прошла
  waitlist: { id, position, firstName, lastName, phone, seats, createdAt }[]; // очередь, пусто после начала
  seatsPerBooking: number;        // максимум мест в одной записи
  series: { id, status: 'ACTIVE' | 'ENDED', weekdays, startMinute, endsOn: 'YYYY-MM-DD' | null } | null;
  participants: GroupSessionParticipantDto[]; // в порядке записи, без отменённых
}
```

`GroupSessionParticipantDto` - обычная запись (`BookingResponseDto`) плюс `payment: BookingPaymentDto`,
`permanent: boolean` («Постоянно»), `fromWaitlist: boolean` («из листа ожидания»).

Запись нового участника - обычное создание записи с `groupSessionId`: кабинет `POST bookings/manual`, онлайн
`POST public/locations/:locationId/bookings` (в `CreateBookingDto`/`ManualCreateBookingDto`). `startAt` не нужен.
`partySize` - число мест (онлайн до 4, иначе 400 `BOOKING_PARTY_NOT_ALLOWED`). Не вместе с `serviceId`, `serviceIds`,
`bundleId`, `staffId`, `staffAssignments`, своими длительностью и временем (400 `BOOKING_SELECTION_CONFLICT`).
Групповая услуга без `groupSessionId` - 400 `GROUP_SERVICE_NEEDS_SESSION`. `allowOverbook` (только кабинет) - записать
сверх мест после 409 `GROUP_SESSION_FULL`. Другие ошибки: 404 `GROUP_SESSION_NOT_FOUND`, 409 `GROUP_SESSION_CLOSED`,
`GROUP_SESSION_FULL { seats, taken, heldForWaitlist }`, `BOOKING_GROUP_CLIENT_EXISTS`, `GROUP_SESSION_CONCURRENT_UPDATE`. Список записей
`GET bookings` фильтруется по `groupSessionId`.

### 3.4 Места, перенос, массовые действия

Запись `bookings` с `locationId` в пути, права `booking:write` или `booking.own:write` (как правка записи).

| Запрос | Что делает |
| --- | --- |
| `PUT bookings/:id/seats` `{ seats: 1..50, allowOverbook?, expectedVersion }` | Меняет места записи в её занятии, цена пересчитывается за новое число мест, своя цена сбрасывается. 400 `BOOKING_PARTY_NOT_ALLOWED` (больше, чем позволяет услуга), `BOOKING_REPRICE_COMPLETED` (отменённая, неявка или завершённая по абонементу). 409 `GROUP_SESSION_FULL { seats, taken, heldForWaitlist }` без `allowOverbook`, `BOOKING_NOT_IN_GROUP_SESSION`, `GROUP_SESSION_CLOSED`, `BOOKING_CONCURRENT_UPDATE`. |
| `GET bookings/:id/move-sessions?from&to` | Занятия, куда можно перенести запись: запланированные занятия той же услуги в местные дни `from..to` (до 62 дней), полные тоже, без занятия самой записи. Элемент `{ id, staffId, staffName, startAt, endAt, seats, seatsTaken }`, по времени начала. Права как у переноса. 409 `BOOKING_NOT_IN_GROUP_SESSION`. |
| `POST bookings/:id/move-to-session` `{ groupSessionId, allowOverbook?, expectedVersion }` | Переносит запись на другое занятие той же услуги: время и тренер из занятия, цена остаётся. 400 `BOOKING_STATUS_BEFORE_START` (завершённая запись на занятие, которое не началось), `BOOKING_REPRICE_COMPLETED`. 404 `GROUP_SESSION_NOT_FOUND`. 409 `GROUP_SESSION_FULL`, `GROUP_SESSION_OTHER_SERVICE`, `GROUP_SESSION_CLOSED`, `BOOKING_GROUP_CLIENT_EXISTS`, `GROUP_SESSION_CONCURRENT_UPDATE`, `BOOKING_NOT_IN_GROUP_SESSION`, `BOOKING_CONCURRENT_UPDATE`. |
| `POST bookings/complete` `{ bookingIds }` | «Все пришли»: до 200 записей. Каждая - свой шаг; отказ попадает в `skipped` с причиной и не останавливает остальных. Ответ `{ done: string[], skipped: { id, reason }[] }`, `reason` - код ошибки, `NOT_FOUND` или `FORBIDDEN`. |
| `POST bookings/pay` `{ bookingIds, method: 'CASH' \| 'CARD', idempotencyKey }` | «Оплатить всех»: каждая запись на всю сумму к оплате, как `PUT bookings/:id/payment` с `expectNoPayment`. Оплаченная пропускается с `PAYMENT_ALREADY_RECORDED`, без долга - `PAYMENT_NOTHING_DUE`. Ключ новый на действие, для повторов тот же. Ответ как у `complete`. |

Ответ `seats` и `move-to-session` - `BookingWriteResponseDto` (как у правки записи).

### 3.5 Постоянные участники

Путь `group-sessions/:sessionId/participants`, права `booking:write` или `booking.own:write`, `GROUPS`.

- `POST .../series` - «На все следующие занятия»: тело - клиент и места, как в ручной записи: `clientId` либо
  `firstName`, `lastName`, `phone`, `email`; `partySize`, `allowOverbook`, `notifyClient`. Записывает клиента на это
  и каждое следующее занятие серии, которые уже есть; будущие получат его запись, когда появятся. Занятия без места
  возвращаются в `skipped`. Повтор безопасен: никто не записан дважды, прерванная запись продолжается (ключ
  идемпотентности - участник и занятие). Ответ `SeriesEnrollmentDto`:
  `{ booked: { bookingId, sessionId, startAt, byAbonement }[], skipped: { sessionId, startAt, reason }[] }`,
  `reason`: `GROUP_SESSION_FULL`, `BOOKING_GROUP_CLIENT_EXISTS` (на занятии уже есть запись клиента),
  `BOOKING_ALREADY_CANCELLED` (запись раньше отменена). `byAbonement` - место идёт по абонементу.
  Ошибки: 400 `BOOKING_CLIENT_CONTACTS_REQUIRED` (без `clientId` нет имени или телефона), `BOOKING_PARTY_NOT_ALLOWED`,
  `GROUP_SERIES_RULE_INVALID` (занятие не в серии); 404 `GROUP_SESSION_NOT_FOUND`, `BOOKING_CLIENT_NOT_FOUND`;
  409 `GROUP_SESSION_FULL { seats, taken, heldForWaitlist }` (в выбранном занятии нет места, ничего не создано; `allowOverbook` -
  записать сверх мест везде), `GROUP_SERIES_MEMBER_EXISTS { partySize }` (клиент уже в группе с другим числом
  мест), `GROUP_SERIES_ENDED`, `GROUP_SESSION_CLOSED`.
- `POST .../:bookingId/leave-series` - «Выписать из группы». Будущие записи клиента в серии отменяются, начиная с
  занятия этой записи, клиент получает одно сообщение. Ответ `BulkBookingResultDto` (`done`, `skipped`). Повтор
  безопасен. 404 `GROUP_SESSION_NOT_FOUND`; 409 `BOOKING_NOT_IN_GROUP_SESSION`, `GROUP_SERIES_MEMBER_LEFT` (клиент не
  в группе).
- Абонемент покрывает, сколько хватает визитов, остальные записи идут по обычной цене. Когда абонемент кончился на
  записи постоянного участника, администратор видит колокольчик `MEMBER_ABONEMENT_ENDED` (раздел 8.2).

### 3.6 Лист ожидания в кабинете

Путь `group-sessions/:sessionId/waitlist`, права `booking:write` или `booking.own:write`, `GROUPS`.

- `POST .../:entryId/enroll` `{ allowOverbook? }` - «Записать» гостя вне очереди, до начала занятия. Записывает с теми
  местами, контактами и каналом, с которыми гость встал в лист; из очереди он уходит. Гость получает обычное
  сообщение о записи сотрудником, не «Место освободилось». Ответ `BookingWriteResponseDto`. 404
  `GROUP_SESSION_NOT_FOUND`, `WAITLIST_ENTRY_NOT_FOUND`; 409 `GROUP_SESSION_FULL { seats, taken, heldForWaitlist }`
  (повторить с `allowOverbook` после подтверждения), `WAITLIST_ENTRY_CLOSED` (гость вышел или записан),
  `GROUP_SESSION_CLOSED`.
- `DELETE .../:entryId` - убрать гостя из листа, 204. Гость не уведомляется. Следующим могут сразу хватить места.
  Повтор безопасен. 404 `GROUP_SESSION_NOT_FOUND`, `WAITLIST_ENTRY_NOT_FOUND`; 409 `WAITLIST_ENTRY_CLOSED` (гостя уже
  записали).

## 4. Публичное расписание

Без токена, `Cache-Control: no-store`. Группа услуг и вход «Расписание занятий» в `booking-setup`: `hasGroupSessions`
(у филиала есть `GROUPS` и активная групповая услуга), `onlyGroupServices` (все онлайн-услуги групповые, страница
открывает расписание сразу). Каталог без `GROUPS` групповых услуг не отдаёт.

### 4.1 Занятия по дням

`GET public/locations/:locationId/group-sessions?serviceId&staffId&from&to&promoCode`

- Страница по датам, как `available-slots` (`from`, `to`, окно предзаписи; без параметров - первые дни от сегодня).
- В списке только занятия, открытые для онлайн-записи: после минимального срока до начала, внутри окна предзаписи, с
  уже записанными постоянными участниками. Полные тоже, с `seatsLeft: 0`. Дней без занятий нет в ответе. Пусто,
  когда у филиала нет занятий.
- Ответ `PublicGroupSessionsDayDto[]`: `{ date: 'YYYY-MM-DD', sessions: [...] }`, занятие:

```ts
{
  id: string;               // groupSessionId для записи
  serviceId; staffId; staffName;
  time: 'HH:mm'; endTime: 'HH:mm';   // в зоне филиала
  price: string;            // цена одного места с наценками и акциями
  listPrice?: string; promotionId?: string; // только когда акция снижает цену
  seatsLeft: number;        // 0 - занятие полное
  waitlistUntil: Date | null; // полное занятие берёт в лист до этого времени; null - есть места или лист закрыт
}
```

`seatsLeft` не включает места, оставленные листу (раздел 1). Вместо признака «полное» - `waitlistUntil`: у полного
занятия с `waitlistUntil` показывать «Встать в лист», с `null` - «Мест нет».
- 400 `VALIDATION_ERROR` (даты страницы).

`GET public/locations/:locationId/group-sessions/days?serviceId&staffId` - дни всего окна записи для полосы дат:
`{ date, hasSeats }[]`, `hasSeats` - у какого-то занятия дня есть свободное место.

### 4.2 Запись и перенос по ссылке

- Запись: `POST public/locations/:locationId/bookings` с `groupSessionId` (раздел 3.3). Занятие занимает места по
  `partySize`.
- `GET public/bookings/me/group-sessions?from&to` (токен ссылки записи) - занятия той же услуги, куда можно перенести
  эту запись, по дням, как в 4.1: места на всю запись (`partySize`) и занятие, где запись сейчас. `price` - сколько
  стоит вся запись на этом занятии, его отправляют как `expectedTotal` переноса. 400 неверные даты; 403
  `BOOKING_CLIENT_ACTION_UNAVAILABLE`; 409 `BOOKING_CLIENT_CHANGE_DEADLINE_PASSED`, `BOOKING_NOT_IN_GROUP_SESSION`
  (обычный визит, нужен `available-slots`).
- `POST public/bookings/me/reschedule` `{ groupSessionId, expectedTotal }` - запись в занятии переезжает на другое
  занятие вместе со всеми местами, `startAt` не читается. Ответ `ClientBookingResponseDto` (`groupSessionId` в нём).
  Ошибки: 403 `BOOKING_CLIENT_ACTION_UNAVAILABLE`; 409 `BOOKING_CLIENT_CHANGE_DEADLINE_PASSED`,
  `BOOKING_GROUP_PARTICIPANT_LOCKED` (прислан `startAt`, а не `groupSessionId`), `GROUP_SESSION_FULL { seats, taken, heldForWaitlist }`,
  `GROUP_SESSION_CLOSED`, `GROUP_SESSION_OTHER_SERVICE`, `GROUP_SESSION_CONCURRENT_UPDATE`,
  `BOOKING_GROUP_CLIENT_EXISTS`, `PRICE_CHANGED` (цена изменилась, подтвердить и повторить с новой суммой).
- `GET public/bookings/me/available-slots` для записи в занятии - 409 `BOOKING_GROUP_PARTICIPANT_LOCKED`.
- `ClientBookingResponseDto.fromWaitlist` - гость получил места из листа ожидания, когда они освободились: страница
  записи пишет «Место освободилось». После переноса на другое занятие флаг `false`: место там не освобождалось.
- Отмена гостем - обычная отмена по ссылке.

## 5. Лист ожидания гостя

### 5.1 Встать в лист

`POST public/locations/:locationId/group-sessions/:sessionId/waitlist` (`Cache-Control: no-store`).

```ts
{
  idempotencyKey: string;         // uuid, на попытку: повтор вернёт ту же запись
  firstName: string;              // 1..100
  lastName?: string;              // до 100
  phone: string;
  email?: string;                 // до 254
  seats: number;                  // 1..4, не больше seatsPerBooking услуги
  phoneVerificationId?: string;   // без SMS-кода: гость записывается заявкой (PENDING)
  bookingPageId?: string; bookingWidgetId?: string;
  traffic?: TrafficTouchDto;      // как у записи; запись из листа получит источник
}
```

Заголовок `X-Phone-Token` (токен подтверждённого телефона) - запись пойдёт по абонементам гостя. Телефон проверяется как
при записи. Встать можно, когда мест нет (места, оставленные листу, считаются занятыми) и лист ещё берёт
(`waitlistUntil`). Ответ `201`: `{ id, token, statusUrl, position }`. `token` - Bearer для `GET public/waitlist/me`,
`statusUrl` - страница гостя `/booking/waitlist#token=...` (токен во фрагменте, как у ссылки записи).

Ошибки: 400 `WAITLIST_SEATS_TOO_MANY`; 403 `BOOKING_NOT_AVAILABLE`, `CLIENT_BANNED`; 404 `GROUP_SESSION_NOT_FOUND`; 409
`GROUP_SESSION_HAS_SEATS { seatsLeft }` (записаться вместо ожидания), `WAITLIST_ALREADY_JOINED` (телефон в очереди или
записан), `WAITLIST_CLOSED` (отсечка прошла), `GROUP_SESSION_CLOSED`, `PHONE_VERIFICATION_REQUIRED`,
`PHONE_REQUEST_NOT_ALLOWED`, `PHONE_REQUEST_LIMIT`, `BOOKING_IDEMPOTENCY_CONFLICT`.

### 5.2 Страница гостя

Bearer `waitlist-client-token` (токен из 5.1; не путать с токеном ссылки записи). 401 - недействительная ссылка.

- `GET public/waitlist/me` - `WaitlistGuestResponseDto`:

```ts
{
  id; locationId;
  status: 'WAITING' | 'ENROLLED' | 'LEFT' | 'REMOVED' | 'CANCELLED' | 'PAST';
  // WAITING в очереди; ENROLLED записан (см. bookingManageUrl); LEFT вышел; REMOVED убрал салон или записать не вышло;
  // CANCELLED занятие отменено; PAST занятие началось или лист закрылся без места
  position: number | null;        // место в очереди при WAITING
  seats; firstName; startAt; endAt; timezone; serviceTitle; staffName;
  price: string; listPrice: string | null;
  waitlistUntil: Date | null;     // «Если место освободится до 18:30, мы запишем вас сами»; null - лист не берёт
  bookingManageUrl: string | null; // страница записи, сделанной из листа, и после переноса или отмены: при ENROLLED страница гостя ведёт туда
  bookingPagePath: string | null;  // «Выбрать другое занятие»
  theme; showStaff;
}
```

- `POST public/waitlist/me/leave` - «Выйти из листа», ответ тот же. Следующим могут сразу хватить места. Повтор
  безопасен. 409 `WAITLIST_ENTRY_CLOSED` (гостя уже записали).

Имена и телефоны листа хранятся 30 дней после занятия, потом записи удаляются ночным заданием.

## 6. Календарь и настройки филиала

### Календарь

`GET calendar` (`GET locations/:locationId/calendar`, `CalendarEventItemDto`): занятие приходит карточкой `type: 'GROUP_SESSION'`. `id` и `entityId` - id
занятия, `version`, `staffId`, `staffName`, `title` - услуга. Поля занятия:

| Поле | Смысл |
| --- | --- |
| `seats` | места занятия: «Хатха-йога · 8/12» |
| `seatsTaken` | занятые места, больше `seats` при записи сверх лимита |
| `waitlistCount` | гостей в листе у занятия, которое не началось |
| `seriesId` | серия; `null` для разового занятия. `repeating` = `seriesId !== null` |

У других карточек эти поля `null`. Участники отдельными карточками не показываются. Блокировка времени поверх занятий в ответе
о конфликтах перечисляет занятия внутри блока (до 20, без участников); занятие не отменяется.

### Настройки филиала

`waitlistCutoffMinutes` в `LocationResponseDto`, `CreateLocationDto`, `UpdateLocationDto`: за сколько минут до начала
лист перестаёт записывать гостей сам и свободные места открываются всем. 0..1440, по умолчанию 120. Меняет
`PUT locations/:locationId` (`location.settings:write`). Читается из тех же настроек записи, что окно предзаписи.

## 7. Ошибки

`responseValue` - полезная нагрузка ответа.

| Код | HTTP | Когда, нагрузка |
| --- | --- | --- |
| `GROUP_SESSION_SERVICE_NOT_GROUP` | 400 | у услуги не `kind = GROUP` |
| `GROUP_SESSION_STAFF_NO_SERVICE` | 400 | тренер не выполняет услугу |
| `GROUP_SERIES_RULE_INVALID` | 400 | в правиле нет дней; занятие не в серии (постоянная запись); `weekdays` или `endsOn` без `FOLLOWING` |
| `GROUP_SERVICE_NEEDS_SESSION` | 400 | групповая услуга без `groupSessionId` или вместе с другими услугами |
| `BOOKING_PARTY_NOT_ALLOWED` | 400 | мест больше, чем позволяет услуга; онлайн больше 4 |
| `WAITLIST_SEATS_TOO_MANY` | 400 | мест в записи листа больше `seatsPerBooking` |
| `BOOKING_NOT_IN_GROUP_SESSION` | 409 | запись не в занятии |
| `GROUP_SESSION_NOT_FOUND` | 404 | занятия нет в филиале |
| `GROUP_SESSION_STAFF_BUSY` | 409 | `{ conflicts: [{ date: 'YYYY-MM-DD', startAt, reason: SlotConflictReason, label: string \| null }] }` - что держит тренера |
| `GROUP_SESSION_LOCATION_CLOSED` | 409 | разовое занятие на закрытый день |
| `GROUP_SESSION_CLOSED` | 409 | занятие отменено или началось |
| `GROUP_SESSION_SEATS_BELOW_TAKEN` | 409 | `{ taken, startAt }` - мест меньше, чем занято |
| `GROUP_SESSION_CONCURRENT_UPDATE` | 409 | занятие изменилось, обновить и повторить |
| `GROUP_SESSION_FULL` | 409 | `{ seats, taken, heldForWaitlist }` всегда: `heldForWaitlist` - свободные места, оставленные листу до отсечки (после неё 0); повторить с `allowOverbook` можно только в кабинете |
| `GROUP_SESSION_HAS_SEATS` | 409 | `{ seatsLeft }` - в лист нельзя, есть места |
| `GROUP_SESSION_OTHER_SERVICE` | 409 | перенос на занятие другой услуги |
| `GROUP_SERIES_ENDED` | 409 | серия завершена |
| `GROUP_SERIES_MEMBER_EXISTS` | 409 | `{ partySize }` - клиент уже в группе с другим числом мест |
| `GROUP_SERIES_MEMBER_LEFT` | 409 | клиент не в группе |
| `BOOKING_GROUP_CLIENT_EXISTS` | 409 | клиент уже записан на это занятие |
| `BOOKING_GROUP_PARTICIPANT_LOCKED` | 409 | время, тренер и услуга записи идут от занятия |
| `WAITLIST_ALREADY_JOINED` | 409 | телефон уже в листе или записан |
| `WAITLIST_CLOSED` | 409 | отсечка прошла |
| `WAITLIST_ENTRY_NOT_FOUND` | 404 | записи листа нет |
| `WAITLIST_ENTRY_CLOSED` | 409 | гость уже не ждёт: вышел или записан, обновить окно |
| `LOCATION_FEATURE_DISABLED` | 409 | у филиала выключена `GROUPS` |
| `LOCATION_FEATURE_IN_USE` | 409 | `GROUPS` нельзя выключить с будущими занятиями `SCHEDULED`; `{ feature, count }` |

## 8. Уведомления

### 8.1 Клиенту

Запись участника - обычная запись: создание, перенос, отмена, напоминание идут общим путём
(`docs/client-notifications-api.md`, раздел «Групповые занятия»). Что добавилось:

| Что случилось | Тип | SMS (kind, ключ настройки) | Письмо |
| --- | --- | --- | --- |
| Занятие ведёт другой, время то же | `STAFF_CHANGED` | `SESSION_STAFF_CHANGED`, `sessionStaffChanged` | `STAFF_CHANGED`, по `emailStaffRescheduled` |
| Занятие отменено | `CANCELLED` | `SESSION_CANCELLED`, `sessionCancelled` | `SESSION_CANCELLED`, по `emailStaffCancelled` |
| Постоянная запись | серия | `SERIES_ENROLLED`, `seriesEnrolled` | `group-series`, по `emailStaffCreated` |
| Правка «это и следующие» | серия | `SERIES_CHANGED`, `seriesChanged` | `group-series`, по `emailStaffRescheduled` |
| Отмена «это и следующие» | серия | `SERIES_ENDED`, `seriesEnded` | `group-series`, по `emailStaffCancelled` |
| Выписка из группы | серия | `SERIES_LEFT`, `seriesLeft` | `group-series`, по `emailStaffCancelled` |
| Автозапись из листа | `WAITLIST_ENROLLED` | `WAITLIST_ENROLLED`, `waitlistEnrolled` | `WAITLIST_ENROLLED`, без переключателя |

Тексты по умолчанию, переменные и правила - в `docs/client-notifications-api.md`. Все SMS выключены по умолчанию.
Серия - одно сообщение клиенту на операцию, записи, созданные при постоянной записи, генератором или правкой серии,
сообщений сами не дают. Автозапись уходит сразу, без окна отмены в 2 минуты; ночная SMS ждёт 9:00. Письмо о
автозаписи - только если SMS не ушла.

### 8.2 Сотрудникам

Только колокольчик (`docs/staff-notifications-api.md`): `WAITLIST_ENROLLED` (тема `NEW`, тренер занятия и «все записи
филиала») и `MEMBER_ABONEMENT_ENDED` (тема `NEW`, «все записи филиала», один раз на первой записи без абонемента).
Новая онлайн-запись на занятие - обычный `BOOKING_CREATED`. Синхронизация участников и автозапись лишних колокольчиков
коллегам не дают.

## 9. События и подписчики

События (`group-sessions/events/group-session.events.ts`). Занятие - субъект `GROUP_SESSION` с версией; серия -
субъект серии.

| Событие | Данные | Когда |
| --- | --- | --- |
| `group-session.created` | `sessionId`, `after` | занятие создано |
| `group-session.changed` | `sessionId`, `before`, `after`, `changed: TIME / STAFF / SEATS[]` | правка занятия |
| `group-session.cancelled` | `sessionId`, `after`, `reason` | отмена |
| `group-session.waitlist-changed` | `sessionId`, `entryId`, `status` | гость вышел, убран или записать не вышло; версию занятия не поднимает |
| `group-series.extended` | `seriesId`, `sessionIds` | генератор создал занятия или новые дни недели |
| `group-series.changed` | `seriesId`, `operationId`, `fromStartAt`, `changed: TIME / STAFF / SEATS / WEEKDAYS / ENDS_ON[]`, `after`, `clientIds` | одно на правку «это и следующие» |
| `group-series.enrolled` | `seriesId`, `memberId`, `clientId`, `partySize`, `fromStartAt`, `notifyClient` | одно на постоянную запись |
| `group-series.left` | `seriesId`, `memberId`, `clientId`, `fromStartAt` | одно на выписку |
| `group-series.ended` | `seriesId`, `operationId`, `fromStartAt`, `after`, `reason`, `clientIds` | отмена «это и следующие» |

`after = { status, serviceId, staffId, startAt, endAt, seats, seriesId }`. Правка «это и следующие» публикует
`group-session.changed` на каждое занятие и одно `group-series.changed`.

События записи (`booking.created`, `rescheduled`, `updated`, `cancelled`, ...) получают в `BookingBefore` и
`BookingAfter` поля `groupSessionId` и `partySize`, и необязательное `origin: BookingEventOrigin`:

| `origin` | Что сделало |
| --- | --- |
| `SESSION` | занятие перенесли, сменили тренера или отменили |
| `SERIES` | то же правкой или отменой «это и следующие»: клиент получит одно сообщение о серии |
| `SERIES_MEMBER` | постоянный участник записан, выписан или записан на новое занятие |
| `WAITLIST` | система записала гостя из листа (у `booking.created`) |

Подписчики:

| Подписчик | Реагирует на | Что делает |
| --- | --- | --- |
| `GroupParticipantsSubscriber` (bookings) | `group-session.changed`, `cancelled` | приводит активные записи занятия к нему (время и тренер строк, при отмене - отмена записей `SALON`), публикуя события записей |
| `GroupParticipantsSubscriber` | `group-series.extended` | записывает постоянных участников на новые занятия и открывает их онлайн |
| `WaitlistEnrollmentSubscriber` (bookings) | `booking.cancelled`, `deleted`, `rescheduled`, `updated` с `before.groupSessionId`; `group-session.changed`, `waitlist-changed` | записывает первых в листе, пока хватает мест и отсечка не прошла |
| `GroupSeriesNoticeSender` (client-notifications) | `group-series.enrolled`, `changed`, `ended`, `left` | одно сообщение клиенту на операцию |
| `BookingNoticeSender` | события записи | сообщения о замене тренера, отмене занятия, автозаписи; события с `origin` `SERIES` и `SERIES_MEMBER` сами ничего не шлют |
| `PayrollEarningsSubscriber` (payroll-sync) | `group-session.changed`, `cancelled`, события записей | ставки занятия и каждого пришедшего |
| уведомления сотрудникам | `booking.created` с `origin: WAITLIST`, `abonementRanOut` | колокольчик (раздел 8.2) |
| аудит | `group-session.created`, `changed`, `cancelled` | `GROUP_SESSION_CREATED`, `GROUP_SESSION_UPDATED`, `GROUP_SESSION_CANCELLED` |

Подписчики синхронизируют состояние, а не прибавляют, поэтому порядок и повтор событий не меняют итог. Страховочные
задания:

| Задание | Когда | Что делает |
| --- | --- | --- |
| `GroupParticipantsCron.repair` | каждый час | занятия, где записи расходятся с занятием по времени или тренеру, отменённые с активными записями: та же синхронизация, `warn` в логе |
| `GroupParticipantsCron.fillSessions` | каждый час | занятия серий без постоянных участников |
| `WaitlistEnrollmentCron.repair` | каждый час | занятия, где есть ожидающие, свободные места и отсечка не прошла: автозапись, `warn` в логе |
| `GroupSessionsCron.extendSeries` | 02:00 | серии держат занятия на 12 недель вперёд |
| `GroupSessionsCron.deleteOldWaitlists` | 04:00 | удаляет записи листа старше 30 дней после занятия |

Порядок блокировок записи в занятие - `CLAUDE.md`, раздел «Lock order», шаг 3a; тест `test/group-lock-order.e2e-spec.ts`.
