# Сеть филиалов и своя кнопка: технический план бэкенда

Контракт: [booking-network-api.md](./booking-network-api.md). Продукт: `crm-frontend/docs/verticals-plan/04-set-filialov.md`,
`05-svoya-knopka.md`. Фронт и виджет: `crm-frontend/docs/verticals-plan/04-tech-frontend.md`.
Версия 2 от 2026-12-15: учтены три независимых архитектурных ревью (блокеры: удалённый филиал в связке, филиал
маршрута вместо якоря, 404 адреса закрытого участника; важные: явный вид страницы, воронка, гонки записи, бэкфилл,
выкладка).

## 0. Принципы

- Канал (страница, виджет) - агрегат `booking-channels`. Состав филиалов - часть агрегата (связка).
- Каналы одного филиала не меняются ни в данных, ни в поведении.
- **Филиал маршрута кабинета служит только для поиска канала и гарда.** Всё остальное (адрес, публикация, название,
  статистика) берёт якорь `channel.locationId` и участников канала.
- **Участник** = строка связки + активный филиал. **Открытый** = участник + `PUBLIC` + услуги для записи + смены с
  сегодня. Участник решает, существует ли адрес; открытость - только показ в списках выбора.
- Правила - чистые функции в `rules/` модуля, сервисы - одна реализация. Другие модули получают их через сервисы
  экспорта модуля, `rules/` не импортируют.
- Реакции на жизнь филиала (удаление, создание, адрес) - идемпотентные подписчики доменных событий.
- Ни одного HTTP-вызова в транзакции. Ни одной записи в строку `Location` из транзакций записи и продаж.

## 1. Миграции

Три миграции, таймстемпы после последней применённой (`20261215120000_custom_plan_request`):

1. `20261215130000_booking_network_enums` - только enum: `BookingPageScope` (`LOCATION`, `NETWORK`),
   `ALTER TYPE "BookingWidgetTrigger" ADD VALUE 'NONE'` (значение enum нельзя использовать в той же транзакции, как в
   `20261214120000_mailings_enums`).
2. `20261215130100_booking_network` - таблицы и колонки:

```prisma
model BookingPage { scope BookingPageScope @default(LOCATION); locations BookingPageLocation[] }
model BookingPageLocation {
  pageId     String
  locationId String
  sortOrder  Int
  page     BookingPage @relation(fields: [pageId], references: [id], onDelete: Cascade)
  location Location    @relation(fields: [locationId], references: [id], onDelete: Cascade)
  @@id([pageId, locationId])
  @@index([locationId])
}
// BookingWidgetLocation - то же с widgetId.
model BookingPageStats   { branchSelects Int @default(0) }
model BookingWidgetStats { branchSelects Int @default(0) }
model Location {
  bookingSlug   String   @default(dbgenerated("'f-' || substr(md5(random()::text), 1, 10)")) @db.VarChar(48)
  latitude      Decimal? @db.Decimal(9, 6)
  longitude     Decimal? @db.Decimal(9, 6)
  /// «страна, город, адрес», для которого посчитаны координаты; не совпал с текущим - пересчёт.
  geocodedQuery String?  @db.VarChar(400)
  @@unique([brandId, bookingSlug])
}
```

   - **Default у `bookingSlug`** - страховка для прямых `location.create` в e2e-фикстурах и сидах (35 файлов) и для
     старых реплик в окне выкладки. Код приложения всегда пишет нормальный адрес (раздел 3).
   - **Бэкфилл** - блок `DO $$ … $$` в этой же миграции: филиалы `ORDER BY "brandId", "createdAt", id`; база -
     транслит имени явной таблицей `translate`/`replace` для **заглавных и строчных** букв (не `lower()`: под локалью
     `C` он не трогает кириллицу), `[^a-z0-9]+` → `-`, обрезка дефисов, `left(…, 44)`, пусто → `filial`. Кандидаты
     `base`, `base-2` … `base-30` (как `draftSlugCandidates`), первый не занятый в бренде и не из резерва; иначе
     `base-` + 6 символов `md5(id)`. Затем уникальный индекс.
   - Порядок нумерации в TS-генерации тот же (занятые в бренде, включая удалённые филиалы).
3. `20261215130200_drop_map_widget_url` - `DROP COLUMN map_widget_url`. Прода нет; на stage принимаем окно ошибок
   старых реплик при выкладке (до 180 с), это записано в отчёте релиза.

