# Рассылки и удержание: контракт API

План: [mailings-plan.md](./mailings-plan.md). Контракт написан 2026-12-13 по коду ветки `feature/mailings`.
Модуль выходит отдельным релизом. Все ответы - в обычной обёртке `BaseResponseDto` (`responseValue`).

## 0. Решения по коду (уточняют план)

1. **`SmsMessage.clientId String?`** (FK `Client`, `onDelete: SetNull`, индекс `[clientId, kind]`). Нужен проверке перед
   отправкой: у SMS сейчас нет клиента. Заполняют только рассылки.
2. **Перепроверка перед отправкой** для `MAILING_REPEAT | MAILING_LAPSED | MAILING_BIRTHDAY | MAILING_CAMPAIGN`: ветка в
   `SmsDeliveryService.stillWanted` до раннего `return true` для SMS без записи. Читает таблицы только на чтение (как
   `SmsBookingReader`, из-за цикла модулей): клиент есть, `mailingsOptOutAt` пуст, `bannedAt` пуст. Для сценариев ещё
   и нет будущей записи (`PENDING | CONFIRMED`, `startAt > now`, не удалена) в любом филиале бренда. Для разовой
   рассылки будущая запись не проверяется: у неё свой фильтр. `MAILING_TEST` - всегда да. Отброшенное SMS удаляется
   (`discard`), у `MailingSend.smsMessageId` FK `onDelete: SetNull`, и строка журнала показывает «Не отправлено:
   клиент записался или отказался» (статус `CANCELLED`, раздел 6).
3. **Сбой SMS рассылки** публикует существующее `sms.message-failed` (у него `bookingId: null`, колокольчик его не
   берёт). `SmsFailureService` пропускает `TEST` и `MAILING_TEST`.
4. **Страница записи филиала** - существующий `BookingPagesService.publishedSlugsByLocation` (первая по
   `publishedAt`, затем `createdAt`). План («первая созданная») уточнён: берём то же правило, что у остальных SMS.
5. **Две миграции**: значения enum отдельно (`..._mailings_enums`), затем таблицы (`..._mailings`).
6. **Отказ в карточке клиента** - отдельный `PATCH`, как блокировка, а не поле в `PUT` клиента: свой факт, своё
   событие, не надо слать весь профиль.
7. **Проход сценариев** запоминает себя: `MailingPass(locationId, day)` уникален. Крон раз в 15 минут; филиал, где
   наступило 11:00 и прохода за сегодня нет, проходит. Пропущенные дни догоняются до 3 дней назад (`dueDay`).
8. **Пробная SMS** - на `User.phone` текущего сотрудника, через очередь не идёт (как `SmsTestService`: создать строку
   и сразу `delivery.process`). Предел 10 в сутки на бренд (`SmsMessage.kind = MAILING_TEST` по филиалам бренда за
   24 часа).

## 1. Данные (crm-core)

Миграция enum:

- `SmsMessageKind += MAILING_REPEAT, MAILING_LAPSED, MAILING_BIRTHDAY, MAILING_CAMPAIGN, MAILING_TEST`.
- `AuditEntity += MAILING_SCENARIO, MAILING_SETTINGS, MAILING_CAMPAIGN`.
- `AuditEvent += MAILING_SCENARIO_UPDATED, MAILING_SETTINGS_UPDATED, MAILING_CAMPAIGN_SENT, MAILING_CAMPAIGN_SCHEDULED,
  MAILING_CAMPAIGN_UPDATED, MAILING_CAMPAIGN_CANCELLED, CLIENT_MAILINGS_OPT_OUT_CHANGED`.
- Новые enum: `MailingScenarioType { REPEAT, LAPSED, BIRTHDAY }`, `MailingCampaignStatus { SCHEDULED, SENDING, SENT,
  CANCELLED }`, `MailingSendStatus { QUEUED, SKIPPED }`, `MailingSkipReason { OPTED_OUT, BANNED, RECENTLY_MESSAGED,
  HAS_FUTURE_BOOKING, NO_SMS_SERVICE, NO_BOOKING_PAGE, LOCATION_FILTERED }`.

Миграция таблиц:

