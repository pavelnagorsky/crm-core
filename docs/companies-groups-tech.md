# Компании и групповые занятия: техпроект

Дата: 2026-12-15. Статус: этапы записи и компания построены 2026-12-17 (этап 1 плана 08), групповые занятия
ещё нет. Сверен с `resources-rental-tech.md` и планом 07 (возможности филиала) 2026-12-17.

Действующий контракт компании - `docs/booking-party-api.md` и `docs/booking-stages-api.md`. Построено иначе, чем
здесь описано:

- `BookingItem.people` нет: в компании у каждого человека своя строка. Поле появится вместе с занятиями и
  арендой.
- Строки строит одна функция `planLines` (`calendar/rules/booking-lines.ts`), без отдельного `BookingItemsWriter`.
- Мастера гостей: `items[].staffId` в кабинете и `preferredStaffIds` онлайн, без `staffByLine`.
- `Service.maxPartySize`, онлайн до 6 человек и 24 строк, в кабинете до 30 строк; комплекс на N человек
  (`ServiceBundle.people`) записывается ровно на N.
- Проверки возможности филиала на ручках (`@RequiresLocationFeature`) в коде ещё нет: она строится вместе с
  занятиями (раздел 9a).

Сверка с кодом перед этапом 3 (2026-12-20), действует вместо текста ниже:

- `BookingItem.people` уже есть (гости ресурса, цена с доплатой за гостя). У занятия `people` - места, цена строки
  равна цене места, умноженной на `people` (раздел 7.1). Формулу выбирает `Service.kind`.
- `BookingItemsWriter` и `staffByLine` не строятся: строки участника строит та же `planLines`.
- `StaffDayLock` выносится из `BookingSlotLockService` первым коммитом этапа 3.
- `LocationHoursService.closedDates` уже есть, серия и генератор берут закрытые дни из него.

Продуктовый план: `crm-frontend/docs/verticals-plan/03-pary-i-gruppy.md` (главный) и `docs/group-sessions-plan.md`.
Здесь только то, как это строить. Продуктовые решения не меняются; вопросы, которые меняют продукт, собраны в
разделе 15.

Перед работой прочитать `CLAUDE.md` (порядок блокировок, события, подписчики) и
`docs/architecture/booking-write-flows.md`.

## 0. Коротко

| Что | Решение |
| --- | --- |
| Порядок строк записи | `BookingItem.stage`: строки этапа начинаются вместе, этап начинается после самой длинной строки прошлого. `Booking.executionMode` удаляется. |
| Компания | `Booking.partySize`; набор услуг повторяется на каждого человека, по строке на человека в каждом этапе. |
| Доля клиента | `BookingItem.clientShare`: строки самого контакта. Личные скидки и абонемент - только на них. |
| Число человек на строке | `BookingItem.people`: места занятия; позже гости ресурса. Цена строки умножается на `people`. |
| Мастера | Внутри движка - по номеру строки. `staffAssignments` по услуге остаётся только для доли клиента в онлайне. |
| Занятие | Новый модуль `group-sessions`: `GroupSession`, `GroupWaitlistEntry`. Участник - обычная запись. |
| Места | Блокировка строки занятия (`FOR UPDATE`) и пересчёт занятых мест под ней. |
| Перенос, тренер, отмена занятия | Событие занятия, подписчик записей приводит участников к состоянию занятия. |
| Лист ожидания | Подписчик под блокировкой занятия записывает первых в очереди, пока есть места и не прошла отсечка. |
| Зарплата тренера | Две ставки в схеме оплаты, своя строка начисления на занятие. |

## 1. Как устроено сейчас

Факты, на которые опирается проект (пути от `src/modules`).

- **Режим записи.** `Booking.executionMode` и `ServiceBundle.executionMode` (`SEQUENTIAL | PARALLEL`). Режим
  читают около 95 мест (по `grep`), основные: `BookingSchedulingService.intervals/itemInterval`, `SlotEngine.starts`
  (`calendar/calculators/slot-engine.ts:55-64`), `checkManualSlot`, `PublicSlotPricingService`,
  `BookingSetupService.selectionStaff`, `normalizeStaffAssignments`, `resolveItemStaffAssignments`,
  `composeBookingItems` (`bookings/rules/booking-composition.rules.ts:126`), `manualIntervalItems`
  (`booking-reschedule.service.ts`), DTO ответов, аудит, событие `booking.created`.
- **Разные мастера.** `assignStaff(items, distinct)` (`calendar/rules/assign-staff.ts`) - паросочетание по
  дополняющим путям, `itemId` уже номер строки. `distinct` сейчас равен «PARALLEL».
- **Уже по номеру строки:** `preferredStaffIds`, `manualItems[]` (`ManualBookingItemDto`), `freeStaffIds[][]`
  в публичных слотах, `ScheduledBooking.items` по `sortOrder`.
- **Ещё по услуге:** `StaffAssignmentDto {serviceId, staffId}`, `normalizeStaffAssignments` (Map по `serviceId`),
  `candidatesByService` в `slot-selection.service.ts:165-196` (дубли услуг схлопываются),
  `requested.get(service.id)` в `booking-scheduling.service.ts:256`, `staffByService[].serviceId`.
- **Занятость.** Время мастера держат строки записей (`BookingOccupancyService.listBooked`), календарные
  события - только блокировки. Двойную запись не даёт advisory-блокировка «мастер + день»
  (`BookingSlotLockService.lockSlots`, ключ `booking-slot`) и перепроверка под ней.
- **Абонемент.** Одна строка - один визит во всех четырёх местах: `AbonementMatcher.match` (`taken + 1`),
  `BookingAbonementService.holdForEdit` (`- 1`), SQL резерва (`abonement-reserve.query.ts`, строка на позицию),
  `planVisitSync` (не больше одного визита на позицию).
- **Цена.** Слои строки `base → staff → list → charged → custom` (`line-quote.interface.ts`), количества у
  услуг нет. Лимит акции на клиента считает визиты, не строки (`countUses`, `'B:' || b.id`).
- **Зарплата.** `visitCommissionLines` - одна линия на строку записи, `lineKey = booking-item:<id>`.
  В `StaffEarning` уже есть `rateAmount` и `quantity`.
- **События записи.** `BookingEventsService.publish` поднимает `Booking.version` и кладёт `after`.
  Подписчики синхронизируются с состоянием (`withSubjectLock`, `advanceMark`, `expectOrderIndependent`).
- **Календарь.** Повтор блокировок - `daysMask` + `repeatUntil` + отменённые вхождения, правило «только это»
  через `CalendarEventCancelledOccurrence`. Карточки записи - по одной на мастера
  (`BookingCalendarReadService.clusters`).
- **Публичный API.** Каталог, мастера и цены - `booking-setup` и `booking-resolve`; слоты - `available-slots`
  и `available-days`; создание - `POST /public/locations/:id/bookings`; управление по ссылке -
  `/public/bookings/me`. Кабинет и виджет держат свои копии типов и шагов: каждое изменение API идёт в оба.

## 2. Схема

Своя миграция на каждый шаг раздела 14, без флагов и старых веток (прод-данных старого режима не держим:
правило «No prod, no compat» в памяти проекта). Ниже схема целиком, по шагам она делится так: шаг 1 - `stage`;
шаг 2 - `people`, `clientShare`, `partySize`, поля услуги и комплекса, удаление `executionMode`; шаг 3 -
занятия и ставки; шаг 5 - лист ожидания и отсечка.

### 2.1 Запись и строки

```prisma
model Booking {
  // executionMode удаляется
  partySize      Int     @default(1) @db.SmallInt   // сколько человек; CHECK 1..50
  groupSessionId String?                             // участник занятия
  groupSession   GroupSession? @relation(fields: [groupSessionId], references: [id], onDelete: NoAction)
  /// Создана автозаписью из листа ожидания. Пишется при создании, едет в `after` событий.
  fromWaitlist   Boolean @default(false)

  // Обычного @@index([groupSessionId]) нет. Raw SQL, два частичных индекса:
  // Booking_group_session_idx (groupSessionId) WHERE groupSessionId IS NOT NULL AND deletedAt IS NULL - счёт мест;
  // Booking_group_client_uq UNIQUE (groupSessionId, clientId) WHERE groupSessionId IS NOT NULL
  //   AND clientId IS NOT NULL AND deletedAt IS NULL AND status IN (<OCCUPYING_BOOKING_STATUSES>).
  // FK groupSessionId - ON DELETE NO ACTION: при каскадном удалении филиала проверка откладывается до конца
  // оператора и не мешает каскаду, а удалить занятие с записями нельзя.
}

model BookingItem {
  stage       Int     @default(0) @db.SmallInt   // CHECK stage >= 0
  people      Int     @default(1) @db.SmallInt   // CHECK people >= 1
  clientShare Boolean @default(true)            // одно из мест строки - сам контакт
}
```

- `partySize` хранится для показа (списки, SMS, календарь) и всегда равен `max по этапам (сумма people)`.
  Строки сейчас пишут несколько путей (`BookingStore.insert`, перенос, пересчёт цены, снятие абонемента), поэтому
  запись строк сводится в один `BookingItemsWriter` (`bookings/services/write/booking-items.writer.ts`): он
  пишет строки, пересчитывает `partySize` (`partySizeOf` в `booking-party.rules.ts`) и проверяет инвариант доли
  клиента. Тест путей по образцу `booking-event-paths.spec` ловит путь, который пишет строки мимо него
  (`booking-items-writer-paths.spec`, раздел 13.4).
- **Места занятия считаются из строк, не из `partySize`:** `SUM(BookingItem.people)` активных записей занятия.
  Даже если какой-то путь забыл пересчитать `partySize`, место не продастся дважды.
- **Один клиент - одна запись на занятие:** частичный уникальный индекс `Booking_group_client_uq`. Двойной
  клик с разными ключами, ручное добавление поверх постоянной записи и автозапись того, кто уже записался сам,
  упираются в базу (`BOOKING_GROUP_CLIENT_EXISTS`). Запись без клиента (анонимная) индекс не трогает.
- `groupSessionId` стоит на записи, а не на строке: участник занятия - одна запись на одно занятие. Строки
  участника всегда в этапе 0 и наследуют время и тренера занятия.
- **Инвариант доли клиента:** в каждом этапе, где есть строки, ровно одна строка `clientShare`. Строка может
  быть на несколько человек (`people` > 1): одно её место - сам контакт, остальные - гости.
- **Как в плане 03:** участник занятия с гостями - одна строка с `people` = числу мест. Так же будет устроена
  бронь ресурса на N гостей (план 02). Абонемент и акции по клиенту ложатся на одно место строки, цена делится
  на «место клиента» и «места гостей» в `PriceBook` (раздел 7). Правило «разные мастера в этапе» относится к
  исполнителям строк, а не к числу людей: строка на 3 места - один исполнитель.
- Индекс `(bookingId, stage)` не нужен: строки записи читаются целиком.

### 2.2 Каталог

```prisma
enum ServiceKind { INDIVIDUAL GROUP }

model Service {
  kind              ServiceKind @default(INDIVIDUAL)
  /// Индивидуальная: «Можно записать несколько человек сразу, до N»; null - выключено. CHECK 2..20.
  maxPartySize      Int?        @db.SmallInt
  /// Групповая: мест на занятии по умолчанию. CHECK 1..200; обязательно для GROUP (CHECK).
  groupSeats        Int?        @db.SmallInt
  /// Групповая: мест в одной записи. По умолчанию 1. CHECK 1..20.
  seatsPerBooking   Int         @default(1) @db.SmallInt
}

model ServiceBundle {
  /// «На N человек», ровно N; null - обычный комплекс. CHECK 2..10.
  people Int? @db.SmallInt
  // CHECK (pricingMode <> 'FIXED' OR people IS NOT NULL OR <как сейчас>)
}
```

- Лимиты онлайна (компания до 6, мест в записи до 4) - константы `PUBLIC_PARTY_MAX = 6`,
  `PUBLIC_SEATS_MAX = 4` в `bookings/constants/party.constants.ts`. Кабинет ограничен только настройкой услуги.
- Групповая услуга не входит в комплексы (`SERVICE_BUNDLE_GROUP_SERVICE`) и не берёт `maxPartySize`.
- **С арендой** (`resources-rental-tech.md`): `kind = GROUP` только у `performerKind = PERSON` и
  `durationMode = FIXED`. У услуги ресурса `maxPartySize` - число мест в записи («Несколько столов - до 2»), строка
  на место; вместе с гостями (`peopleMax > 1`) не бывает. CHECK в базе, ошибка 400 `SERVICE_PARTY_MODE_CONFLICT`.
  Гости на ресурсе - свои поля `peopleMax`/`peopleIncluded`/`extraPersonPrice`.