`BookingTrafficStat` не меняется: выбор филиала пишется в `views` выбранного филиала (контракт 4.4).

## 2. Модуль `booking-channels`

### 2.1 Файлы

| Файл | Что |
| --- | --- |
| `rules/channel-members.ts` | `normalizeMembers({ ownerId?, requested, activeBrandIds, minimum })` → `{ locationIds }` или `BOOKING_CHANNEL_LOCATIONS_INVALID`: уникальность, бренд, активность, минимум (2 у сетевой страницы), владелец виджета в списке; `nextAnchor(members, anchorId)` - якорь, если он остался, иначе первый |
| `rules/booking-page-limits.ts` | `pageLimitViolation(scope, { ownPageExists, networkPageExists })` |
| `rules/location-open.ts` | `isLocationOpen(facts)`, `publishBlocker(facts)` |
| `rules/booking-page-path.ts` | `bookingPagePath(slug, bookingSlug?)` |
| `rules/channel-event-target.ts` | куда пишется событие: итог канала, статистика источников какого филиала |
| `rules/widget-title-free.ts` | `freeTitle(title, taken)` → `title`, `title 2`… (передача виджета) |
| `services/channel-members.service.ts` | чтение и запись связки обоих каналов; `assertCanManage(token, ids)` |
| `services/location-openness.service.ts` | `openLocationIds(ids)`, `publishBlockers(ids)` - пакетно; экспортируется для `location-setup` |
| `services/booking-page-links.service.ts` | `pathsByLocation(ids)`, `pathFor(pageId, locationId)` - единственный источник путей; экспортируется |
| `services/public-channel-response.service.ts` | сборка публичных ответов корня и адреса участника для страницы и виджета |
| `subscribers/channel-membership.subscriber.ts` | `LocationDeleted` и `LocationCreated` (сеть), см. 2.6 |
| `subscribers/public-page-list-cache.subscriber.ts` | `LocationUpdated`, `LocationDeleted` → инвалидация sitemap |
| DTO | `public-channel-location.dto.ts`, `public-booking-network.dto.ts`, `channel-location-label.dto.ts`, `channel-location-stats.dto.ts`, `booking-network-page-summary.dto.ts` |
| interfaces, enums | по одному на файл (`BookingPageScope` реэкспорт из Prisma, как другие enum модуля) |

Транслит: `slugifyName` и таблица переезжают в `src/shared/i18n/transliterate.ts` (текстовая утилита рядом с i18n,
нужна каналам и филиалам). В CLAUDE.md в список shared добавляется «transliteration».

### 2.2 Открытость - одно правило

`LocationOpennessService.openLocationIds(ids)` - три запроса:

1. филиалы: `id, timezone, bookingVisibility` активных из списка;
2. `ServiceCatalogFacade.bookableLocationIds(ids)` - новый пакетный метод (`groupBy locationId`);
3. `StaffService.locationIdsWithShiftsFrom(byLocation: Map<id, today>)` - `staff.findMany({ where: { locationId in,
   status: ACTIVE, OR: [{ locationId: id_i, shifts: { some: { date: { gte: today_i } } } }…] }, distinct: ['locationId'],
   select: { locationId } })`. `today_i` по зоне филиала.

Публикация (`BookingChannelPublishService`) и «Запуск салона» (`publishBlockers`) идут через этот же сервис.
`hasShiftsFrom` и `countBookableServices` в публикации заменяются; в запуске `countBookableServices` остаётся для
цифры в UI. Кэша нет.

### 2.3 Запись канала

Общий порядок `create/update/changeStatus/delete` страницы и виджета:

1. Найти канал по `{id}` и филиалу маршрута (якорь или участник). Дальше филиал маршрута не используется.
2. Транзакция `withTransactionRetry`:
   - **страницы:** `AdvisoryLock.xact(tx, 'booking-page-limits', brandId)`;
   - `SELECT … FOR UPDATE` строки канала (update, status, delete);
   - перечитать участников внутри транзакции;
   - `normalizeMembers` по активным филиалам бренда якоря;
   - `ChannelMembersService.assertCanManage(token, activeOld ∪ new)`: `hasPermission(token, Write(BOOKING_CHANNEL),
     id, true)` по каждому, иначе `ForbiddenException`. Это чтение токена, повтор транзакции безопасен;
   - только `create`: лимит (`pageLimitViolation`) - своя страница у филиала (`scope = LOCATION`, активный филиал) или
     сетевая у бренда (`scope = NETWORK`, якорь активен);
   - адрес (`assertSlugAvailable`): свободен или принадлежит этому каналу (`existing.id === pageId`, без сравнения
     филиала); название виджета - в филиале-якоре;
   - запись канала, `deleteMany` + `createMany` связки; у сетевой страницы якорь = `nextAnchor`;
   - событие + аудит. В снимок аудита - синтетическое поле `locationIds`, рендер выводит названия филиалов
     (`ru.json` `audit.fields.locationIds` «Филиалы»).