```prisma
model Service { repeatIntervalDays Int? @db.SmallInt }        // 1..365
model Client  { mailingsOptOutAt DateTime? }
model SmsMessage { clientId String? }                          // FK Client SetNull, @@index([clientId, kind])

model MailingSettings {            // строки нет - значения по умолчанию
  brandId       String @id
  frequencyDays Int    @default(3) @db.SmallInt   // 1..30
  updatedAt     DateTime @updatedAt
}

model MailingScenario {
  id          String @id @default(uuid())
  brandId     String
  type        MailingScenarioType
  enabled     Boolean  @default(false)
  enabledAt   DateTime?                 // день включения: поводы раньше него не срабатывают
  text        String?  @db.VarChar(300) // null - текст по умолчанию
  days        Int?     @db.SmallInt     // LAPSED 14..365 (60), BIRTHDAY 0..14 (3), REPEAT null
  locationIds String[]                  // пусто - все филиалы
  promotions  Json     @default("[]")   // MailingPromotionChoice[]: { locationId, priceRuleId }
  updatedAt   DateTime @updatedAt
  @@unique([brandId, type])
}

model MailingCampaign {
  id          String @id @default(uuid())
  brandId     String
  authorId    String?                   // User, SetNull
  authorName  String @db.VarChar(201)
  filters     Json                      // MailingCampaignFilters
  text        String @db.VarChar(300)
  promotions  Json   @default("[]")
  status      MailingCampaignStatus
  scheduledAt DateTime?                 // null - отправить сразу
  sentAt      DateTime?
  queued      Int @default(0)
  skipped     Int @default(0)
  idempotencyKey String?                  // уникален в бренде: @@unique([brandId, idempotencyKey])
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  @@index([brandId, createdAt])
  @@index([status, scheduledAt])
}

model MailingSend {
  id           String @id @default(uuid())
  brandId      String
  clientId     String                   // Client, Cascade
  scenario     MailingScenarioType?
  campaignId   String?                  // MailingCampaign, Cascade
  occasionKey  String @db.VarChar(64)   // REPEAT/LAPSED - id визита, BIRTHDAY - год, кампания - id кампании
  locationId   String?                  // филиал отправки; null, если его нет
  smsMessageId String? @unique          // SmsMessage, SetNull
  linkCode     String? @db.VarChar(16)
  serviceId    String?                  // услуга повода (REPEAT), для текста и ссылки
  status       MailingSendStatus
  skipReason   MailingSkipReason?
  sendAt       DateTime                 // когда SMS уходит (или ушла бы)
  createdAt    DateTime @default(now())
  @@unique([clientId, scenario, occasionKey])   // для кампании scenario null: уникальность по [clientId, campaignId]
  @@unique([clientId, campaignId])
  @@index([brandId, sendAt])
  @@index([brandId, clientId, status, sendAt])
  @@index([campaignId, status])
}

model MailingLink {
  code         String @id @db.VarChar(16)  // 7 символов, алфавит и генератор - как у BookingShortLink
  locationId   String
  bookingPageId String?                     // SetNull при удалении страницы: ссылка ведёт на другую страницу филиала
  serviceId    String?
  staffId      String?
  priceRuleId  String?
  utmCampaign  String @db.VarChar(64)       // repeat | lapsed | birthday | campaign-<id>
  expiresAt    DateTime                     // +60 дней
  createdAt    DateTime @default(now())
}

model MailingPass {
  locationId String
  day        String @db.VarChar(10)        // YYYY-MM-DD в зоне филиала
  queued     Int
  skipped    Int
  createdAt  DateTime @default(now())
  @@id([locationId, day])
}
```

Уникальность `[clientId, scenario, occasionKey]` в Postgres не срабатывает при `scenario = null`, поэтому у кампаний
своя `[clientId, campaignId]`. Конфликт уникальности - «повод уже обработан», не ошибка.

## 2. Права

`Claim.MAILING = 'mailing'`, scope `SHARED` (G), группа как у лояльности. read: по умолчанию OWNER, MANAGER,
настраивается для STAFF. write: OWNER, MANAGER, для STAFF не настраивается, зависит от read. `PERMISSIONS_VERSION` + 1,
`docs/frontend-permissions.json` (описания: read - «Видеть рассылки и отчёт», write - «Настраивать сценарии и
отправлять рассылки»).

## 3. Кабинет: `brands/:brandId/mailings`