- `kind` задаётся при создании и не меняется, как `performerKind` и `durationMode` (триггер, 400
  `SERVICE_KIND_LOCKED`). В форме - «Нельзя изменить после создания».
- Представление `ServiceCatalogView` не меняется: длительность комплекса по-прежнему считается из
  `ServiceBundle.executionMode`, число людей длительность не меняет.
- Комплекс сохраняет `executionMode` как настройку («по очереди / одновременно»), из неё строятся этапы
  (раздел 3.2). Рассматривали заменить на `ServiceBundleItem.stage`: это шире, чем нужно продукту сейчас, отложено.

### 2.3 Занятия

```prisma
enum GroupSessionStatus { SCHEDULED CANCELLED }

model GroupSession {
  id          String             @id @default(uuid())
  locationId  String
  serviceId   String
  staffId     String
  /// Серия, по правилу которой создано занятие; null - разовое занятие.
  seriesId    String?
  /// Дата правила, которую занимает занятие (день филиала). Перенос «только это» её не меняет, поэтому
  /// генератор не создаст дату заново ни после переноса, ни после отмены.
  seriesDate  DateTime?          @db.Date
  /// Когда занятие открыто для онлайн-записи. null, пока генератор не записал постоянных участников (6.3).
  openedAt    DateTime?
  startAt     DateTime
  endAt       DateTime
  seats       Int                @db.SmallInt          // CHECK 1..200
  status      GroupSessionStatus @default(SCHEDULED)
  cancelledAt DateTime?
  cancellationReason String?     @db.VarChar(1000)
  /// +1 на каждое событие занятия, только в GroupSessionEventsService.publish.
  version     Int                @default(0)
  createdByUserId String?
  createdAt   DateTime           @default(now())
  updatedAt   DateTime           @updatedAt

  location  Location           @relation(fields: [locationId], references: [id], onDelete: Cascade)
  service   Service            @relation(fields: [serviceId], references: [id], onDelete: Restrict)
  staff     Staff              @relation(fields: [staffId], references: [id], onDelete: Restrict)
  bookings  Booking[]
  waitlist  GroupWaitlistEntry[]
  earnings  StaffEarning[]
  series    GroupSeries?       @relation(fields: [seriesId], references: [id], onDelete: Restrict)

  // CHECK ("endAt" > "startAt")
  @@index([locationId, startAt])
  @@index([staffId, endAt])          // listHeld: endAt > from, как у BookingItem
  // Raw SQL: GroupSession_public_idx (locationId, startAt) WHERE status = 'SCHEDULED' - публичный список.
  @@unique([seriesId, seriesDate])  // одна дата правила - одно занятие, отменённое тоже
  @@index([seriesId, startAt])
  @@index([serviceId, startAt])
}

enum GroupSeriesStatus { ACTIVE ENDED }

model GroupSeries {
  id              String   @id @default(uuid())
  locationId      String
  serviceId       String
  staffId         String
  /// Правило: дни недели 1..7 (пн..вс), время суток филиала, длительность, места.
  weekdays        Int[]    @db.SmallInt       // CHECK непусто, значения 1..7, без повторов
  startMinute     Int      @db.SmallInt       // минуты от полуночи, CHECK 0..1439
  durationMinutes Int      @db.SmallInt
  seats           Int      @db.SmallInt       // CHECK 1..200
  startsOn        DateTime @db.Date
  /// Последний день серии; null - без даты окончания.
  endsOn          DateTime? @db.Date          // CHECK endsOn >= startsOn
  /// До какого дня включительно занятия уже созданы.
  generatedUntil  DateTime @db.Date
  status          GroupSeriesStatus @default(ACTIVE)
  version         Int      @default(0)
  createdByUserId String?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  location Location @relation(fields: [locationId], references: [id], onDelete: Cascade)
  service  Service  @relation(fields: [serviceId], references: [id], onDelete: Restrict)
  staff    Staff    @relation(fields: [staffId], references: [id], onDelete: Restrict)
  sessions GroupSession[]
  members  GroupSeriesMember[]

  // Raw SQL: GroupSeries_generate_idx (generatedUntil) WHERE status = 'ACTIVE' - выборка генератора.
  @@index([locationId, status])
}

enum GroupSeriesMemberStatus { ACTIVE LEFT }

/// Постоянный участник: записан на группу, а не на одно занятие.
model GroupSeriesMember {
  id         String   @id @default(uuid())
  seriesId   String
  clientId   String
  partySize  Int      @db.SmallInt            // CHECK 1..20
  /// С какого дня записан; занятия раньше не трогаются.
  fromDate   DateTime @db.Date
  status     GroupSeriesMemberStatus @default(ACTIVE)
  leftAt     DateTime?
  createdByUserId String?
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt

  series GroupSeries @relation(fields: [seriesId], references: [id], onDelete: Cascade)
  client Client      @relation(fields: [clientId], references: [id], onDelete: Cascade)

  // Raw SQL: GroupSeriesMember_active_uq (seriesId, clientId) WHERE status = 'ACTIVE'.
  @@index([clientId])
}

enum GroupWaitlistStatus { WAITING ENROLLED LEFT REMOVED FAILED }

model GroupWaitlistEntry {
  id          String   @id @default(uuid())
  sessionId   String
  locationId  String
  clientId    String?
  phone       String   @db.VarChar(30)
  firstName   String   @db.VarChar(100)
  lastName    String   @db.VarChar(100)
  email       String?  @db.VarChar(254)
  seats       Int      @db.SmallInt            // CHECK 1..20
  status      GroupWaitlistStatus @default(WAITING)
  failReason  String?  @db.VarChar(64)         // код ошибки при FAILED
  bookingId   String?  @unique                 // запись, созданная автозаписью
  channel     BookingChannel
  // phone хранится нормализованным, как Booking.clientPhone (normalizePhone).
  session     GroupSession @relation(fields: [sessionId], references: [id], onDelete: Cascade)
  location    Location     @relation(fields: [locationId], references: [id], onDelete: Cascade)
  client      Client?      @relation(fields: [clientId], references: [id], onDelete: SetNull)
  booking     Booking?     @relation(fields: [bookingId], references: [id], onDelete: SetNull)
  bookingPageId   String?
  bookingWidgetId String?
  idempotencyKey  String @db.VarChar(36)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@unique([locationId, idempotencyKey])
  @@index([sessionId, status, createdAt])
  // Raw SQL: GroupWaitlistEntry_waiting_phone_uq (sessionId, phone) WHERE status = 'WAITING':
  // вышедший или записанный и потом отменивший может встать снова.
}
```

- **Серия - правило плюс созданные по нему занятия.** Правило (`GroupSeries`) нужно только генератору для
  будущих дат. Время, тренер и места хранятся у каждого занятия, поэтому правка «это и следующие» меняет
  занятия с этого и само правило, а прошлые занятия не задевает. Серия не разрезается.
- **Постоянный участник - строка `GroupSeriesMember`,** а не набор записей. Генератор записывает его на каждое
  новое занятие, поэтому серия без даты окончания не теряет участников.
- Метка «Постоянно» в окне занятия - участник с активной `GroupSeriesMember` этой серии; «Выписать из группы» только у него.
- Статусы листа: `WAITING` ждёт, `ENROLLED` записан, `LEFT` вышел сам, `REMOVED` убрал администратор,
  `FAILED` автозапись не удалась (причина в `failReason`, например чёрный список). Истечение не хранится:
  запись `WAITING` после начала занятия просто не показывается и не обрабатывается.
- Тренер, услуга и филиал - внешние ключи `Restrict`/`Cascade`: удаление сотрудника с будущими занятиями
  упирается в FK, как с записями (`staff.service.ts`), и UI предлагает заменить тренера. Деактивация тренера
  или снятие с него услуги не трогает уже созданные занятия: администратор видит их в «Требует внимания»
  (как записи неактивного мастера). Деактивированная групповая услуга перестаёт показываться онлайн, её
  занятия остаются.
- **Окно генерации.** Занятия создаются на `GROUP_SERIES_HORIZON_DAYS = 84` дня вперёд (12 недель), остальное
  досоздаёт ночная задача (6.1). Дата окончания необязательна; с ней генератор не выходит за `endsOn`.
- Даты правила считает чистая функция `seriesDates(rule, from, to, timezone)` в
  `group-sessions/rules/series-dates.rules.ts`: правило «по дням недели», переход на летнее время по зоне
  филиала. Других потребителей нет, поэтому общий модуль не заводится; функция без зависимостей, её можно
  вынести, если понадобится.
- В календаре занятие - свой тип события (раздел 9), не `CalendarEvent`. Занятость тренера читается так же, как
  строки записей: через отдельный read-модуль (раздел 4.2).
- `Location.waitlistCutoffMinutes Int @default(120)` (CHECK 0..1440) - отсечка автозаписи из листа ожидания.
  Добавляется в `LOCATION_SETTINGS_SELECT`, `location.fields.ts`, DTO настроек и публичный DTO филиала.

### 2.4 Зарплата

```prisma
model StaffCompensationPlan {
  groupSessionRate  Decimal? @db.Decimal(10, 2)   // за проведённое занятие
  groupAttendeeRate Decimal? @db.Decimal(10, 2)   // за каждого пришедшего
}
enum StaffEarningSource { ..., GROUP_SESSION }
enum StaffEarningType   { ..., GROUP_SESSION_RATE, GROUP_ATTENDEE_RATE }
model StaffEarning { groupSessionId String? ; @@index([groupSessionId]) }
```

Две строки на занятие, у каждой свои `rateAmount` и `quantity`: `group-session:<id>:session` (ставка × 1) и
`group-session:<id>:attendees` (ставка × пришедшие). CHECK `lineKey` расширяется на источник `GROUP_SESSION`.
Источник добавляется в `PayrollFailedSource` и в превью поправок закрытого периода.

### 2.5 Перенос данных

- `stage`: у записей `PARALLEL` все строки 0. У `SEQUENTIAL` - плотный ранг по `startAt` строки (0, 1, 2...),
  а не по `sortOrder`: хранимое время после правок и ручного конца - источник правды, `sortOrder` бывает
  неплотным. Строки с одинаковым `startAt` в `SEQUENTIAL` попадают в один этап.
- Проверка в той же миграции, три правила: строки этапа `k+1` начинаются не раньше конца самой поздней
  строки этапа `k`; в одном этапе нет двух строк одного мастера (одинаковый `startAt` у `SEQUENTIAL`); у
  `PARALLEL` все строки начинаются одновременно (ручное время могло их развести). Нарушение - миграция падает
  (`RAISE EXCEPTION` со списком id записей), ничего не применяется.
- До выкладки тот же запрос прогоняется на дампе stage (`docs/backups.md`) как выборка: проблемные записи
  правятся руками, потом миграция.
- `people = 1`, `clientShare = true`, `partySize = 1` у всех существующих строк и записей.
- `Booking.executionMode` удаляется не в шаге 1, а миграцией шага 2: пока его читает старый код, откат шага 1
  возможен. Сиды (`scripts/seed/seeds/*.mjs`) правятся в том же коммите.

## 3. Этапы

### 3.1 Правило

- Строки этапа `s` начинаются в `stageStart(s)`. `stageStart(0) = startAt`,
  `stageStart(s+1)` = самый поздний конец интервала строк этапа `s`. Интервал строки - правило `lineInterval`
  из `resources-rental-tech.md` (5.1): выбранная длительность плюс перерыв, обрезанный концом смены. Своей
  суммы «длительность + перерыв» здесь нет.
- Мастера разные только внутри этапа. Между этапами мастер может продолжить.
- Номера этапов плотные: 0..k без пропусков. Нормализует `normalizeStages(items)` после любой правки состава.
- Порядок строк внутри этапа не влияет ни на время, ни на подбор: результат зависит только от множества строк
  этапа (тест на перестановки, раздел 13.1).

Одна чистая функция в `calendar/rules/stage-layout.ts` (календарь владеет правилами подбора мастеров):

```ts
// Смещения этапов в минутах и длина визита; строки даны в порядке записи.
export function stageLayout(lines: StageLine[]): { offsets: number[]; envelope: number };
```

Её используют все потребители режима из раздела 1:

| Где | Было | Станет |
| --- | --- | --- |
| `BookingSchedulingService.intervals/itemInterval` | курсор или общий старт | `stageLayout` |
| `SlotEngine.starts` | `start = parallel ? 0 : offset` | `start = offsets[stage]`, `envelope` из раскладки |
| `assignStaff(items, distinct)` | `distinct = PARALLEL` | вызов по каждому этапу с `distinct = true` |
| `checkManualSlot`, `PublicSlotPricingService.getSlots` | режим | этапы строк |
| `composeBookingItems` | `closeUp` или старт записи | новая строка - новый этап в конце или указанный этап; пустые этапы схлопываются |
| `manualIntervalItems` (ручной конец) | доли по строкам или весь интервал | доли по этапам: этап получает долю по своей длине, его строки - весь интервал этапа |
| `BundleMetrics`, `booking-staffing-preview` | сумма или максимум | `stageLayout(...).envelope` |
| `BookingSetupService.selectionStaff` | «мастер на услугу» при PARALLEL | «мастер на строку» при любом этапе с 2+ строками |

- **Подбор по этапам.** `assignStaff` вызывается для каждого этапа отдельно. Это не теряет решений:
  этапы не пересекаются по времени, поэтому выбор в одном этапе не ограничивает другой. Предпочтения
  «наименее загруженный» и «как в прошлый раз» работают внутри этапа.
- **Перенос** (`shiftItems`, `rescheduleStarts`) сдвигает все строки на одну дельту и от режима не зависит.
  `hasStaffOverlap` проверяет интервалы и тоже не меняется.

### 3.2 Из чего строятся этапы

Чистая функция `bookings/rules/booking-lines.rules.ts`:

```ts
export function buildLines(input: {
  services: ServiceSnapshot[];          // в порядке выбора
  bundle?: { executionMode; people: number | null };
  partySize: number;                     // 1 - как сейчас
  groupSession?: { seats: number };      // только для участника
}): PlannedLine[];                       // { serviceId, stage, people, clientShare, index }
```

| Случай | Строки |
| --- | --- |
| Услуги без компании | этап на услугу (как сейчас «по очереди»), `clientShare` у всех |
| Комплекс «по очереди» | этап на услугу |
| Комплекс «одновременно» | все услуги в этапе 0 |
| Компания N, услуги A, B | этап A: N строк, этап B: N строк; первая строка каждого этапа `clientShare` |
| Комплекс «на N человек», «одновременно» | этап 0: N × каждая услуга |
| Комплекс «на N человек», «по очереди» | каждый этап: N строк своей услуги |
| Участник занятия, 3 места | этап 0: одна строка `people 3, clientShare` |
| Услуга ресурса с гостями (`peopleMax > 1`), 6 человек | одна строка `people 6, clientShare`, а не строка на человека (`resources-rental-tech.md`, 6) |

- Комплекс «на N» ставит `partySize = N` сам; счётчик «Сколько вас» к нему не применяется.
- Кабинет может прислать строки явно (`items[]` с `stage`), тогда `buildLines` не вызывается, а проверяется
  `validateLines`: плотные этапы, инвариант доли клиента, услуги активны, у групповой записи ровно этап 0.
- Лимит строк: `MULTI_SERVICE_MAX_ITEMS` (10) удаляется. Вместо него `BOOKING_MAX_LINES = 30` в кабинете и
  `PUBLIC_MAX_LINES = 24` онлайн (6 человек × 4 услуги). Больше - `BOOKING_TOO_MANY_LINES`.
- `items[].stage` обязателен, когда кабинет присылает строки явно: забытый этап не должен тихо сделать все
  строки одновременными. `@default(0)` у столбца снимается следующей миграцией после заполнения.
- Комплекс «на N, по очереди»: каждый этап - N строк одной услуги. `bundle-allocation.calculator.ts` делит
  цену комплекса по строкам с учётом `people`. `FIXED`-комплекс без `people` при `partySize > 1` -
  `BOOKING_PARTY_NOT_ALLOWED`.

### 3.3 Мастера по номеру строки

- Внутри ядра мастер строки - `lineStaff: (string | null)[]` по номеру строки. `normalizeStaffAssignments`
  заменяется на `lineStaffRequest(lines, input)`, который отдаёт этот массив.
- **Кабинет** присылает мастера в `items[i].staffId` (уже есть). `staffAssignments` по услуге из ручного
  создания удаляется.
- **Онлайн** гость выбирает мастера только себе. `staffAssignments` по `serviceId` остаётся и означает строки
  `clientShare`: у доли клиента каждая услуга одна, ключ однозначен. Остальным строкам мастера подбирает система.
- **Правка записи** уже адресует строки по `bookingItemId` (`BookingItemStaffAssignmentDto`).
- `candidatesByService` остаётся картой по `serviceId`: кандидаты услуги одинаковы для всех её строк. Меняется
  только то, что строки берут кандидатов по своей услуге, а не схлопываются в одну.
- `staffByService` в `booking-resolve` переименовывается в `staffByLine` (по строке: `index`, `serviceId`,
  `stage`, `clientShare`, кандидаты).
- `BOOKING_PARALLEL_STAFF_REQUIRED` и `BOOKING_STAFF_ASSIGNMENT_OVERLAP` формулируются по этапу: один мастер на
  две строки одного этапа.

## 4. Модули и зависимости

### 4.1 Новые модули

| Модуль | Владеет | Импортирует |
| --- | --- | --- |
| `group-sessions` | `GroupSession`, `GroupWaitlistEntry`; команды занятий и серий, блокировка мест, лист ожидания, события занятия | `calendar` (свободен ли тренер, блокировка «тренер + день»), `services` (каталог), `staff`, `booking-occupancy` (занятые места), `domain-events` |
| `group-session-occupancy` | только чтение: интервалы занятий тренеров, есть ли будущие занятия услуги. Лежит в `group-sessions/group-session-occupancy.module.ts`, как `bookings/booking-occupancy.module.ts` | ничего, кроме базы |

- `calendar` импортирует `group-session-occupancy`, как сейчас `booking-occupancy`. Цикла нет:
  read-модуль не зависит от календаря.
- `bookings` импортирует `group-sessions` (`GroupSessionsFacade`): блокировка занятия, его данные, отметка
  записи из листа ожидания.
- `group-sessions` не импортирует `bookings`. Всё, что должно случиться с записями участников после правки
  занятия, делает подписчик `bookings` (раздел 8). Так сохраняется правило «реакции другого модуля - через
  события».
- Занятые места считает `BookingOccupancyService.seatsTaken(sessionIds, tx?)`: `SUM(BookingItem.people)`
  строк активных записей занятия (статусы из `OCCUPYING_BOOKING_STATUSES`, без удалённых). Это таблицы
  `bookings`, поэтому запрос живёт в его read-модуле.
- Свободные места - одна чистая функция `seatsAvailability({ seats, taken, waiting, cutoffPassed })` в
  `group-sessions/rules/seats.rules.ts`: отдаёт `free`, `heldForWaitlist`, `seatsLeft`. Её вызывают проверка
  под блокировкой, окно занятия и публичный список: правило 6.2 п. 5 живёт в одном месте.
- Чтения, которые соединяют занятие и записи (окно занятия, публичный список занятий, дни с занятиями,
  занятия для переноса по ссылке), собирает `bookings`: кабинетные - `bookings/services/read/group-session-window.service.ts`,
  публичные - `bookings/services/read/public-group-sessions.service.ts` (раздел 16). `group-sessions` отдаёт только
  свои таблицы через `GroupSessionsFacade`, `GroupSeriesFacade` и `GroupWaitlistFacade`; правила
  `group-sessions/rules` наружу не выходят (отсечка листа - `GroupWaitlistFacade.isOpen` и `openUntil`).
- Тип услуги (индивидуальная или групповая) не меняется никогда: `PUT` услуги с `serviceKind` - 400
  `SERVICE_KIND_LOCKED`. Проверка будущих занятий не нужна.
- Блокировка «мастер + день» выносится из `BookingSlotLockService` в `calendar`: `StaffDayLock.lock(tx, pairs)`
  с тем же ключом `booking-slot`. Её берут и записи, и занятия: индивидуальная запись и занятие тренера не
  проскочат одновременно.

### 4.2 Занятость тренера

- Занятие держит время тренера целиком: `GroupSessionOccupancyService.listHeld({staffIds, startAt, endAt,
  excludeSessionIds}, tx?)` - занятия `SCHEDULED`.
- `CalendarAvailabilityService` и `findUnavailableSlot` читают оба источника. Индивидуальную запись поверх
  занятия система не даст; причина для `checkManualSlot` - новое значение `GROUP_SESSION`.
- Смена тренеру для занятия не нужна: занятие само рабочее время. Индивидуальные записи по-прежнему требуют
  смены.
- **Строки участников время не держат.** Иначе 12 участников дали бы 12 конфликтов и конфликт с самим
  занятием. Каждый потребитель строк решает это явно:

| Потребитель | Решение |
| --- | --- |
| `BookingOccupancyService.listBooked` (подбор, конфликты) | строки участников исключаются, время держит занятие |
| `BookingStaffLoadService.dayLoads`, `lastAssignedAt` («наименее загруженный») | занятие считается одним визитом тренера, строки участников исключаются |
| `occupancy-read.service.listLoad` (аналитика загрузки и выручки) | загрузка занятий - по местам: занято / мест (макет B18 «41 место из 66»); индивидуальные записи тренера - по времени, как сейчас; выручка - из строк участников |
| `staff-insights`, агрегаты по `BookingItem.staffId` | часы - из занятий, выручка и визиты - из строк |
| `blockConflicts`, `visitsOverlapping` (блокировки времени) | видят занятие; участники - не 12 визитов |
| `CalendarViewFacade` | занятие - одна карточка, участники не показываются |

- **Пути записи, где участник пропускает подбор и проверку занятости.** Одно правило
  `isSessionParticipant(booking)` в `bookings/rules/group-participant.rules.ts`, его зовут: создание
  (`VisitGuardsService.holdTeam`: без `hasStaffOverlap`, `slotTaken`, `findUnavailableSlot`), восстановление
  (`assertRestorable`: без «мастер + день» и занятости, места проверяются по 6.2), пересчёт цены,
  `validateLines` и проверка `BOOKING_STAFF_ASSIGNMENT_OVERLAP`, синхронизация участников `GroupParticipantsSyncService` (8.1). Общий `PUT` для
  участника запрещён (6.4). На каждый путь - тест (13.4).
- Готовность к публикации и «Запуск филиала» - одно правило `hasWork` в `booking-channels/rules/location-open.ts`
  (`resources-rental-tech.md`, 4.2): смена исполнителя, ресурс с услугой при часах филиала или будущее занятие.
  Факты читает `LocationOpennessService`; экран запуска берёт готовый ответ у `LocationOpennessService.launchFacts`.
  Студия только с группами смен не заводит.

## 5. Компания: потоки

### 5.1 Онлайн

- `booking-setup`: у услуги `maxPartySize` (обрезан до `PUBLIC_PARTY_MAX`), у комплекса `people`.
- `booking-resolve`, `pricing`, `available-slots`, `available-days`, создание: новое поле `partySize`
  (1 по умолчанию; больше 1 - только если все выбранные услуги разрешают, иначе `BOOKING_PARTY_NOT_ALLOWED`;
  комплекс «на N» - только `partySize` = N или пусто). Услуга людей разрешает до `min(maxPartySize,
  PUBLIC_PARTY_MAX)`, услуга ресурса с гостями - до `peopleMax` (своя ветка, `resources-rental-tech.md`, 6), услуга
  ресурса «Несколько столов» - как услуга людей, строка на место.
- Слоты: `SlotEngine` получает строки из `buildLines`. Время показывается, только если на каждом этапе есть
  нужное число разных свободных мастеров. Ответ `staffIds` - по номеру строки, гость присылает его как
  `preferredStaffIds` (как сейчас).
- Цена слота - сумма строк. Абонементы и личные акции в публичной цене слота не участвуют (как сейчас),
  в `pricing` - только на долю клиента.
- `bookingRequestHash` и `expectedTotal` включают `partySize`.
- Отмена по ссылке - вся запись. Перенос по ссылке двигает все строки (`shiftItems`) и заново подбирает
  свободных, если старые заняты: как сейчас для «любого мастера».

### 5.2 Кабинет

- `ManualCreateBookingDto`: `partySize` и `items[]` с `stage`. Кабинет присылает строки явно (раздел 3.2),
  счётчик «× 2» на клиенте разворачивается в строки через `booking-resolve`.
- `booking-resolve` для кабинета принимает `partySize` и отдаёт `staffByLine` и предложенных мастеров по строкам.
- Правка состава идёт через `PUT .../bookings/:id { addItems, removeItemIds }` (`UpdateBookingDto.addItems`;
  `POST .../items` - это товары, он не меняется). Новая строка получает `stage?` (по умолчанию - новый этап в
  конце) и `clientShare` не принимает: новые строки - гости, кроме случая, когда в этапе нет строки клиента.