3. После коммита - инвалидация sitemap.

`rethrowPrisma` различает ограничение по `meta.target` (slug, titleKey), остальные P2002 пробрасывает.

`createDraft` (подписчик `LocationCreated`): после `withSubjectLock` филиала берёт `booking-page-limits` и проверяет
**свою** страницу (`scope = LOCATION`).

Публикация: страница филиала и виджет - готовность якоря, как сейчас. Сетевая страница - `openLocationIds(участники)`
не пуст, иначе `409 BOOKING_CHANNEL_NOT_BOOKABLE`.

**Lock order** (CLAUDE.md, рядом с локами рассылок): `booking-page-limits` (бренд) → строка канала. Запись канала не
берёт других локов.

### 2.4 Чтения кабинета

- `list(locationId)`: `where: { location: ACTIVE, OR: [{ locationId }, { locations: { some: { locationId } } }] }`,
  `include: { locations: { where: { location: ACTIVE }, orderBy: sortOrder, include: { location: { select: label } } } }`.
- `locations` в ответе: у канала без связки - сам якорь; `pagePath` из `BookingPageLinksService`.
- `GET /network`: страница `scope = NETWORK` бренда филиала, `locationCount` активных участников, `includesLocation`.
  Маршрут объявлен до `:pageId`.
- Статистика: `forPages(ids)`/`forWidgets(ids)` без фильтра по филиалу маршрута; новый
  `BookingsAggregatesService.countCreatedByChannelLocations(pageIds, widgetIds)` одним `groupBy [канал, locationId]` даёт
  итог и `byLocation`. Старый `countCreatedByChannels(locationId, …)` удаляется. Фильтр `byLocation` по
  `Read(BOOKING_CHANNEL)` - в контроллере.

### 2.5 Публичные ответы

- `getPage(slug)`: `getPublishedBySlug` - якорь активен (у сетевой - хотя бы один участник активен; якорь всегда
  участник). Сетевая: `openLocationIds(участники)` → профили → `locations`; `setup`, `reviews` = `null`; `location` -
  якорь. Своя: `network` = опубликованная сетевая страница бренда, где филиал участник, с её открытыми участниками.
- `getPageLocation(slug, bookingSlug)`, `getWidgetLocation(widgetId, bookingSlug)`: параметр проверяется регэкспом и
  длиной до запроса; участник по `(бренд якоря, bookingSlug)`; не участник - `404`. Ответ с `location/setup/reviews`
  участника; закрытый участник получает обычный ответ, форма покажет закрытый филиал.
- Профили: `Promise.all(LocationService.findPublicProfile)` через кэш настроек; профиль бренда один на бренд.
- Виджет пишет историю установок на обоих маршрутах.

### 2.6 Подписчик состава `ChannelMembershipSubscriber`

- **`LocationDeleted`**: в одной транзакции на канал (`withSubjectLock` канала):
  - удалить строки удалённого филиала из связок страниц и виджетов;
  - сетевая страница: якорь = `nextAnchor`;
  - виджет, у которого удалён владелец: остаётся скрытым вместе с филиалом, как сейчас (у виджета нет якоря);
  - событие `BookingPageUpdated`/`BookingWidgetUpdated` с системным актором и аудитом «Филиалы».
  Восстановление филиала его не возвращает.
- **`LocationCreated`**: сетевая страница бренда есть - добавить филиал в конец (`sortOrder` max+1), событие и аудит.
- Синхронизация к текущему состоянию: обработчик читает текущие связки и активность, повтор ничего не меняет. Тест
  `expectOrderIndependent` (создание и удаление одного филиала в любом порядке).

### 2.7 Запись гостя и события