Все `Read(Claim.MAILING)`, изменения `Write(Claim.MAILING)`.

### 3.1 `GET /overview`

```ts
MailingOverviewDto {
  settings: { frequencyDays: number; sendTime: '11:00' };
  scenarios: MailingScenarioDto[];               // всегда три: REPEAT, LAPSED, BIRTHDAY
  locations: MailingLocationDto[];               // активные филиалы бренда
  warnings: MailingWarningDto[];
  lengthContext: SmsLengthContextDto;            // salon - бренд, longestStaff - по всем филиалам, link - пример /r/
  defaults: { REPEAT: string; LAPSED: string; BIRTHDAY: string; CAMPAIGN: string };
  coverage: { servicesWithInterval: number; servicesTotal: number; clientsWithBirthDate: number; clientsTotal: number };
  filters: { levels: { id: string; name: string }[] | null;   // null - бонусная программа выключена
             abonements: boolean };                            // есть шаблоны абонементов
}
MailingScenarioDto {
  type: 'REPEAT' | 'LAPSED' | 'BIRTHDAY';
  enabled: boolean; enabledAt: string | null;
  text: string | null;                           // null - defaults[type]
  days: number | null;
  locationIds: string[];
  promotions: { locationId: string; priceRuleId: string }[];
  stats: MailingStatsDto;                        // за 30 дней
}
MailingStatsDto { sent: number; delivered: number; booked: number; upcoming: number; revenue: string; skipped: number }
MailingLocationDto { id: string; name: string; timezone: string; currency: string; smsReady: boolean; bookingPage: boolean }
MailingWarningDto {
  kind: 'NO_SMS_SERVICE' | 'NO_BOOKING_PAGE' | 'PROMOTION_ENDED';
  locationId: string; locationName: string;
  scenario: 'REPEAT' | 'LAPSED' | 'BIRTHDAY' | null;   // PROMOTION_ENDED - чей выбор
  promotionName: string | null;
  skipped30d: number;                                  // для NO_*: сколько клиентов пропущено за 30 дней
}
```

`revenue` - строка-деньги в валюте бренда (у всех филиалов бренда одна валюта; иначе - валюта первого филиала).
`stats` (раздел 13.2 плана): `sent` - строки `QUEUED` с SMS (не удалённой), `delivered` - SMS `DELIVERED`, `booked` -
записи, отнесённые этому сценарию; `upcoming` - из них ещё не наступившие (`PENDING | CONFIRMED`); `revenue` - сумма
`COALESCE(customPrice, chargedPrice)` позиций завершённых из них; `skipped` - `SKIPPED`.

**Отнесение записи** (одно правило везде): запись клиента бренда, не удалена, `createdAt` в
`(sendAt, sendAt + 14 дней]` последнего отправленного (`QUEUED`, SMS не удалена) `MailingSend` этого клиента до
`createdAt`. Запись относится только к одному сообщению. Чтение записей - новый метод в
`BookingsAggregatesModule` (бронирования владеют записями), атрибуция - в модуле рассылок.

### 3.2 `PUT /settings` `{ frequencyDays: 1..30 }` -> `settings`. Событие `mailing.settings-changed`, аудит.

### 3.3 `PUT /scenarios/:type`

```ts
UpdateMailingScenarioDto {
  enabled: boolean;
  text: string | null;                      // проверка как у уведомлений, семья MAILING; равный умолчанию -> null
  days: number | null;                      // обязателен для LAPSED и BIRTHDAY, null для REPEAT
  locationIds: string[];                    // филиалы бренда; пусто - все
  promotions: { locationId: string; priceRuleId: string }[];  // не больше одной на филиал; акция филиала, живая
}
```

Ответ - `MailingScenarioDto`. `enabledAt` ставится при включении (было выключено), при выключении не стирается.
Событие `mailing.scenario-changed { scenario, enabled }` с аудитом изменённых полей. Ошибки:
`MAILING_PROMOTION_INVALID` (400, не та акция), `SMS_TEXT_*` (400, `field: 'text'`).

### 3.4 `GET /promotions`

Акции, которые можно поставить в ссылку, по всем филиалам бренда (роль с `mailing` без `pricing` тоже их видит):