- Удаление строки «один не пришёл»: путь удаления строки уже есть. После него `normalizeStages` и
  `partySizeOf`. Удалить последнюю строку `clientShare` этапа, где остаются гости, нельзя:
  `BOOKING_CLIENT_SHARE_REQUIRED` (ошибка подскажет удалить строку гостя).

### 5.3 Отображение

- `BookingResponseDto`, `ClientBookingResponseDto`: `executionMode` убирается, у строк появляются `stage`,
  `people`, `clientShare`, у записи - `partySize`.
- Тексты (SMS, письма, «Ваша запись») склеивают одинаковые строки одного этапа: «Маникюр · 2 человека».
  Строка ресурса с гостями - «Сауна · 2 ч · 6 человек». Слово для числа людей везде «человек» («2 чел.» в
  календаре), «гость» - только в доплате и в подписи строки «для гостя».
  Функция `groupLinesForText(items)` в `client-notifications/rules/booking-lines-text.rules.ts`, её использует
  `booking-email.rules.ts`. В SMS услуг нет и сейчас, переменная не добавляется.

## 6. Групповые занятия: потоки

### 6.1 Расписание

- **Создание:** `POST /locations/:locationId/group-sessions`
  `{ serviceId, staffId, startAt, durationMinutes?, seats?, repeat?: { weekdays: number[], until? } }`.
  С `repeat` создаётся `GroupSeries` и занятия на окно генерации; `until` нет - серия без даты окончания.
  - Услуга `GROUP`, тренер её выполняет и активен.
  - `durationMinutes` по умолчанию из услуги, `seats` - из `groupSeats`.
  - Одна транзакция: блокировки «тренер + день» всех дат в порядке даты, затем одна пакетная проверка
    занятости тренера на весь диапазон серии (записи, блокировки, другие занятия), а не `findUnavailableSlot`
    на каждую дату. Конфликт - `GROUP_SESSION_STAFF_BUSY` со списком дат. Проверяется окно генерации:
    дальние даты проверит генератор.
  - Тренер должен выполнять услугу: иначе `GROUP_SESSION_STAFF_NO_SERVICE`.
  - **Закрытые дни филиала** (особые часы без рабочего дня, `LocationHoursService.closedDates`) серия пропускает, как и
    генератор. Разовое занятие на закрытую дату - 409 `GROUP_SESSION_LOCATION_CLOSED`. Закрытие, добавленное
    позже, занятий не отменяет: окно особых часов показывает их в конфликтах (`resources-rental-tech.md`, 4.3),
    администратор отменяет сам.
  - Режима «создать без занятых» нет: администратор видит даты и меняет время или тренера (вопрос 15.4).
  - Создание занятий публикует `group-session.created` на каждое занятие; событий записей нет.
- **Правка:** `PUT /locations/:locationId/group-sessions/:id`
  `{ scope: 'THIS' | 'FOLLOWING', startTime?, durationMinutes?, staffId?, seats?, expectedVersion }`.
  - `FOLLOWING` трогает занятия с тем же `seriesId` и `startAt >=` этого занятия, только `SCHEDULED` и ещё
    не начавшиеся. Серия не разрезается: «это и следующие» всегда считается от выбранного занятия. Время в
    `FOLLOWING` задаётся временем суток, дата каждого занятия сохраняется.
  - Одна транзакция на всю правку: занятия блокируются по `startAt`, затем блокировки «тренер + день»
    (раздел 10). Счётчиков номера эта транзакция не берёт, поэтому правка всего окна генерации (12 недель) допустима.
  - Начавшееся или прошедшее занятие не правится и не отменяется: `GROUP_SESSION_CLOSED`. Записи
    участников прошедших занятий подписчик не трогает.
  - Места нельзя сделать меньше занятых: `GROUP_SESSION_SEATS_BELOW_TAKEN` (с числом занятых).
  - Новое время или тренер проверяются так же, как при создании.
  - `FOLLOWING` меняет и правило серии (`GroupSeries`, блокировка строки серии перед занятиями). Генератор
    создаёт следующие даты уже по новому правилу.
  - **Дни недели** меняются только в `FOLLOWING` (`weekdays?`): занятия с этого на выпавших днях отменяются,
    на новых днях создаются до `generatedUntil` и получают постоянных участников. Клиентам одно сообщение на
    всю правку («Йога с 12 декабря по вт и чт в 19:00»).
- **Отмена:** `POST .../group-sessions/:id/cancel` `{ scope, reason?, expectedVersion }`. Ставит `CANCELLED`,
  публикует событие; записи участников отменяет подписчик (раздел 8.1). Отменённое занятие не
  восстанавливается: «вернуть» - создать заново. Отменённое занятие остаётся в базе и занимает свою дату
  правила, поэтому генератор праздник заново не создаст. `FOLLOWING` у отмены завершает серию: `endsOn` -
  день перед этим занятием, статус `ENDED`, постоянные участники остаются в истории.
- **Дата окончания:** `PUT .../group-series/:seriesId` `{ endsOn: date | null, expectedVersion }`. Раньше
  созданных занятий - те, что позже, отменяются как отмена `FOLLOWING`; позже или `null` - генератор
  продолжит.
- **Генератор** (`GroupSeriesGenerator`, pg-boss по расписанию раз в сутки и сразу после создания серии,
  правки дат и дней):
  - выбирает серии `ACTIVE` с `generatedUntil < сегодня филиала + 84`;
  - даты из `seriesDates` минус закрытые дни филиала; пропущенная дата не создаётся и позже;
  - одна транзакция на серию: строка серии `FOR UPDATE`, даты из `seriesDates` от `generatedUntil + 1`, вставка
    занятий `ON CONFLICT (seriesId, seriesDate) DO NOTHING`, новый `generatedUntil`. Повтор задачи ничего не
    дублирует;
  - **тренер занят** в новую дату (запись, блокировка тренера или всего филиала, другое занятие): занятие всё равно создаётся, в
    «Требует внимания» появляется «Анна занята 14 марта в 18:00» (чтение пересечений занятий с занятостью
    тренера на 12 недель, то же покрывает отпуск, добавленный позже). Ошибку ночью показать некому, а
    пропуск даты молча лишил бы участников занятия;
  - занятия без постоянных участников создаются открытыми (`openedAt = now`), с участниками - закрытыми для
    онлайна до записи участников (6.3);
  - публикует `group-session.created` на каждое занятие и одно `group-series.extended` с их id.
- **Превью:** `GET .../group-sessions/:id/change-preview?scope&...` - сколько занятий и участников заденет
  правка или отмена, какие даты конфликтуют. Окно подтверждения строится из него.
- `expectedVersion` - для одного занятия. Для `FOLLOWING` проверяется версия занятия, с которого начали;
  остальные блокируются и меняются по текущему состоянию.
- Удаления занятия нет: только отмена. Занятие без участников можно отменить без SMS - их некому слать.

### 6.2 Запись участника

Участник - обычная запись. Путь создания общий (`BookingCommands`), меняются шаги.

1. **Подготовка** (`BookingCreatePreparation`): по `groupSessionId` читается занятие
   (`GroupSessionsFacade.forBooking`): услуга, тренер, время, статус, `version`. `buildLines` строит строки
   этапа 0. Цена - как у обычной записи на это время к этому тренеру (уровень, наценки, акции).
2. **Транзакция**, порядок блокировок (раздел 10):
   - ключ запроса, акции, абонементы - как сейчас;
   - **занятие** `GroupSessionsFacade.lockForSeats(tx, sessionId)` - `SELECT ... FOR UPDATE`;
   - под блокировкой сверяются поля, от которых зависит цена и строки: `staffId`, `startAt`, `serviceId`,
     `status`. Не версия: события листа ожидания и мест версию не меняют, лишних повторов нет. Расхождение -
     откат всей транзакции и новая попытка с новой подготовкой (`withTransactionRetry`), после второй -
     409 `GROUP_SESSION_CONCURRENT_UPDATE`. Повторно брать блокировки шагов 2-3 внутри той же транзакции
     нельзя;
   - проверки под блокировкой: статус `SCHEDULED`, занятие не началось (онлайн: окно записи филиала и
     `minimumBookingNoticeMinutes`), `seatsTaken + partySize <= seats - heldForWaitlist` (ниже);
   - блокировки «мастер + день» участнику **не нужны**: строки участника время не держат;
   - номер записи, запись, строки.
3. **Сверх лимита** только из кабинета: `allowOverbook: true`. Без него - 409 `GROUP_SESSION_FULL`
   `{ seats, taken }`, кабинет показывает подтверждение «13 из 12» и повторяет запрос с флагом.
   Онлайн флаг не принимается.
4. **Онлайн, последнее место заняли:** 409 `GROUP_SESSION_FULL`. Страница и виджет возвращают гостя к списку
   занятий с сообщением.
5. **Очередь не обгоняют.** Пока в листе есть `WAITING` и отсечка не прошла, свободные места принадлежат листу:
   `heldForWaitlist = min(свободно, мест у листа)`. Обычная запись видит их занятыми, публичный `seatsLeft`
   тоже. Иначе онлайн-гость успел бы между отменой и автозаписью. Кабинет видит такие места с пометкой «ждут
   из листа» и может записать с `allowOverbook` (вопрос 15.9). После отсечки места открыты всем.
6. Один клиент - одна активная запись на занятие (индекс `Booking_group_client_uq`): второй раз -
   `BOOKING_GROUP_CLIENT_EXISTS`. Хочет больше мест - меняет число мест у своей записи.

### 6.3 Постоянная запись

- `POST /locations/:locationId/group-sessions/:id/participants/series`
  `{ client (как в ручной записи), partySize, idempotencyKey, allowOverbook? }`.
  Создаёт `GroupSeriesMember` с `fromDate` = дате занятия и запись на это и каждое уже созданное будущее
  занятие серии. Занятия, которые генератор создаст позже, получат участника сами.
- Занятия серии: тот же `seriesId`, `SCHEDULED`, `startAt >=` выбранного.
- **Новые занятия.** `GroupParticipantsSubscriber` (по `group-series.extended`, `GroupSeriesFillService`) записывает активных
  постоянных участников на каждое новое занятие обычным путём 6.2 с ключом `uuidv5(memberId, sessionId)` и
  флагом `memberEnrollment`: закрытое для онлайна занятие принимает такую запись, места не проверяются
  сверх `seats` (места участников - первые). Затем ставит `openedAt`. Пока занятие не открыто, онлайн его
  не видит, поэтому гость не займёт место постоянного участника. Сбой - повтор задачи; уже созданные записи
  упираются в `Booking_group_client_uq` и считаются готовыми.
- **Участник активен:** запись через `memberEnrollment` берёт строку участника `FOR SHARE` после занятия, выписка -
  `FOR UPDATE`. Выписанный в момент генерации не получит новую запись.
- Абонемент кончился - следующие записи участника создаются по обычной цене (решение 15.5). Колокольчик
  администратору: «У Оксаны Рыбак кончился абонемент, с 14 марта йога по обычной цене».
- Цены всех занятий серии считаются одной пакетной котировкой, как в `PublicSlotPricingService`: цена
  зависит от даты (отложенные изменения цен, наценки по дню недели, сроки акций, срок и заморозка абонемента),
  поэтому одна цена на серию была бы неверной. 26 полных подготовок по одной не делаются.
- **Одна транзакция на занятие**, по образцу `BookingBulkActionsService.each`: каждая запись создаётся
  обычным путём 6.2 со своим ключом идемпотентности `uuidv5(idempotencyKey, sessionId)`. Транзакция держит
  счётчик номеров и места одного занятия, а не всей серии. Полные занятия и занятия, где клиент уже записан,
  уходят в ответ `skipped: [{ sessionId, startAt, reason }]` («На 2 занятия мест нет: 24 дек, 7 янв»).
  С `allowOverbook` полных пропусков нет.
- Обрыв посередине (сбой, таймаут) не страшен: повтор с тем же ключом вернёт уже созданные записи и
  досоздаст остальные.
- **Выписать из группы:** `POST .../group-sessions/:id/participants/:bookingId/leave-series` ставит участнику
  `LEFT` и отменяет его записи с этого занятия (статус отмены `SALON`). Одна транзакция на запись, отказы в
  `skipped`. Клиенту одно сообщение на выписку (8.3), не по сообщению на каждую запись.