- `BookingChannelAttributionService.resolve`: канал опубликован, `locationId` - участник (у канала без связки - якорь).
  Открытость проверяет запись.
- `RecordBookingChannelEventDto.locationId?: uuid`; `BRANCH_SELECT` без него - 400; не участник - 404.
- `rules/channel-event-target.ts` + `BookingChannelStatsService`:

| Событие | Итог канала (`*Stats`) | Статистика источников |
| --- | --- | --- |
| `VIEW`, `FORM_OPEN` без `locationId`, сетевой канал | `views`/`formOpens` | не пишется |
| `VIEW`, `FORM_OPEN` без `locationId`, канал одного филиала | `views`/`formOpens` | якорь, как сейчас |
| `VIEW`, `FORM_OPEN` с `locationId` | `views`/`formOpens` | `locationId` |
| `BRANCH_SELECT` | `branchSelects` | `views` выбранного филиала |
| `SERVICE_SELECT`, `SLOT_SELECT` | - | `locationId ?? якорь` |

Воронка источников (`sources-report.ts`) не меняется.

### 2.8 Пути на страницу

`BookingPageLinksService` заменяет `publishedSlugsByLocation`, `publishedPagesByLocation`, `publishedSlug`:

- `pathsByLocation(ids) → Map<locationId, { pageId, path }>`: своя опубликованная страница (самая ранняя), иначе
  опубликованная сетевая страница, где филиал участник: `slug/bookingSlug`. Проверки открытости нет: ссылка не должна
  зависеть от расписания.
- `pathFor(pageId, locationId)`: для ссылок с сохранённым `bookingPageId`.

| Потребитель | Было | Стало |
| --- | --- | --- |
| `mailings` (`mailing-brand.service.ts`, `mailing-links.service.ts`, `MailingLocation.page`, `MailingLinkTarget`) | `slug` | `path` |
| `client-notifications/loyalty` (абонементы, бонусы) | `slug` в тексте SMS и email | `path`; проверка длины SMS берёт реальный путь филиала (`sms-length.rules.ts`), тест с сетевым путём 48+48 |
| `loyalty-public` `PublicCertificateLocationDto` | `bookingPageSlug` | `bookingPagePath` |
| `client-booking-channel.service.ts` («Записаться снова») | `bookingPageSlug` | `bookingPagePath`: страница записи гостя, у сетевой - путь филиала записи |
| `client-notifications` `SmsLengthContext` | `link` | новое `bookingPageLink`: реальная ссылка филиала (`SmsLocationService` через `BookingPageLinksModule`) |
| `location-setup` | `list(locationId)[0]`, `mapWidgetUrl` | `forSetup` + `publishBlockers`; `hasMap` = есть координаты |

`BookingPageLinksService` живёт в отдельном `BookingPageLinksModule` без импортов: `BookingChannelsModule` импортирует
`ClientNotificationsModule`, а уведомления, рассылки, лояльность и публичные сертификаты импортируют только ссылки.

### 2.9 Sitemap

`listPublished` → `{ slug, locationSlug, updatedAt }`: страницы филиалов (`PUBLIC` якоря), корни сетевых (есть
активный `PUBLIC` участник) и адреса `PUBLIC` участников без своей опубликованной страницы (`updatedAt` = позднее из
страницы и филиала). Кэш инвалидируется сохранением каналов и `PublicPageListCacheSubscriber` (`LocationUpdated`,
`LocationDeleted`); модуль `location` о каналах не знает.

### 2.10 «Запуск салона»

`location-setup.service.ts`: `bookingPage` - своя опубликованная, иначе опубликованная сетевая (участник), иначе
черновик своей; `scope`, `path`. `publishBlocker` из `LocationOpennessService.publishBlockers`. Пункт готовности
`ADDRESS_MAP` (`hasMap` из `mapWidgetUrl`) становится «есть координаты».

### 2.11 Виджет

`normalizeBookingWidgetTrigger`: `INLINE` → `INLINE_BUTTON`; `NONE` с `DIALOG`/`SIDEBAR` сохраняется.

## 3. Модуль `location`

- **`bookingSlug` при создании:** внутри транзакции создания `AdvisoryLock.xact(tx, 'location-booking-slug', brandId)`,
  первый свободный кандидат `slugifyName(name)`, `-2…-30`, мимо резерва. Лок - в «Lock order» (создание филиала не
  берёт других).