```ts
MailingPromotionOptionDto { id: string; locationId: string; name: string; publicName: string | null;
  promoCode: string | null; birthday: boolean; status: 'ACTIVE' | 'SCHEDULED' }
```

Живая = `PROMOTION`, не в архиве, включена, канал `ONLINE`, не только товары, статус `ACTIVE | SCHEDULED`.
`birthday` - `clientFilter = BIRTHDAY`. Через `PromotionPublicService` модуля цен (новые методы
`listForMailings`, `promotionNames`): там уже живут публичные правила акций, `PricingFacade` их не отдаёт.

Предвыбор для «Дня рождения»: строки сценария ещё нет (или `promotions` пуст и сценарий ни разу не включали) - ответ
`GET /overview` для BIRTHDAY возвращает `promotions` с первой живой `birthday` акцией каждого филиала. Салон видит её в
диалоге до сохранения.

### 3.5 Интервалы услуг

- `GET /service-intervals?locationId=` -> `{ categories: { id: string | null; name: string; services: { id; title;
  status: 'ACTIVE' | 'INACTIVE'; repeatIntervalDays: number | null }[] }[] }` (категории и услуги по порядку каталога;
  без категории - `id: null`, «Без категории»).
- `PUT /service-intervals` `{ locationId, items: { serviceId, repeatIntervalDays: 1..365 | null }[] }` (до 500) ->
  204. Через `ServicesModule` (новый метод сервиса записи услуг): `service.updated` с аудитом на каждую изменённую
  услугу, одна транзакция. Право - `Write(MAILING)`.

### 3.6 Разовые рассылки

```ts
MailingCampaignFilters {
  locationIds: string[];            // филиал последнего визита; пусто - все
  staffIds: string[];               // был у мастера (любой завершённый визит)
  serviceIds: string[];             // был на услуге
  lastVisitFrom: string | null;     // YYYY-MM-DD, день последнего визита в зоне его филиала
  lastVisitTo: string | null;
  futureBooking: 'ANY' | 'YES' | 'NO';
  birthMonth: number | null;        // 1..12
  levelIds: string[];               // уровни бонусной программы; первый уровень = levelId null
  bonusesExpiring: boolean;         // бонусы сгорают в ближайшие 30 дней
  abonementEnding: boolean;         // активный абонемент: остался 1 визит или validUntil через 14 дней и меньше
}
```

Аудитория - клиенты бренда хотя бы с одним завершённым визитом (без визита нет филиала отправки).

- `POST /campaigns/preview` (право `Write`: превью нужно только тому, кто отправляет) `{ filters }` -> `{ recipients: number; skipped: { reason: MailingSkipReason; count:
  number }[]; byLocation: { locationId; recipients }[] }`. Причины: `OPTED_OUT`, `BANNED`, `RECENTLY_MESSAGED`,
  `NO_SMS_SERVICE`, `NO_BOOKING_PAGE`. Считается на сейчас; «недавно писали» - от момента, когда SMS уйдёт (ночью -
  9:00 филиала), как при отправке.
- `POST /campaigns` (заголовок `Idempotency-Key`, уникален в бренде; повтор с тем же ключом отдаёт ту же кампанию)
  `{ filters, text, promotions, scheduledAt: string | null }`. `scheduledAt` - ISO-момент, от «через 10 минут» до
  +30 дней, время 9:00-21:00 по зоне первого филиала, из которого идёт рассылка: первый (по дате создания) филиал
  бренда из `filters.locationIds`, при пустом фильтре - первый филиал бренда. Фронтенд выбирает время в той же зоне.
  В остальных филиалах ночью SMS сдвинет `eventSendAt`. Иначе 400 `MAILING_CAMPAIGN_SCHEDULE_INVALID`. Ответ -
  `MailingCampaignDto`. Без `scheduledAt` - сразу, без получателей 400 `MAILING_AUDIENCE_EMPTY`: кампания создаётся
  в статусе `SENDING`, пачки по 500 клиентов - каждая своя транзакция (`MailingSend`, SMS, счётчики). Последняя
  пачка переводит `SENDING -> SENT` и публикует `mailing.campaign-sent` в той же транзакции. Если процесс упал,
  `MailingCampaignsCron` подбирает `SENDING`, не обновлявшуюся 5 минут, и досылает; повтор идемпотентен
  уникальностью `[clientId, campaignId]`. С `scheduledAt` - `SCHEDULED`, `mailing.campaign-scheduled`.