- Абонемент на постоянную запись подбирается для каждой записи отдельно, как при ручном создании: на занятия
  сверх визитов абонемента запись создаётся без абонемента. Ответ сообщает, сколько записей ушло на абонемент.

### 6.4 Окно занятия

`GET /locations/:locationId/group-sessions/:id`:

- занятие: услуга, тренер, время, места, занято, статус, серия, версия;
- участники: запись, клиент, `partySize`, статус, к оплате и отметка оплаты (`BookingPaymentReadService`),
  абонемент, «из листа ожидания»;
- лист ожидания: позиция, имя, телефон, мест, когда встал.

Действия:

| Действие | Endpoint |
| --- | --- |
| Добавить участника | обычное ручное создание с `groupSessionId` |
| Число мест у записи (3 → 2) | `PUT .../bookings/:id/seats { seats, expectedVersion }` - меняет `people` строки участника и пересчитывает цену мест гостей |
| «Все пришли» | `POST .../bookings/complete { bookingIds }` - массовое действие по образцу `BookingBulkActionsService`, отказы в `skipped` |
| «Оплатить всех» | `POST .../bookings/pay { bookingIds, method, idempotencyKey }` - то же; у каждой записи ключ `uuidv5(idempotencyKey, bookingId)` и `expectNoPayment`, повтор после таймаута не платит дважды; кнопка есть только при учёте оплаты |
| Не пришёл | обычная смена статуса |
| Убрать из листа ожидания | `DELETE .../group-sessions/:id/waitlist/:entryId` |
| Записать из листа вручную | `POST .../group-sessions/:id/waitlist/:entryId/enroll { allowOverbook?, expectedVersion }` - тот же путь, что автозапись (8.2, п. 2), но без отсечки и строгой очереди; запись листа `ENROLLED` |
| Записать после занятия | обычное ручное создание с `groupSessionId`: после `endAt` кабинет создаёт запись сразу `COMPLETED` (как ручная запись задним числом); онлайн и лист ожидания - только до начала |

- Общий `PUT .../bookings/:id` и перенос по ссылке со `startAt` не меняют у участника время, мастера и состав:
  это занятие (`BOOKING_GROUP_PARTICIPANT_LOCKED`). Перенос на другое занятие - `POST .../bookings/:id/move-to-session
  { groupSessionId, expectedVersion }`: оба занятия блокируются по `startAt`, затем id, потом строка записи.
  Места проверяются на новом занятии по правилу 6.2. Строки получают время и тренера нового занятия, цена
  пересчитывается как при переносе записи.
- Восстановление отменённой записи участника и смена числа мест: `groupSessionId` читается до транзакции,
  занятие блокируется до строки записи, после блокировки записи `groupSessionId` сверяется. Не совпал -
  повтор транзакции.
- Окно собирает `bookings/services/read/group-session-window.service.ts` (раздел 4.1), контроллер - в `bookings`.

### 6.5 Онлайн

- Публичные чтения занятий живут в `booking-channels` (раздел 4.1).
- `GET /public/locations/:locationId/group-sessions?from&to&serviceId?&staffId?` - занятия в окне записи:
  `{ id, serviceId, staffId, startAt, endAt, price, listPrice?, seatsLeft, full }`. `seatsLeft` учитывает
  места, которые ждут лист ожидания (6.2, п. 5).
  - Цена считается батчем, как `PublicSlotPricingService` (уровень тренера, наценки по времени, акции).
  - Занятия, на которые запись закрыта (началось, раньше `minimumBookingNoticeMinutes`, позже окна), не
    возвращаются.
  - `seatsLeft` - точное число, страница решает, как показать.
- `GET .../group-sessions/days?from&to&serviceId?` - дни с занятиями для календаря шага «Время».
- `booking-setup`: у групповой услуги `kind`, `seatsPerBooking`, `groupSeats`; у филиала признак
  `hasGroupSessions` для входа «Расписание занятий».
- Создание: `POST /public/locations/:locationId/bookings` с `groupSessionId` и `partySize`
  (≤ `min(seatsPerBooking, PUBLIC_SEATS_MAX)`, иначе `BOOKING_PARTY_NOT_ALLOWED`). Подтверждение телефона,
  промокод, сертификат, идемпотентность - как сейчас.
- Групповая запись онлайн проходит то же подтверждение салоном (`isBookingConfirmationRequired`), что и
  обычная: место держит и неподтверждённая заявка (`PENDING` входит в `OCCUPYING_BOOKING_STATUSES`).
- **Ссылка управления.** `GET /public/bookings/me` отдаёт `groupSession` (время, тренер). Перенос:
  `GET /public/bookings/me/group-sessions?from&to` - занятия той же услуги со свободными местами под
  `partySize`; `POST /public/bookings/me/reschedule { groupSessionId, expectedTotal }` - тот же путь, что
  `move-to-session`. Срок изменений филиала действует как сейчас.

### 6.6 Лист ожидания

- **Встать:** `POST /public/locations/:locationId/group-sessions/:id/waitlist`
  `{ firstName, lastName, phone, email?, seats, idempotencyKey, phoneVerificationId?, bookingPageId?,
  bookingWidgetId? }` с тем же подтверждением телефона (`BookingPhoneGuardService.admit`).
  - Контроллер - в `booking-channels` (подтверждение телефона и проверка «уже записан» - это `bookings`).
    `group-sessions` даёт только `GroupWaitlistCommands.insertEntry(tx, ...)` и чтения своей таблицы.
  - Телефон без подтверждения (`admit` вернул `unverified`) в лист пускается, но автозапись такого гостя
    создаёт заявку `PENDING`, как обычная неподтверждённая запись: антиспам не обходится (вопрос 15.2).
  - Транзакция: ключ запроса → занятие `lockForSeats` (3a) → вставка. Все проверки - под блокировкой
    занятия, поэтому встать в очередь в момент, когда место освободилось, нельзя: либо место видно и
    предлагается запись, либо гость встаёт в очередь и подписчик увидит его.
  - Только если занятие полное (с учётом 6.2, п. 5): иначе `GROUP_SESSION_HAS_SEATS` (страница предложит
    записаться).
  - Телефон уже в листе этого занятия или уже записан на него - `WAITLIST_ALREADY_JOINED` (частичный
    уникальный индекс подстраховывает).
  - Отсечка прошла - `WAITLIST_CLOSED`.
  - Ответ: позиция и ссылка на статус (`statusUrl`).
- **Ссылка.** Свой токен (`typ: waitlist`, `waitlistEntryId`) и свой guard `JwtWaitlistClientGuard`: токен
  записи и токен листа не смешиваются. Маршруты `GET /public/waitlist/me` (`{ position, status, session,
  bookingManageUrl? }`) и `POST /public/waitlist/me/leave`. После автозаписи ссылка показывает «Вы записаны»
  и ведёт на ссылку записи; запись дальше живёт по своему токену из сообщения.
- **Автозапись** (раздел 8.2): освободилось место - первый в очереди записывается сам, сообщение получает
  только он.
- **Порядок строгий:** первый в очереди блокирует остальных. Если ему нужно 2 места, а свободно 1, никто не
  записывается (вопрос 15.3).
- После начала занятия лист ожидания не показывается (план 03, 4.6): ссылка говорит «Занятие уже прошло».
  Записи листа удаляет крон хранения через 30 дней после занятия; анонимизация клиента стирает имя и телефон
  в его записях листа.
- Лимит мест в одной записи листа - как у записи (`seatsPerBooking`, онлайн `PUBLIC_SEATS_MAX`), иначе
  `WAITLIST_SEATS_TOO_MANY`.
- Кабинет видит лист в окне занятия; у участника пометка «из листа ожидания» (`Booking.fromWaitlist`).

## 7. Деньги и лояльность

### 7.1 Цена строки с `people`

- `QuoteLineRequest` получает `people` (1 по умолчанию), `clientShare` и политику цены строки `seatPricing`.
  Сейчас политика одна - `PER_SEAT`; брони ресурса (план 02) добавят `INCLUDED_PLUS_EXTRA` («4 включено,
  +15 за гостя») без смены схемы.
- `PER_SEAT`: `PriceBook.quote` считает два места - **место гостя** (без личного) и, если строка
  `clientShare`, **место клиента** (с абонементом и акциями по клиенту). Строка = место клиента + место гостя ×
  (`people` - 1). `basePrice`, `staffPrice`, `listPrice`, `discountTotal`, `chargedPrice` хранятся за строку
  целиком. Округление (`priceRoundingStep`) - для места, до сложения, чтобы «25 BYN за место» оставалось 25 × n.
- Фиксированная скидка акции («-5 BYN») - на каждое место, к которому акция применима: место - это человек.
- Своя цена строки (`customPrice`) в кабинете - за строку целиком, как сейчас.
- Отчёты по выручке берут сумму строки и не меняются.

### 7.2 Личное только на долю клиента

- **Абонемент.** `AbonementMatcher` видит только строки `clientShare` и покрывает в них одно место - место
  клиента. Остальные строки - без абонемента, причина `NOT_CLIENT_SHARE` в списке вариантов кабинета.
  «Одна строка - один визит» остаётся верным: строка `clientShare` списывает один визит, сколько бы в ней ни
  было мест. Матчер, резерв, `holdForEdit` и `planVisitSync` считают так же, как сейчас.
  `abonementVisitPrice` - цена места, а не строки.
  Пример: йога втроём по абонементу - одна строка на 3 места: 1 место по абонементу, 2 × 25,00 BYN к оплате.
- **Акции по клиенту** (`NEW`, `BIRTHDAY`, лимит на клиента) - только на место клиента:
  `CompiledPromotion.clientReason` получает признак места и отдаёт `NOT_CLIENT_SHARE` для мест гостей. Акции по
  времени и промокоды - на все места.
- Лимит акции на клиента считает визиты (`countUses`), запись на двоих - один визит. Не меняется.
- **Строка ресурса с гостями** (`INCLUDED_PLUS_EXTRA`) на места не делится: вся строка - доля клиента, акции по
  клиенту действуют на неё целиком (`resources-rental-tech.md`, 6).
- **Бонусы** начисляются контакту за всю запись: `readVisit` уже берёт сумму визита и `booking.clientId`.
- **Сертификат** платит за всю запись, как сейчас.

### 7.3 Зарплата

- Процент от каждой строки - как сейчас, по строке мастеру (`visitCommissionLines`). У групповой записи
  процент берётся с суммы строки, то есть со всех мест.
- **Ставки занятия.** Новая линия `groupSessionLine` в `payroll-sync/rules/group-session-lines.rules.ts`:
  - активна, если занятие `SCHEDULED` и хотя бы одна запись участника `COMPLETED`. Условия «занятие
    закончилось» нет: посещения часто отмечают во время занятия;
  - `BookingCronService.completeElapsed` каждые 10 минут переводит прошедшие записи в `COMPLETED`. Поэтому
    после `endAt` события приходят, и все неотменённые участники без отметки «не пришёл» считаются
    пришедшими. Ставка «за проведённое» начисляется почти всегда, если есть хоть один неотменённый участник
    (вопрос 15.7);
  - пришедшие - сумма `people` строк записей `COMPLETED`;
  - две строки `StaffEarning` (раздел 2.4): `GROUP_SESSION_RATE` - `rateAmount = groupSessionRate`,
    `quantity = 1`; `GROUP_ATTENDEE_RATE` - `rateAmount = groupAttendeeRate`, `quantity = пришедшие`.
    Ставки - по схеме тренера на день занятия; пустая ставка - строки нет.
- Синхронизация - как у визитов: `PayrollSourceSyncService.syncGroupSession(sessionId)` пересчитывает и пишет
  разницу (поправки закрытого периода - по общему правилу). Вызывается из `PayrollEarningsSubscriber` на
  события занятия и на события записей с `groupSessionId` в `before` или `after`: перенос на другое занятие
  пересчитывает оба.
- Неявка из листа ожидания - обычное решение по неявке у абонемента (`AbonementNoShow`), отдельной логики нет.

### 7.4 Карточка клиента

- Визиты считаются по записям: запись на двоих - один визит (так и сейчас).
- «Любимые услуги» (`topServices`) сейчас считают строки: меняется на `COUNT(DISTINCT (b.id, bi."serviceId"))`,
  чтобы маникюр на двоих был одним разом.
- `ClientActivity` не меняется.

## 8. События и подписчики

### 8.1 События занятия

`group-sessions/events/group-session.events.ts`, субъект `GROUP_SESSION` с версией (как у записи: версию
поднимает только `GroupSessionEventsService.publish`, `UPDATE ... RETURNING version`):