- `PATCH bookingSlug`: регэксп `bookingPageSlug`, 48, резерв (`LOCATION_BOOKING_SLUG_RESERVED`), занят
  (`LOCATION_BOOKING_SLUG_TAKEN` по `meta.target`). Поле в аудите (`ru.json` «Адрес для записи»).
- Ответы: `bookingSlug`, `latitude`, `longitude` (number), `coordinatesPending` = есть адрес и `geocodedQuery` не равен
  текущему запросу.
- **Геокодер:** `clients/yandex-geocoder.client.ts` (`HttpService`, таймаут 3 с), `services/location-geocoding.service.ts`,
  подписчик `subscribers/location-geocode.subscriber.ts` (`LocationCreated`, `LocationUpdated`):
  1. прочитать адрес; запрос `«{страна}, {город}, {адрес}»`; совпал с `geocodedQuery` - выход;
  2. адреса нет - координаты и `geocodedQuery` в `null` (CAS ниже), выход;
  3. нет ключа - один лог `geocoder disabled`, выход;
  4. HTTP вне транзакции;
  5. `updateMany where { id, city, addressLine }` → координаты (`null`, если не найдено) и `geocodedQuery`;
     инвалидация `locationSettings`.
  Сеть, 5xx, 429 - исключение, повтор pg-boss с задержкой, потом dead-letter. 401/403 - лог, выход. Своё доменное
  событие не публикуется (системное поле).
- Бэкфилл `yarn locations:geocode` (`scripts/locations-geocode.ts`): активные филиалы с устаревшим `geocodedQuery`, по
  одному, пауза 200 мс, стоп на первом 429.
- Env `YANDEX_GEOCODER_API_KEY` - необязательный, в `.env.example`.
- `mapWidgetUrl` удаляется: DTO, декоратор, `location.fields.ts`, `LOCATION_SETTINGS_SELECT`, `ru.json`, specs.

### 3.1 Лицензия карт

Бесплатный тариф Яндекс Карт (JS API и HTTP Геокодер) запрещает платные сервисы и хранение результатов дольше 30
дней. Кабинет платный, поэтому до продакшена нужен коммерческий ключ. Код от тарифа не зависит: ключи в env, без
ключа нет координат и карты, список филиалов работает. Если коммерческий договор не разрешит хранение, добавляется
`geocodedAt` и пересчёт по сроку тем же подписчиком и скриптом. Решение по тарифу - за владельцем продукта.

## 4. Ошибки и тексты

`ErrorCode`: `BOOKING_CHANNEL_LOCATIONS_INVALID`, `BOOKING_NETWORK_PAGE_EXISTS`, `LOCATION_BOOKING_SLUG_TAKEN`,
`LOCATION_BOOKING_SLUG_RESERVED`. `ru.json`: «Филиалы», «Адрес для записи»; удаление ключей `mapWidgetUrl`.

## 5. Тесты

Юнит (vitest):

- `rules/*` таблицами случаев: состав (дубли, чужой бренд, удалённый, минимум 2, владелец виджета), `nextAnchor`,
  лимиты, открытость по каждому факту, путь, цель события (вся таблица 2.7), `freeTitle`, `NONE`, транслит.
- Сервисы каналов: **каждая операция кабинета из филиала-участника, не якоря** (GET, PUT, PATCH status, DELETE,
  `slug-availability`, статистика); права по `activeOld ∪ new`; удалённый участник не блокирует права.
- `booking-page-links.service`: своя, только сетевая, обе, ни одной, участник без смен (путь есть).
- `public-channel-response.service`: корень сети, адрес открытого и закрытого участника, не участник - 404, `network`.
- Подписчики: `expectOrderIndependent` для состава; геокодер - адрес сменился во время запроса, стёрт, нет ключа, 429,
  403, повтор.
- Длина SMS с сетевым путём максимальной длины.
- Обновить `booking-channel-contract.spec.ts`, specs DTO, `location` specs.

e2e (локальная база): бэкфилл миграции на фикстуре («Филиал» ×2 + «Филиал 2», заглавная кириллица, пустое имя, резерв,
49+ символов); две параллельные транзакции создания сетевой страницы (одна 409); параллельные сохранения виджета;
запись гостя в участника с `bookingPageId`; `BRANCH_SELECT`; удаление и создание филиала с сетью; строка в
`test/lock-order.e2e-spec.ts`. Фикстуры филиалов - общая фабрика с уникальным `bookingSlug`.