- `GET /campaigns?page&pageSize` (общие `PaginationRequestDto` / `PaginationResponseDto`) ->
  `PaginationResponseDto<MailingCampaignDto>`, новые сверху (запланированные - по
  `scheduledAt`, первыми).
- `GET /campaigns/:id` -> `MailingCampaignDto`.
- `PUT /campaigns/:id` - только `SCHEDULED`: `{ filters, text, promotions, scheduledAt }` (тело как у `POST`;
  `scheduledAt` обязателен, `null` - 400 `MAILING_CAMPAIGN_SCHEDULE_INVALID`: отправить сейчас - отменить и создать
  новую), `mailing.campaign-updated`.
  Иначе 409 `MAILING_CAMPAIGN_NOT_SCHEDULED`.
- `POST /campaigns/:id/cancel` - только `SCHEDULED` -> `CANCELLED`, `mailing.campaign-cancelled`.

```ts
MailingCampaignDto { id; status; text; filters: MailingCampaignFilters; promotions; authorName: string;
  scheduledAt: string | null; sentAt: string | null; createdAt: string;
  audience: string;                  // готовая строка «Все клиенты», «Филиал «Центр» · последний визит до 01.09»
  stats: MailingStatsDto | null }    // null у SCHEDULED и CANCELLED
```

Запланированные отправляет `MailingCampaignsCron` (`@ExclusiveCron`, раз в минуту, `status = SCHEDULED` и
`scheduledAt <= now`, плюс зависшие `SENDING`, см. выше).

### 3.7 `GET /sends` - журнал

Параметры: `page`, `pageSize` (общий `PaginationRequestDto`), `scenario?` (`REPEAT | LAPSED | BIRTHDAY`), `campaignId?`, `status?`
(`SENT | DELIVERED | FAILED | SKIPPED | CANCELLED`), `locationId?`, `from?`, `to?` (ISO, по `sendAt`), `search?`
(имя или телефон).

```ts
MailingSendDto { id; sendAt: string; client: { id; name: string; phone: string } ;
  source: { scenario: 'REPEAT' | 'LAPSED' | 'BIRTHDAY' } | { campaignId: string; text: string };
  locationId: string | null; locationName: string | null;
  status: 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED' | 'SKIPPED' | 'CANCELLED';
  skipReason: MailingSkipReason | null;
  smsErrorCode: string | null;
  booking: { id: string; locationId: string; startAt: string; status: BookingStatus } | null }  // отнесённая запись
```

Статус строки: `SKIPPED` - пропуск; `QUEUED` без SMS - `CANCELLED`; иначе статус SMS (`QUEUED`, `SENT`,
`DELIVERED`, `NOT_DELIVERED | FAILED | UNKNOWN` -> `FAILED`).

### 3.8 `POST /test` - «Отправить себе»

`{ type: 'REPEAT' | 'LAPSED' | 'BIRTHDAY' | 'CAMPAIGN'; text: string | null; locationId: string; promotions }` ->
`SmsMessageDto` (как у пробной SMS уведомлений). Номер - `User.phone` текущего сотрудника, иначе 409
`MAILING_TEST_NO_PHONE`. Филиал без готового SMS-сервиса - 409 `SMS_NOT_READY`, без страницы записи - 409
`MAILING_NO_BOOKING_PAGE`. Больше 10 за сутки на бренд - 429 `MAILING_TEST_LIMIT`. Значения: имя - имя сотрудника,
услуга - первая услуга филиала с интервалом (иначе первая активная), мастер - сам сотрудник, если он мастер, иначе
первый активный мастер; ссылка - настоящая `/r/` с акцией филиала из `promotions`.

## 4. Тексты

Семья `SmsTextFamily.MAILING`, переменные `clientName, salon, service, staff, link` (новая переменная `service`,
резерв 30 знаков, длиннее - обрезаем с «…» при отправке). В `CAMPAIGN` нет `service` и `staff`: проверка текста
кампании - отдельная семья `MAILING_CAMPAIGN` с `clientName, salon, link`. Предел - 134 знака UCS2 в худшем случае,
как у уведомлений. Ссылка в худшем случае - `<домен>/r/Ab3dE7k` без схемы, как короткие ссылки остальных SMS.