| Событие | Данные |
| --- | --- |
| `group-session.created` | `after` |
| `group-session.changed` | `after`, `before`, `changed: TIME / STAFF / SEATS` |
| `group-session.cancelled` | `after`, `reason` |
| `group-session.waitlist-changed` | гость вышел, администратор убрал, автозапись не удалась; версию занятия не поднимает |
| `group-series.changed` | одно на правку «это и следующие»: `seriesId`, `fromStartAt`, что изменилось, `operationId` |
| `group-series.enrolled` | одно на постоянную запись: `seriesId`, `memberId`, `clientId`, `partySize`, `fromStartAt` (первое занятие с записью), `notifyClient` |
| `group-series.left` | одно на выписку: `seriesId`, `clientId`, с какой даты, `operationId` |
| `group-series.extended` | генератор создал занятия: `seriesId`, `sessionIds` |
| `group-series.ended` | серия завершена: `seriesId`, `endsOn`, `operationId` |

`after = { status, serviceId, staffId, startAt, endAt, seats, seriesId }`. Правка «это и следующие»
публикует событие на каждое занятие.

Подписчики:

| Подписчик | Модуль | Что делает |
| --- | --- | --- |
| `GroupParticipantsSubscriber` | bookings | По `group-session.changed` и `group-session.cancelled` приводит активные записи занятия к его состоянию: время и тренер строк, при `CANCELLED` - отмена записей (`SALON`). Публикует обычные события записей, от них идут SMS. |
| `WaitlistEnrollmentSubscriber` | bookings | Места прибавились или очередь сменилась - автозапись (8.2). |
| `PayrollEarningsSubscriber` | payroll-sync | Ставки занятия (7.3). |
| `StaffNotificationsSubscriber` | staff-notifications | Колокольчик: автозапись из листа ожидания. |
| `GroupSeriesNoticeSender` | client-notifications | Одно сообщение клиенту на правку, завершение серии, постоянную запись и выписку (8.3). |
| `GroupParticipantsSubscriber` | bookings | По `group-series.extended` записывает постоянных участников на новые занятия и открывает их (6.3). |
| аудит | audit | Создание, правка, отмена занятия. |

- `GroupParticipantsSubscriber` - синхронизация к состоянию, без `inbox` и `withSubjectLock`: advisory-блокировка
  живёт до конца транзакции, а здесь транзакций несколько (у `BookingAbonementReleaseSubscriber` транзакция
  одна, поэтому он `withSubjectLock` берёт). Каждая транзакция сама берёт занятие `FOR UPDATE`, под ним находит следующую расходящуюся запись
  и правит её. Цикл идёт, пока есть что править. Повтор и любой порядок событий дают один результат.
- Правит `GroupParticipantsSyncService` (`syncSession`, по записи - своя транзакция), не `BookingRescheduleService.applyMove`: перенос
  взял бы блокировки «мастер + день» и проверил занятость тренера, а тренер занят этим самым занятием. Сервис
  меняет время и тренера строк и публикует событие записи (`origin` `SESSION` или `SERIES`); гонки с правкой
  занятия - `test/group-lock-order.e2e-spec.ts`, итог - `test/group-participants.e2e-spec.ts`.
- Правила синхронизации:
  - трогает только записи `PENDING` и `CONFIRMED` занятия, которое ещё не началось;
  - время и тренер строк приводятся к занятию; цена не пересчитывается: гость платит то, на что записался;
  - абонемент проверяется заново тем же путём, что `release`-пересчёт при переносе: если на новое время
    абонемент не действует, запись остаётся без него, администратор видит это в окне занятия;
  - при `CANCELLED` - отмена записи со статусом `SALON`;
  - каждая запись - своя транзакция: абонементы записи (3) → занятие (3a) → строка записи (4). Абонементы
    читаются до транзакции и сверяются под блокировкой записи.
- Отменённую подписчиком запись сам подписчик не восстанавливает: отмена занятия необратима.
- Записи, которые администратор отменил или перенёс вручную, подписчик не трогает: он работает только с
  активными записями, у которых `groupSessionId` равен этому занятию.
- `Booking.groupSessionVersion Int?` - до какой версии занятия запись синхронизирована. Подписчик пропускает
  записи с текущей версией, а расхождение - индексное сравнение `Booking.groupSessionVersion <>
  GroupSession.version`, без перебора строк.
- **Сверка.** Крон раз в час находит будущие занятия, у которых строки участников расходятся с занятием по
  времени или тренеру, отменённые занятия с активными записями и занятия, где есть `WAITING`, свободные места
  и отсечка не прошла. Для них вызываются та же синхронизация и автозапись. Это страховка на случай, когда
  событие ушло в dead-letter, а не основной путь. Каждое исправление кроном - `warn` в логе (метрик нет): на ровном
  месте их быть не должно. Поиск расходящихся занятий - один индексный запрос, который сам соединяет `Booking` и
  `GroupSession` (`GroupParticipantsSyncService.sessionsBehind`): исключение из правила владения таблицами.
- `BookingBefore` и `BookingAfter` получают `groupSessionId`, `partySize`, `fromWaitlist`: подписчики
  записей решают по ним, не читая базу.

### 8.2 Автозапись из листа ожидания

`WaitlistEnrollment` (bookings) реагирует на:

- события записей, у которых в `before` или `after` есть `groupSessionId` (отмена, удаление, перенос на другое
  занятие, меньше мест);
- любое `group-session.changed` (места, время: перенос позже снова открывает окно до отсечки);
- `group-session.waitlist-changed` (голова очереди вышла или убрана - следующему может хватить мест).

Обработка `enroll(sessionId)`, без `inbox` и `withSubjectLock`, идемпотентна по состоянию:

1. **Одна запись листа - одна транзакция.** Транзакция берёт занятие `FOR UPDATE` (через обычный путь 6.2:
   абонементы → занятие 3a → запись) и **только под блокировкой** читает голову очереди: список листа до
   блокировки не читается, иначе гость, вставший параллельно, был бы пропущен.
2. `BookingCommands.createFromWaitlist` проверяет под блокировкой: занятие `SCHEDULED`,
   `now <= startAt - waitlistCutoffMinutes`, голова очереди `WAITING`, мест хватает. В той же транзакции запись
   листа становится `ENROLLED` с `bookingId`. Канал и страница - из записи листа, статус `CONFIRMED`
   (`PENDING`, если телефон не подтверждён или филиал подтверждает записи), клиент находится или создаётся
   по телефону, ключ идемпотентности - `uuidv5(entryId, 'waitlist')`. Цикл повторяется, пока есть прогресс.
3. Мест не хватает первой записи - цикл останавливается (строгая очередь).
4. Создание упало по бизнес-причине (чёрный список, клиент уже записан) - **отдельная транзакция** ставит записи
   листа `FAILED` и `failReason`, цикл идёт дальше. Первая транзакция при этом уже откатилась целиком, поэтому
   ошибка Postgres не отравляет следующую. Сбой базы - исключение, pg-boss повторит.
5. Повтор безопасен: отмеченная запись листа второй раз не берётся, места пересчитываются под блокировкой.

- Отсечка - не таймер: после неё автозапись просто не делается, а место остаётся для обычной записи.
- Абонемент при автозаписи подбирается как онлайн (`AUTO`).
- Выход из листа, удаление администратором и `FAILED` публикуют `group-session.waitlist-changed`.

### 8.3 Уведомления клиенту

- Создание, отмена, перенос, напоминание участника - обычные уведомления записи. Отмена занятия приходит
  гостю как обычная отмена записи.
- Причина отмены занятия (`cancellationReason`, чипы в окне отмены) попадает в сообщение об отмене
  переменной `{reason}`. Текст отмены занятия говорит от лица салона: «Извините, занятие ... отменено», а не
  как отмена, которую сделал сам гость.
- **Новый тренер.** `BookingClientNotice` получает `knownStaffIds Json?` (Prisma не умеет необязательные
  списки, а `null` здесь значит «неизвестно, не слать»), `noticeFor` - тип `STAFF_CHANGED`
  только для записей с `groupSessionId`: «Йогу 17 декабря в 19:00 проведёт Олег. Ждём вас». Для индивидуальных записей смена
  мастера по-прежнему без сообщения.
- **Автозапись.** Тип `WAITLIST_ENROLLED`: «Освободилось место: вы записаны на йогу 17 декабря в 19:00. Не получится прийти - отмените по ссылке {link}».
  Канал: SMS, без SMS - письмо, без него - только статус по ссылке. Тип выбирает `noticeFor` по записи:
  `fromWaitlist` и `createdByUserId === null`. `BookingNoticeScheduler` по `origin: WAITLIST` события создания шлёт
  его сразу, без окна отмены. Запись гостя из листа сотрудником вне очереди клиент получает как обычную запись
  (`CREATED`), и `ClientBookingResponseDto.fromWaitlist` у неё `false`: флаг только у автозаписи и только пока
  запись на том занятии, лист которого её создал (`GroupWaitlistFacade.enrolledSessionId`).
- `BookingClientNoticeType` получает `STAFF_CHANGED` и `WAITLIST_ENROLLED`; тексты по умолчанию - в
  `sms-default-texts.ts`; письма - статусы `STAFF_CHANGED`, `WAITLIST_ENROLLED` и `SESSION_CANCELLED` шаблона
  `booking-status-changed`.
- Упорядоченность: оба новых типа - разница между `known*` и текущим состоянием, поэтому порядок событий не
  важен (тест 13.2). У существующих notice `knownStaffIds = null`.
- Новые `SmsMessageKind`, переключатели в `sms-event-settings.constants.ts` и редактируемые тексты для
  `STAFF_CHANGED`, `WAITLIST_ENROLLED`, `SERIES_CHANGED`, `SERIES_ENROLLED`, как у остальных сообщений записи.
- **Серия - одно сообщение.** `BookingClientNotice` хранится по записи, склеить в нём несколько записей
  нельзя. Поэтому:
  - события записей с `origin` `SERIES` (синхронизация по правке серии) и `SERIES_MEMBER` (созданные постоянной
    записью или генератором и отменённые выпиской) `BookingNoticeScheduler` не планирует, а только сдвигает `known*` к текущему состоянию. Следующая разница
    считается от него, повторов нет;
  - сообщение уровня серии шлёт `GroupSeriesNoticeSender` по `group-series.changed` и `group-series.enrolled`:
    одно каждому клиенту с активными записями в задетых занятиях, inbox по `(operationId, clientId)`.
    «Йога по субботам с 12 декабря теперь в 19:00, ведёт Олег»; «Вы записаны на йогу по субботам в 18:00,
    с 12 декабря»; записи генератора сообщений не дают, напоминание накануне приходит как обычно;
  - время и тренер, поменявшиеся одной правкой, дают одно сообщение;
  - отмена серии - одно сообщение «Извините, занятия йогой по субботам с 12 декабря отменены. {reason}. Выбрать другое время: {link}»;
  - правка и отмена одного занятия («только это») - обычные сообщения записи (вопрос 15.11).

### 8.4 Уведомления сотрудникам

- `StaffNotificationKind.WAITLIST_ENROLLED`, тема `NEW`: «Иван Петров - из листа ожидания на йогу 17 декабря, 19:00».
  Определение `waitlist-enrolled.definition.ts`, аудитория как у новой записи (тренер и «все записи филиала»).
- Новая онлайн-запись на занятие - обычный `BOOKING_CREATED`.
- `colleagueBookingChange` получает фильтр `when`: события записей с любым `origin` (`SESSION`, `SERIES`,
  `SERIES_MEMBER`, `WAITLIST`) его не вызывают. Иначе тренер получил бы колокольчик на каждого участника при правке занятия, а автозапись дала
  бы два колокольчика.

## 9. Календарь и кабинетные чтения

- `CalendarEventItemDto.type` получает `GROUP_SESSION`. Поля: `groupSessionId`, `seats`, `seatsTaken`,
  `waitlistCount`, `seriesId`, `status`. Заголовок - услуга, подпись - «7/12».
- Записи участников в календаре не показываются отдельными карточками (`listForCalendar` их исключает).
- Компания: карточки в колонках всех мастеров, как сейчас (по кластерам), подпись карточки получает
  `partySize` («Анна · 2 чел.»): поле `partySize` в `CalendarEventItemDto`.
- Календарь собирает `CalendarViewFacade` (`calendar/api/calendar-view.facade.ts`, `CalendarApiModule`): занятия
  через `group-session-occupancy` вместе с местами (`BookingOccupancyService.seatsTaken`) и числом в листе
  ожидания (`group-session-occupancy.waiting`), одним запросом на диапазон каждое. Тест числа
  запросов (13.4).