## 6. Порядок работ

1. Транслит в `shared/i18n`, три миграции, схема, `prisma generate`, фабрика e2e.
2. `rules/*` со specs.
3. `LocationOpennessService` + пакетные методы каталога и сотрудников; публикация и запуск на нём.
4. Связка, запись каналов, права, лимиты, аудит, чтения кабинета, `GET /network`, статистика.
5. Публичные ответы, маршруты участника, атрибуция, события.
6. `BookingPageLinksService` и все потребители; sitemap; запуск.
7. `location`: `bookingSlug`, координаты, геокодер, бэкфилл; удаление `mapWidgetUrl`.
8. `ChannelMembershipSubscriber`, кэш-подписчик.
9. OpenAPI, `tsc`, юнит, e2e.

## 7. Решено в реализации

- **Модуль ссылок** `BookingPageLinksModule` отдельно (см. 2.8). Рассылки, уведомления лояльности и публичные
  сертификаты больше не импортируют `BookingChannelsModule`.
- **`freeTitle` не сделан:** в v2 нет передачи виджета другому филиалу, у правила нет вызова.
- **Запасной адрес филиала** - первые 41 символ основы + `-` + 6 символов (`md5(id)` в миграции, случайные hex в
  приложении): всегда не длиннее 48.
- **Общий помощник `isUniqueViolationOf`** (`shared/database/unique-violation.ts`) - по `meta.target`, ограничению
  драйвера и тексту; на него переведены и цены (`price-levels.service.ts`).
- **Подписчик состава** - одна транзакция на событие: `inbox.claim`, затем каналы по id под `withSubjectLock` и
  `FOR UPDATE`; лимиты не берёт (состав сети лимитов не меняет).
- **Событие не из филиалов канала** - `404` с кодом канала.
- **Запрос:** `scope` в `PUT` игнорируется; `locationIds` у страницы филиала - `400`; у сетевой обязателен;
  `MAX_CHANNEL_LOCATIONS = 500` - только граница размера запроса.
- **Виджет без связки** принимает адрес своего филиала в маршруте участника.
- **Аудит:** «Филиалы» - синтетическое поле снимка из названий филиалов.
- **Публичный филиал:** `LocationPublicResponseDto` отдаёт `latitude`, `longitude` вместо `mapWidgetUrl`.
- **Геокодер «не найдено»:** координаты `null`, `geocodedQuery` записан - повторно не спрашиваем.
- **`byLocation`:** читаемый набор включает филиалы из строк статистики (записи удалённых из канала участников).
- **`countBookableServices` удалён:** запуску цифра не нужна, блокер берётся из `publishBlockers`.
- **Длина SMS** абонементов и бонусов считается по `SmsLengthContext.bookingPageLink` (реальная ссылка филиала, без
  страницы - образец короткой ссылки).
- **Сетевая страница бренда** (лимит, `GET /network`, подписчик создания) - страница `NETWORK` бренда, у которой
  есть активный участник: якорь может быть удалённым филиалом, который подписчик ещё не убрал.
- **Подписчик состава** берёт сначала лок субъекта филиала: создание и удаление одного филиала идут друг за другом.
- **Первый филиал нового бренда** получает адрес из названия (`LocationService.firstBookingSlug` в онбординге), а не
  случайный default колонки.
- **Виджет удалённого филиала** не теряет его строку связки: владелец остаётся в списке, виджет скрыт вместе с ним.
- **Тесты сервисов** с базой (участник, права, ссылки, публичный ответ, подписчик с `expectOrderIndependent`,
  конкуренция) - в `test/booking-network.e2e-spec.ts` на локальной базе, правила и контракты DTO - юнитами.
- **Без ключа геокодера** `coordinatesPending` всегда false: кабинет не ждёт точку, которую никто не ищет. Подписчик
  при этом ничего не пишет в лог на каждое событие.

## 8. Риски

- Тариф карт (3.1).
- Смена `bookingSlug` ломает выданные ссылки и QR филиала, как смена адреса страницы сейчас. Редиректы старых адресов
  - отдельной задачей для обоих видов адресов, если попросят.
- Проверка «есть смены» поменяется на этапе ресурсов (план 02): правило живёт в одном месте, `rules/location-open.ts`.