Тексты по умолчанию (в `defaults`):

- REPEAT: `{clientName}, пора повторить «{service}». Записаться: {link}`
- LAPSED: `{clientName}, давно вас не видели. Будем рады снова: {link}`
- BIRTHDAY: `{clientName}, {salon} поздравляет с днём рождения! Записаться: {link}`
- CAMPAIGN: `{clientName}, {salon}: ` (начало для своего текста)

## 5. Сценарии: проход

`MailingScenariosCron` (`@ExclusiveCron`, каждые 15 минут). Филиал (активный, бренд с хотя бы одним включённым
сценарием), где `dueDay(now, tz, 11)` = сегодня и нет `MailingPass(locationId, сегодня)`: поводы трёх сценариев по
разделу 4 плана за дни `[max(сегодня - 3, день включения сценария), сегодня]`, в порядке BIRTHDAY, REPEAT, LAPSED.
Каждый повод - одна короткая транзакция: проверки, `MailingSend`, `MailingLink`, `SmsOutboxService.enqueue`
(новый метод фасада `ClientNotificationsFacade.queueMailingSms(tx, draft)`), `sendAt = eventSendAt(now, tz)`.
В конце - `MailingPass` и `mailing.scenario-pass-done`, если что-то поставлено или пропущено. Данные клиентов и
визитов - через экспортируемые сервисы чтения владельцев (`ClientActivity` - модуль клиентов, визиты - агрегаты
бронирований); прямых запросов к чужим таблицам в модуле рассылок нет.

Причины пропуска сценариев: `OPTED_OUT`, `BANNED`, `RECENTLY_MESSAGED`, `HAS_FUTURE_BOOKING`, `NO_SMS_SERVICE`,
`NO_BOOKING_PAGE`. Филиал отправки не входит в `locationIds` сценария - повод не создаётся вовсе (не пропуск).

Хранение: `MailingSend` и `MailingLink` - 12 месяцев, `MailingPass` - 30 дней (`MailingRetentionCron`, раз в сутки
в 4:15). Ссылке после 60 дней остаётся только страница, так что удалённая через год ссылка ведёт на 404.

## 6. Публичные

- `GET public/mailing-links/:code` (`@StrictRateLimit`, `no-store`) -> `{ slug: string; serviceId: string | null;
  staffId: string | null; promotion: { id: string; code: string | null } | null; utm: { source: 'klendo'; medium:
  'sms'; campaign: string } }`. Ссылка старше `expiresAt` - только `slug` и `utm` (без услуги, мастера, акции).
  Страница снята с публикации - другая опубликованная страница филиала; нет ни одной - 404
  `MAILING_LINK_NOT_FOUND`. Акция больше не живая - `promotion: null`.
- `GET public/bookings/me` получает `mailings: { available: boolean; optedOut: boolean } | null` (`null` - у записи
  нет клиента). `available` - у бренда включён хотя бы один сценарий или была рассылка за 90 дней.
- `POST public/bookings/me/mailings-opt-out` и `DELETE` (204). Пишет модуль клиентов:
  `client.mailings-opt-out-changed`, аудит, актор - клиент. Запись без клиента - 404. Повтор без изменения - 204
без события.

## 7. Существующие ответы

- `ServiceResponseDto`, `CreateServiceDto`, `UpdateServiceDto`, строка каталога: `repeatIntervalDays: number | null`.
- `ClientResponseDto`: `mailingsOptOutAt: string | null`.
- `PATCH brands/:brandId/clients/:id/mailings-opt-out` `{ optedOut: boolean }` -> 204, `Write(Claim.CLIENT)`.
- `SmsMessageKind` в `SmsMessageDto` и фильтре журнала SMS: новые виды.

## 8. Коды ошибок

`MAILING_PROMOTION_INVALID`, `MAILING_CAMPAIGN_NOT_SCHEDULED`, `MAILING_CAMPAIGN_SCHEDULE_INVALID`,
`MAILING_TEST_NO_PHONE`, `MAILING_TEST_LIMIT`, `MAILING_NO_BOOKING_PAGE`, `MAILING_LINK_NOT_FOUND`,
`MAILING_AUDIENCE_EMPTY` (отправка, когда получателей 0).