- Блокировка времени поверх занятия предупреждает так же, как поверх записи (`blockConflicts`): «На это время есть
  5 занятий». Блокировка филиала на праздник - способ студии закрыть день (план 03, 4.2); занятия она не отменяет,
  администратор отменяет их сам. Публичный список не продаёт занятие, которое целиком под блокировкой филиала.
- Список записей (`/bookings`) показывает участников как обычные записи с подписью занятия; фильтр
  `groupSessionId`.
- Пункт «Занятие» в меню создания календаря - только если в филиале включена возможность `GROUPS` и есть
  групповая услуга (`booking-setup.hasGroupSessions` - один флаг и для кабинета, и для онлайна).
- `booking-setup.onlyGroupServices`: все онлайн-услуги групповые - страница сразу открывает расписание
  (план 03, 4.5).
- Канал с выключенным выбором мастера (план 03, 3.3): занятие и так с тренером, шаг «Мастер» у групповой
  услуги не показывается в любом канале.

## 9a. Возможность «Групповые занятия»

План 07: набор `Location.features`, `GROUPS` требует `PEOPLE`.

- Эндпоинты `group-sessions`, `group-series`, лист ожидания и публичные чтения занятий помечены
  `@RequiresLocationFeature(LocationFeature.GROUPS)`: выключено - `LOCATION_FEATURE_DISABLED`.
- Создание групповой услуги (`kind = GROUP`) и ставки занятия в схеме оплаты - тот же guard.
- Публичный каталог не отдаёт групповые услуги филиала без `GROUPS` (одно место - запрос каталога).
- `hasGroupSessions = features ∋ GROUPS ∧ есть активная групповая услуга`.
- Выключение `GROUPS` при будущих занятиях `SCHEDULED` - 409 `LOCATION_FEATURE_IN_USE` с числом занятий.
- Генератор серий филиала без `GROUPS` не создаёт занятий; включение обратно продолжает с `generatedUntil`.

## 10. Порядок блокировок

В `CLAUDE.md`, раздел «Lock order», добавляется шаг **3a** между абонементами и записью:

> 3a. Group series row, then group sessions (`GroupSessionsFacade.lockForSeats`, `FOR UPDATE`, in `startAt`, then
> id order), then the series member row. A booking write that adds, moves or restores a participant takes the
> session before the booking row.

Перед шагом 1 любая запись, занятие и ресурс берут строку филиала `FOR SHARE` (шаг **0**, план 07, 2.3):
выключение возможности держит её `FOR UPDATE` и не пропустит создание между проверкой и выключением.

Правило для всех путей (номера шагов - как в `CLAUDE.md`): **филиал (0) → ключ запроса (1) → акции (2) → абонементы (3) →
занятия (3a) → строка записи (4) → «мастер + день» (5) → телефон (6) → номер записи (7)**. Путь, которому нужна блокировка ниже по списку, не берёт после неё блокировку выше.
Когда id занятия или абонемента известен только из записи, он читается до транзакции и сверяется после
блокировки записи; не совпал - повтор через `withTransactionRetry`.

| Путь | Блокировки по порядку | Транзакций |
| --- | --- | --- |
| Создание участника (кабинет, онлайн) | ключ запроса → акции → абонементы → занятие → номер | 1 |
| Постоянная запись | как создание участника, по каждому занятию | 1 на занятие |
| Запись участника генератором | абонементы → занятие → участник серии `FOR SHARE` → номер | 1 на запись |
| Генерация занятий | серия → «тренер + день» не берётся (занятость только читается) | 1 на серию |
| Правка «это и следующие», дата окончания | серия → занятия по `startAt` → «тренер + день» новых дат | 1 |
| Выписать из группы | участник серии `FOR UPDATE` (своя транзакция), затем абонементы записи → занятие → запись | 1 + 1 на запись |
| Перенос на другое занятие (кабинет, ссылка) | акции → абонементы → оба занятия по `startAt`, id → запись | 1 |
| Число мест у записи | акции → абонементы → занятие → запись | 1 |
| Восстановление участника | абонементы → занятие → запись | 1 |
| Отмена участника | абонементы → запись (занятие не нужно: места только освобождаются) | 1 |
| Встать в лист ожидания | ключ запроса → занятие → телефон | 1 |
| Синхронизация участника (`GroupParticipantsSyncService`) | абонементы записи → занятие → запись, без «мастер + день» | 1 на запись |
| Автозапись | как создание участника | 1 на запись листа |
| Синхронизация участников | абонементы записи → занятие → запись | 1 на запись |
| Создание занятий | «тренер + день» по тренеру и дате | 1 |
| Правка и отмена занятий | занятия по `startAt` → «тренер + день» новых дат | 1 |

- Правка занятия не трогает записи в своей транзакции: участников правит подписчик (8.1). Поэтому правка
  занятия не держит строки записей и абонементы.
- Тест порядка блокировок (`test/lock-order.e2e-spec.ts`) получает каждую строку таблицы.

## 11. API: сводка

### 11.1 Кабинет

| Метод | Путь | Права |
| --- | --- | --- |
| POST | `/locations/:id/group-sessions` | `Write(GROUP_SESSION)` |
| GET | `/locations/:id/group-sessions/:sessionId` | `Read(BOOKING)` или `Read(BOOKING_OWN)` (тренер) |
| PUT | `/locations/:id/group-sessions/:sessionId` | `Write(GROUP_SESSION)` |
| POST | `.../:sessionId/cancel` | `Write(GROUP_SESSION)` |
| GET | `.../:sessionId/change-preview` | `Write(GROUP_SESSION)` |
| POST | `.../:sessionId/participants/series` | `Write(BOOKING)` или `Write(BOOKING_OWN)` |
| POST | `.../:sessionId/participants/:bookingId/leave-series` | `Write(BOOKING)` или `Write(BOOKING_OWN)` |
| PUT | `/locations/:id/group-series/:seriesId` | `Write(GROUP_SESSION)` |
| DELETE | `.../:sessionId/waitlist/:entryId` | `Write(BOOKING)` или `Write(BOOKING_OWN)` |
| PUT | `/locations/:id/bookings/:bookingId/seats` | как правка записи |
| POST | `/locations/:id/bookings/:bookingId/move-to-session` | как правка записи |
| POST | `/locations/:id/bookings/complete` | как смена статуса |
| POST | `/locations/:id/bookings/pay` | как оплата записи |

- Новый claim `group-session` («Расписание занятий»): только запись (чтение занятий идёт по правам записей), по умолчанию у владельца и
  управляющего, настраивается для администратора. Тренер с `booking.own` видит свои занятия и записывает на
  них, но не правит расписание. `permission-registry.ts`, `role-bags.ts`, `PERMISSIONS_VERSION = 7`,
  `docs/frontend-permissions.json`, `docs/architecture/rbac-permissions-map.md`.
- «Своё» для тренера: занятие своё, если `GroupSession.staffId` - его профиль. Правило в
  `BookingAccessService.assertManageParticipant` получает ветку занятия.
- Все правки одного занятия и одной записи принимают `expectedVersion`.

### 11.2 Публичное

| Метод | Путь |
| --- | --- |
| GET | `/public/locations/:id/group-sessions` |
| GET | `/public/locations/:id/group-sessions/days` |
| POST | `/public/locations/:id/group-sessions/:sessionId/waitlist` |
| GET | `/public/waitlist/me` |
| POST | `/public/waitlist/me/leave` |
| GET | `/public/bookings/me/group-sessions` |

И новые поля `partySize`, `groupSessionId` в `booking-setup`, `booking-resolve`, `pricing`,
`available-slots`, `available-days`, создании записи и переносе по ссылке.

### 11.3 Ошибки

Новые коды в `error-codes.enum.ts` (сообщения - по правилам текста `CLAUDE.md`):

| Код | HTTP | Когда |
| --- | --- | --- |
| `BOOKING_PARTY_NOT_ALLOWED` | 400 | число людей больше, чем разрешает услуга, или у услуги компания выключена |
| `BOOKING_TOO_MANY_LINES` | 400 | строк больше лимита |
| `BOOKING_CLIENT_SHARE_REQUIRED` | 409 | правка оставляет этап без строки клиента |
| `BOOKING_GROUP_PARTICIPANT_LOCKED` | 409 | общая правка времени, мастера, состава участника |
| `GROUP_SESSION_FULL` | 409 | мест не хватает; `{ seats, taken }` |
| `GROUP_SESSION_HAS_SEATS` | 409 | в лист ожидания при свободных местах |
| `GROUP_SESSION_CLOSED` | 409 | занятие отменено, началось или онлайн-запись на него закрыта |
| `GROUP_SESSION_STAFF_BUSY` | 409 | тренер занят; `{ conflicts: [{ date, reason }] }` |
| `GROUP_SESSION_SEATS_BELOW_TAKEN` | 409 | мест меньше занятых; `{ taken }` |
| `GROUP_SESSION_CONCURRENT_UPDATE` | 409 | занятие изменилось во время записи или правки |
| `GROUP_SERIES_ENDED` | 409 | правка или постоянная запись в завершённой серии |
| `GROUP_SERVICE_NEEDS_SESSION` | 400 | групповая услуга без занятия или в одной записи с другими услугами |
| `SERVICE_KIND_LOCKED` | 409 | смена типа услуги с будущими занятиями |
| `SERVICE_BUNDLE_GROUP_SERVICE` | 400 | групповая услуга в комплексе |
| `BOOKING_GROUP_CLIENT_EXISTS` | 409 | клиент уже записан на это занятие |
| `WAITLIST_ALREADY_JOINED` | 409 | телефон уже в листе или записан |
| `WAITLIST_CLOSED` | 409 | отсечка прошла |
| `WAITLIST_SEATS_TOO_MANY` | 400 | мест в записи листа больше, чем разрешает услуга |
| `GROUP_SESSION_OTHER_SERVICE` | 409 | перенос на занятие другой услуги |
| `GROUP_SESSION_STAFF_NO_SERVICE` | 400 | тренер не выполняет эту услугу |
| `GROUP_SESSION_LOCATION_CLOSED` | 409 | разовое занятие на закрытый день филиала |

Удаляются: `BOOKING_PARALLEL_STAFF_REQUIRED` (заменяется общим «мастер на каждую строку этапа» внутри
`BOOKING_STAFF_ASSIGNMENT_INVALID`).

### 11.4 DTO

- Каждый DTO - свой файл (`CLAUDE.md`). Новые: `group-sessions/dto/*` (create, update, cancel, preview,
  details, participant, waitlist entry, public session, public days), `bookings/dto/update-booking-seats.dto.ts`,
  `move-to-session.dto.ts`, `bulk-pay-bookings.dto.ts`.
- Типы виджета: после изменения бэкенда копируются `docs/openapi.json` и `src/shared/api/generated.ts`
  (порядок `klendo-widget/AGENTS.md`). Типы кабинета пишутся руками по `crm-frontend/docs/openapi.json`.

## 12. Аналитика и аудит

- Аудит: `AuditEntity.GROUP_SESSION`, события создания, правки (с полями из `group-session.fields.ts`) и
  отмены; правка записи получает поля `partySize` и места.
- Отчёты записей считают записи, как сейчас. Заполняемость занятий (по направлениям и тренерам) - вторым
  шагом, отдельно.
- События онлайн-записи (воронка) получают признак групповой услуги и `partySize` (без новых шагов).

### 12.1 Наблюдаемость

- Логи и счётчики: автозаписи (успех, `FAILED` с причиной), записи сверх мест, исправления сверочного крона,
  повторы транзакции из-за изменившегося занятия. Рост исправлений крона - сигнал, что подписчик теряет события.

## 13. Тесты

### 13.1 Этапы

- **Эквивалентность.** До удаления `executionMode`: golden-тест на 200 случайных записей (1-4 услуги,
  SEQUENTIAL и PARALLEL, разные мастера и смены) сравнивает старый `SlotEngine`, `intervals`, `checkManualSlot`
  с новыми на этапах. Слоты и интервалы совпадают байт в байт. Тест удаляется вместе со старым кодом.
- **Перестановки.** Перемешивание строк внутри этапа не меняет ни интервалы, ни множество подобранных мастеров
  (`fast-check` уже не подключён - перестановки перебором, этапы до 4 строк).
- Подбор по этапам: двое на маникюр при одном свободном мастере - времени нет; массаж + сауна: массажист
  продолжает во втором этапе.
- Ручной конец визита делится по этапам.
- Правка состава: удалить строку этапа, добавить в этап, добавить новым этапом, схлопывание пустых этапов.

### 13.2 Перестановки событий (`expectOrderIndependent`)

| Подписчик | События |
| --- | --- |
| `GroupParticipantsSubscriber` | changed TIME, changed STAFF, cancelled - в любом порядке итог: записи отменены, время и тренер последние |
| `WaitlistEnrollmentSubscriber` | две отмены участников + рост мест: ровно столько автозаписей, сколько мест, по очереди листа |
| `PayrollEarningsSubscriber` (занятие) | завершение участников + отмена одного + смена тренера: одна строка у нового тренера с последним числом пришедших |
| `BookingNoticeSender` | смена тренера + перенос + отмена: гость получает только отмену |
| `BookingNoticeSender` | автозапись + отмена участником: «записаны», затем «отменена», без повторов |

### 13.3 Гонки (e2e на локальной базе)

- Два параллельных онлайн-создания на последнее место: одно успешно, второе 409 `GROUP_SESSION_FULL`.
- Автозапись из листа против онлайн-записи на освободившееся место: место получает только один.
- Отмена занятия против создания участника: созданный участник отменён подписчиком или создание получило
  `GROUP_SESSION_CLOSED`.
- Правка «это и следующие» против постоянной записи: ни одной записи на занятие сверх мест, ни одной
  потерянной.
- Создание занятия против индивидуальной записи к тому же тренеру на то же время: одно из двух получает
  конфликт.
- Компания онлайн: двое на одно время к двум мастерам при параллельной записи третьего гостя к одному из них.
- Один клиент дважды параллельно на одно занятие: одна запись, вторая `BOOKING_GROUP_CLIENT_EXISTS`.
- Гость встаёт в лист ожидания в момент отмены участника: либо гость получил `GROUP_SESSION_HAS_SEATS`, либо
  автозапись его записала. Места не теряются.
- Онлайн-запись при `WAITING` в листе до отсечки: 409, место получает лист.
- Правка занятия против переноса участника на него: мест не больше, чем `seats`.
- Сбой посередине постоянной записи и повтор с тем же ключом: каждая запись ровно одна.
- Постоянная запись клиента в момент генерации: на каждое занятие ровно одна запись.
- Выписка в момент генерации: после выписки у клиента нет будущих записей серии.
- Две параллельные задачи генерации одной серии: занятий без дублей, `generatedUntil` один.
- Онлайн-гость против записи участников генератором на новое занятие: места участников не заняты.
- Голова очереди (2 места) выходит из листа при 1 свободном месте: следующий записан автоматически.
- Сбой посередине цикла автозаписи и повтор: ни одной лишней записи, ни одного пропущенного.
- Двойной вызов «Оплатить всех» с одним ключом: одна оплата у каждой записи.
- Порядок блокировок занятий и записей, пул соединений не исчерпывается под блокировками: `test/group-lock-order.e2e-spec.ts`.
- Лист ожидания: вход, автозапись, отсечка, гонки с онлайн-записью и выход гостя: `test/group-waitlist.e2e-spec.ts`.

### 13.4 Остальное

- Матчер абонемента: строка на 3 места по абонементу - 1 визит, к оплате 2 места; строки без `clientShare`
  абонемент не берут.
- Акции «день рождения» и «новый клиент» только на место клиента.
- Цена строки с `people`: округление места до сложения.
- Ставка тренера вместе с кроном `completeElapsed`: все 5 отмечены «не пришёл» - строк нет; 7 пришедших -
  40,00 + 7 × 5,00 = 75,00 BYN двумя строками.
- Участник проходит создание, восстановление, пересчёт цены и `validateLines` без проверки занятости тренера
  (по тесту на путь, 4.2).
- `booking-items-writer-paths.spec`: каждый путь, который пишет строки, идёт через `BookingItemsWriter`.
- `SERVICE_KIND_LOCKED`, лимиты `PUBLIC_PARTY_MAX` и `PUBLIC_SEATS_MAX`, «своё» занятие тренера в правах.
- Таблица потребителей из 4.2: «наименее загруженный» и аналитика не считают 12 участников за 12 визитов.
- Число запросов календаря и публичного списка занятий не растёт с числом занятий (тест запросов).
- Колокольчик: синхронизация участников и автозапись не дают лишних уведомлений тренеру.
- Перенос на другое занятие: ставки пересчитаны у обоих занятий.
- `stage` в явных `items` обязателен: без него 400.
- Каждый новый путь изменения записи публикует событие (`booking-event-paths.spec`).
- Порядок блокировок: каждая строка таблицы раздела 10 в `test/lock-order.e2e-spec.ts`.
- Миграция этапов: запись, которую нельзя разложить (данные противоречат), роняет миграцию с понятным
  сообщением; прогон на копии stage до выкладки.
- Автозапись: телефон в чёрном списке - запись листа `FAILED`, следующий в очереди записан в той же обработке.
- Сверка участников: подписчик пропустил событие - крон приводит записи к занятию.
- Отметка «пришёл» до `endAt`: строки ставок тренеру появляются сразу.
- Уменьшение мест у записи в кабинете: `seatsTaken` и `partySize` уменьшились, автозапись сработала.
- Время и тренер серии сменились одной правкой: клиенту одно сообщение.
- `seriesDates`: дни недели, `endsOn`, переход на летнее время, пустой результат.
- Генератор: два запуска подряд - те же занятия; отменённая и перенесённая «только это» дата не создаётся
  заново; `endsOn` не превышается; занятый тренер - занятие создано и есть в «Требует внимания».
- Новое занятие с постоянными участниками не видно онлайн, пока они не записаны; после - открыто.
- Смена дней недели: выпавшие занятия отменены, новые созданы с участниками, клиенту одно сообщение.
- Абонемент участника кончился посередине окна: дальше записи по обычной цене, колокольчик один.

## 14. Порядок работ

Каждый шаг: API в `docs` → бэкенд → кабинет, страница записи и виджет. Шаги идут по порядку плана 03.

0. **Макеты.** Каждый шаг начинается с согласования его кадров Figma (план 03, раздел 8).
1. **Этапы.** Миграция `stage`; `stageLayout`; все потребители режима (раздел 3.1); `items[].stage` в кабинете;
   golden-тест эквивалентности. `executionMode` пока остаётся в схеме и читается только golden-тестом. Кабинет: окно записи и комплекс
   без изменений поведения. Документ API: `docs/booking-stages-api.md`.
2. **Компания.** Удаление `executionMode` из API и схемы; `partySize`, `people`, `clientShare`, `Service.maxPartySize`, `ServiceBundle.people`,
   `buildLines`, мастера по строкам, личное на долю клиента, тексты уведомлений, «любимые услуги».
   Кабинет: форма услуги, комплекс, окно записи «× 2», календарь «2 чел.». Страница записи и виджет: счётчик
   «Сколько вас». API: `docs/booking-party-api.md`.
3. **Занятия.** Модули `group-sessions` и `group-session-occupancy`, `StaffDayLock`, тип услуги, создание и
   серии с правилом и генератором, постоянные участники, правка «это и следующие», дата окончания, места под блокировкой, окно занятия, массовые действия, подписчик
   участников, смена тренера в уведомлениях, постоянная запись, ставки тренеру, права. API:
   `docs/group-sessions-api.md`.
4. **Онлайн-занятия.** Публичные занятия и дни, шаг «Время» для групповой услуги, вход «Расписание занятий»,
   «Сколько вас» для мест, перенос по ссылке на другое занятие.
5. **Лист ожидания.** Модель, публичный вход, ссылка, `WaitlistEnrollment`, уведомления, отсечка в
   настройках филиала, колокольчик.

Выкладка: шаг 1 выходит отдельно. `staffByService → staffByLine` и удаление `executionMode` из публичного API
выходят одним релизом бэкенда, кабинета и `klendo-widget` (виджет копирует `openapi.json`). Прода нет, поэтому
закэшированные бандлы виджета со старым API допустимо сломать на время выкладки; с продом это был бы
двухшаговый релиз. `StaffDayLock` и чтение занятий в календаре - первый отдельный коммит шага 3. Каждый шаг
обновляет `docs/architecture/booking-write-flows.md`.

Оценка в плане 03 (компания 2-2,5 недели, занятия 3-3,5 недели) остаётся; этапы входят в компанию.

## 15. Решения и открытый вопрос

Решено (согласовано с владельцем продукта 2026-12-16 или принято как очевидное):

1. Онлайн-заявка `PENDING` держит место, пока салон не ответит.
2. Запись из листа ожидания без подтверждённого телефона создаётся заявкой `PENDING`.
3. Лист ожидания - строгая очередь: если первому не хватает мест, следующий не записывается.
4. Серия при занятом тренере не создаётся: ошибка со списком дат, кнопки «Создать без них» нет.
5. Постоянная запись: абонемент покрывает, сколько хватает визитов, остальные записи по обычной цене;
   администратор видит «Абонемент оплатит N занятий из M».
6. Отменённое занятие не восстанавливается, только создаётся заново.
7. Ставка «за проведённое» начисляется, если пришёл хотя бы один участник (включая автоотметку).
8. Новое право «Расписание занятий»: владелец и управляющий, администратору включается в настройках доступа.
   Тренер записывает на свои занятия, но не правит их.
9. Пока в листе ждут и отсечка не прошла, освободившееся место отдаётся листу; администратор может записать
   поверх.
10. Цена участника не меняется при смене тренера или времени.
11. Одно сообщение клиенту на одну правку серии.
12. Флажок «На все следующие занятия группы» в окне записи выключен по умолчанию.
13. В окне записи компании одно поле «Сколько человек» на всю запись, лишнюю строку убирают крестиком.

14. Серия без даты окончания: генератор держит занятия на 12 недель вперёд и записывает на них постоянных
    участников; дата окончания необязательна (решение 2026-12-16).

Открытых вопросов нет.

## 16. Отклонения реализации

Что сделано не так, как описано выше (этап 3, коммиты `ac0fdb6c..ff8c213c`). API - `docs/group-sessions-api.md`.

- Нет `PUT group-series`: дни недели и дата окончания меняются правкой «это и следующие»; отмена «это и следующие»
  завершает серию. Один путь правки вместо двух, нечего рассинхронизировать.
- Постоянная запись без `idempotencyKey`: ключ записи - участник и занятие. Записи создаются по одной, выбранное
  полное занятие - 409 до создания. Повтор безопасен без ключа от клиента.
- Загрузка: где ёмкость - только занятия, процент = занятые места / места; тренер, который берёт и визиты, считается по
  времени. Смешивать места и часы в одном проценте нельзя.
- `lastAssignedAt` не учитывает участников: подбор «наименее загруженного» не должен менять от занятия на 12 человек.
  Карточка календаря без `groupSessionId` и `status`: `entityId` - занятие.
- Публичное расписание сгруппировано по локальным дням и живёт в `bookings` (рядом со слотами); вместо `full` -
  `waitlistUntil`: он говорит и «полное», и «лист берёт до какого времени».
- В записи листа ожидания нет `clientId`: анонимизации клиента в коде нет, записи листа удаляются через 30 дней
  после занятия.
- `WAITLIST_ENROLLED` уходит без окна отмены, но ночное правило SMS сохранено; письмо - только если SMS не ушла; SMS
  по умолчанию выключена, как все SMS клиенту; сотрудникам - только колокольчик.
- `fromWaitlist` не входит в `BookingAfter`: подписчики различают автозапись по `origin: WAITLIST`.
- Удаление гостя из листа сотрудником не пишется в журнал: гость не клиент, записи в карточке у него нет.
- Запись гостя из листа сотрудником вне очереди - тем же путём создания, без `expectedVersion`: у записи листа своей
  версии нет, место проверяет блокировка занятия.
- Публичные чтения занятий без `GROUPS` отдают пустой ответ, а не 409: страница записи не ломается. Занятий без
  `GROUPS` и так нет: выключение при будущих занятиях - `LOCATION_FEATURE_IN_USE`. Окно занятия, места, перенос и
  массовые действия тоже без guard: они работают с уже созданными записями.
- Нагрузка `GROUP_SESSION_STAFF_BUSY`: `{ conflicts: [{ date, startAt, reason, label }] }` - кабинет показывает
  время и причину без второго запроса.
- Запись гостя из листа вне очереди - `POST .../group-sessions/:sessionId/waitlist/:entryId/enroll`, удаление -
  `DELETE .../waitlist/:entryId`. Полный список ручек - `docs/group-sessions-api.md`, он главнее раздела 11.1.
- Одно письмо на серию, `SERIES_CHANGED` - только клиентам с будущей записью. Тренер не получает колокольчик, когда
  коллега переносит всё его занятие (предложение на будущее: «Занятие перенесли»).
