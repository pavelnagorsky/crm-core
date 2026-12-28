# Сеть филиалов в каналах записи и своя кнопка: контракт API

План: `crm-frontend/docs/verticals-plan/04-set-filialov.md`, `05-svoya-knopka.md`. Техплан:
[booking-network-tech.md](./booking-network-tech.md). Версия 2 от 2026-12-15, после трёх независимых
архитектурных ревью.

## 1. Понятия

- **Страница филиала** (`scope = LOCATION`): одна на филиал, как сейчас.
- **Сетевая страница** (`scope = NETWORK`): одна на бренд, в ней 2+ филиала. Вид задаётся при создании и не
  меняется.
- **Якорь** сетевой страницы (`locationId`): технический филиал, на который пишутся события до выбора филиала. Всегда
  один из филиалов страницы; владелец салона его не видит. Убрали якорь из списка или удалили филиал - якорем
  становится первый филиал списка.
- **Виджет** всегда принадлежит своему филиалу (`locationId`, в форме «Филиал виджета», не снимается). Поле
  «Филиалы» добавляет к нему другие филиалы бренда. 2+ филиала - сетевой виджет. Лимита нет.
- **Участник** канала: активный филиал из списка. Его адрес `/b/{сеть}/{bookingSlug}` работает всегда, даже если
  запись в нём сейчас закрыта: форма показывает обычный экран закрытого филиала.
- **Открытый** участник: `bookingVisibility = PUBLIC`, есть услуги для записи и смены с сегодняшнего дня в его зоне.
  Только открытые показываются в списках выбора филиала.

## 2. Модель

```prisma
enum BookingPageScope { LOCATION NETWORK }
model BookingPage { scope BookingPageScope @default(LOCATION) }
model BookingPageLocation   { pageId   String; locationId String; sortOrder Int; @@id([pageId, locationId]) }
model BookingWidgetLocation { widgetId String; locationId String; sortOrder Int; @@id([widgetId, locationId]) }
model Location {
  bookingSlug   String   @db.VarChar(48)   // уникален в бренде
  latitude      Decimal? @db.Decimal(9, 6)
  longitude     Decimal? @db.Decimal(9, 6)
  geocodedQuery String?  @db.VarChar(400)
  // mapWidgetUrl удалён
}
model BookingPageStats   { branchSelects Int @default(0) }
model BookingWidgetStats { branchSelects Int @default(0) }
enum BookingWidgetTrigger { INLINE_BUTTON FLOATING_BUTTON NONE }
```

Строки связки есть у сетевой страницы (все филиалы, якорь входит) и у виджета с 2+ филиалами (владелец входит).

## 3. Кабинет

### 3.1 Ответ канала

`BookingPageResponseDto` и `BookingWidgetResponseDto` добавляют:

| Поле | Тип | Смысл |
| --- | --- | --- |
| `scope` | `LOCATION \| NETWORK` | только у страницы |
| `locations` | `{ id, name, bookingSlug, city, addressLine, pagePath }[]` | филиалы канала по порядку; у страницы филиала и виджета одного филиала - один элемент. `pagePath` - путь своей опубликованной страницы филиала или `null` |
| `stats.byLocation` | `{ locationId, bookings }[] \| null` | у сетевого канала: записи по филиалам, где у читателя `Read(BOOKING_CHANNEL)` |

Подписи филиалов отдаются и тем, кто не читает эти филиалы: это состав канала, а не данные филиала.
`stats.bookings` - по всем филиалам канала.

### 3.2 Страницы `/locations/{locationId}/booking-pages`

- `GET` - страница филиала и сетевая страница, где филиал участник.
- `GET /network` (объявлен до `/:pageId`) - сетевая страница бренда или `null`:
  `{ id, title, slug, status, locationCount, includesLocation }`. Кабинет не показывает [Создать], когда сеть уже есть.
- Методы по `{pageId}` находят страницу, если филиал из адреса - её филиал (якорь или участник). Все правила дальше
  берут якорь и участников страницы, а не филиал из адреса: адрес, публикация, статистика.
- `SaveBookingPageDto`: `scope` (только POST, по умолчанию `LOCATION`) и `locationIds` (только у `NETWORK`,
  обязательно, 2+, уникальные, активные, этого бренда). У `LOCATION` поле запрещено.
- Права на сетевую страницу: `Write(BOOKING_CHANNEL)` в каждом **активном** филиале старого и нового списка, иначе
  `403`. То же у PATCH status и DELETE.
- Публикация сетевой страницы: открыт хотя бы один участник. Страницы филиала - как сейчас.

Ошибки: `400 BOOKING_CHANNEL_LOCATIONS_INVALID`, `409 BOOKING_PAGE_ALREADY_EXISTS` (у филиала уже есть своя),
`409 BOOKING_NETWORK_PAGE_EXISTS` (у бренда уже есть сетевая).

### 3.3 Виджеты `/locations/{locationId}/booking-widgets`

- `GET` - виджеты филиала и сетевые виджеты, где он участник. Методы по `{widgetId}` - так же. Название уникально в
  филиале-владельце, публикация проверяет владельца.
- `SaveBookingWidgetDto.locationIds?: string[]`: владелец обязателен, остальные - активные филиалы бренда. Без поля
  список не меняется (POST - только владелец).
- Права - как у сетевой страницы.
- `trigger: NONE` - только с `placement` `DIALOG` или `SIDEBAR`; с `INLINE` вид становится `INLINE_BUTTON`.
- Проверка установки - существующая `initializationHistory` (`url`, `createdAt` последней загрузки). Новых полей нет.

### 3.4 Филиал

- Ответы филиала (`/locations/{id}`, `/brands/{id}/locations`): `bookingSlug`, `latitude`, `longitude`,
  `coordinatesPending: boolean` (адрес сменился, координаты ещё считаются). `mapWidgetUrl` удалён.
- `PATCH /locations/{id}`: `bookingSlug?` - латиница, цифры, дефис, до 48. Занят в бренде -
  `409 LOCATION_BOOKING_SLUG_TAKEN`; зарезервирован (`opengraph-image`, `twitter-image`, `icon`, `apple-icon`,
  `sitemap`, `manifest`, `my`) - `400 LOCATION_BOOKING_SLUG_RESERVED`. Старые ссылки на филиал после смены ведут на новый
  адрес (4.6).
- Новый филиал бренда с сетевой страницей сам добавляется в её конец. Удалённый филиал уходит из всех каналов;
  восстановление его не возвращает.

### 3.5 «Запуск салона»

`bookingPage`: опубликованная своя страница, иначе опубликованная сетевая, где филиал участник, иначе черновик своей.
Новые поля `bookingPage.scope` и `bookingPage.path` (`slug` или `slug/bookingSlug`).

## 4. Публичная сторона

### 4.1 Филиал канала `PublicChannelLocationDto`

```json
{ "id": "…", "bookingSlug": "nemiga", "name": "Немига", "city": "Минск", "addressLine": "ул. Немига, 5",
  "phone": "+375291204410", "latitude": 53.9, "longitude": 27.55, "pagePath": "lokon-nemiga" }
```

`pagePath` - своя опубликованная страница филиала или `null`. Ссылка на филиал ведёт на неё, иначе на
`/b/{сеть}/{bookingSlug}`; на неё же canonical адреса филиала.

### 4.2 Страница

- `GET /public/booking-pages/{slug}`:
  - `scope`;
  - `locations: PublicChannelLocationDto[] | null` - у сетевой: открытые участники по порядку;
  - `network: { slug, locations } | null` - у страницы филиала: опубликованная сетевая страница бренда, где он
    участник;
  - у сетевой страницы `setup: null`, `reviews: null`; `location` - якорь (название бренда, логотип, телефон для
    экрана «запись недоступна»).
- `GET /public/booking-pages/{slug}/locations/{bookingSlug}`: тот же ответ, `location/setup/reviews` - этого
  участника, `locations` - как у корня. `404 BOOKING_PAGE_NOT_FOUND`, если страница не сетевая или филиал не участник.

Фронт по `locations` у сетевой: 2+ - шаг «Филиал»; 1 - сразу этот филиал; 0 - «Онлайн-запись временно недоступна»
с телефоном якоря.

### 4.3 Виджет

- `GET /public/booking-widgets/{widgetId}`: `locations` (как у страницы), `setup` и `reviews` - владельца, как сейчас.
- `GET /public/booking-widgets/{widgetId}/locations/{bookingSlug}`: ответ с данными участника. Виджет с явным
  (`location=`, `#klendo-<филиал>`) или запомненным филиалом грузит сразу этот адрес, на `404` - корень. Каждая
  загрузка пишет одну строку истории установок.

### 4.4 Запись, события, sitemap

- `POST /public/locations/{locationId}/bookings` с `bookingPageId`/`bookingWidgetId`: канал опубликован и
  `locationId` - его участник (у канала одного филиала - сам филиал). Закрытость записи проверяет запись, как сейчас.
- `POST /public/booking-{pages,widgets}/{id}/events`: `locationId?: uuid` - филиал, где гость сейчас (участник; у
  канала одного филиала можно слать свой). Новое событие `BRANCH_SELECT` (обязателен `locationId`).
- Воронка каждого филиала начинается с открытия его формы, поэтому:
  - `VIEW`, `FORM_OPEN` корня сетевого канала (без `locationId`) идут только в итог канала (`stats.views`,
    `stats.formOpens`), в почасовую статистику источников филиалов не пишутся;
  - `BRANCH_SELECT` считается в итоге канала как выбор филиала и пишется в статистику источников выбранного филиала как
    его просмотр (`views`): гость открыл форму этого филиала;
  - `VIEW` адреса филиала и все события после выбора идут на `locationId`.
  Отдельного шага воронки нет: у каждого филиала «Открыли → услуга → время → запись» считаются по одним и тем же гостям.
- `stats` сетевого канала: `views` (открыли корень или адрес филиала), `formOpens`, `branchSelects`, `bookings`,
  `byLocation`.
- `GET /public/booking-pages` (sitemap): `{ slug, locationSlug, updatedAt }`; адреса участников сетевых страниц без
  своей опубликованной страницы, `updatedAt` - позднее из страницы и филиала.

### 4.5 Пути вместо слагов

Путь - строка без `/b/`: `lokon` или `lokon-set/nemiga`. У филиала со своей опубликованной страницей - она, иначе
адрес в сетевой странице.

- `PublicCertificateLocationDto.bookingPageSlug` → `bookingPagePath`.
- Экран записи гостя `bookingPageSlug` («Записаться снова») → `bookingPagePath`: запись через сетевую страницу ведёт
  на адрес филиала записи.
- `MailingLinkTarget.slug` → `path` (ответ `GET /public/mailing-links/{code}`: `MailingLinkDto.path`).
- «Запуск салона» `SetupBookingPageDto`: новые `scope` и `path` (путь ссылки филиала).
- Проверка длины SMS `SmsLengthContextDto`: новое поле `bookingPageLink` - ссылка на запись филиала реальной длины
  (`klendo.by/b/lokon` или `klendo.by/b/lokon-set/nemiga`; без страницы - образец короткой ссылки). Им считается
  `{link}` текстов абонементов и бонусов вместо `link`.

### 4.6 Старые адреса

Смена адреса страницы (`BookingPage.slug`) или адреса филиала (`Location.bookingSlug`) не ломает старые ссылки и
QR-коды: старый адрес ведёт на текущий.

- Модель: `BookingPageSlugRedirect { oldSlug @id, bookingPageId }` и
  `LocationBookingSlugRedirect { brandId, oldSlug, locationId; @@id([brandId, oldSlug]) }`. Строка указывает на
  страницу или филиал, а не на новый слаг: после A → B → C адреса A и B ведут на C без цепочек.
- Строка пишется в той же транзакции, где меняется адрес. Вернули прежний адрес - его строка удаляется, адрес снова
  живой.
- Старые адреса не занимают слаг: проверка доступности их не видит. Другая страница (другой филиал бренда) берёт
  такой адрес - строка удаляется в той же транзакции, новый владелец побеждает.
- Удаление страницы или филиала удаляет его строки (каскад). Мягкое удаление филиала строки не трогает: филиал
  уходит из каналов, и его старые адреса никуда не ведут.
- Текущий адрес всегда важнее старого. Старые адреса не попадают в sitemap (`GET /public/booking-pages`).

Публичные ответы:

- `GET /public/booking-pages/{slug}` по старому адресу опубликованной страницы:
  `404 BOOKING_PAGE_MOVED`, `responseValue: { path }` - текущий путь без `/b/` (`lokon`). Неопубликованная страница -
  обычный `404 BOOKING_PAGE_NOT_FOUND`. Клиент, который не знает о переездах, видит просто `404`.
- `GET /public/booking-pages/{slug}/locations/{bookingSlug}`: старый адрес страницы, филиала или оба сразу -
  `404 BOOKING_PAGE_MOVED` с текущей парой (`lokon-set/nemiga`) за один ответ. Старый адрес филиала ищется в бренде
  страницы и только среди её участников.
- Сайт отвечает на `BOOKING_PAGE_MOVED` постоянным редиректом `308` на `/b/{path}`, query (utm-метки) сохраняется.
- `GET /public/booking-widgets/{widgetId}/locations/{bookingSlug}`: старый адрес участника отвечает как текущий,
  без переезда. Атрибут `location` и ссылки `#klendo-<филиал>` на сайте салона работают без правок.

## 5. Коды ошибок

| Код | HTTP |
| --- | --- |
| `BOOKING_CHANNEL_LOCATIONS_INVALID` | 400 |
| `BOOKING_PAGE_MOVED` | 404, `responseValue: { path }` |
| `BOOKING_NETWORK_PAGE_EXISTS` | 409 |
| `LOCATION_BOOKING_SLUG_TAKEN` | 409 |
| `LOCATION_BOOKING_SLUG_RESERVED` | 400 |

## 6. Решено в реализации

- Событие с `locationId` не из филиалов канала - `404` с кодом канала (`BOOKING_PAGE_NOT_FOUND`,
  `BOOKING_WIDGET_NOT_FOUND`).
- `scope` в `PUT` игнорируется; `locationIds` у страницы филиала - `400 BOOKING_CHANNEL_LOCATIONS_INVALID`; у сетевой
  обязателен в `POST` и `PUT`. Не больше 500 филиалов в запросе.
- Адрес филиала виджета без связки (`/public/booking-widgets/{id}/locations/{bookingSlug}`) принимает `bookingSlug`
  его собственного филиала.
- `byLocation` статистики показывает филиалы, которые читатель может читать, включая удалённых из канала участников с
  записями.
- В журнале аудита «Филиалы» - названия филиалов канала.

## 7. Выкладка

Бэкенд, фронт и виджет выкладываются одним релизом в этом порядке. Продакшена нет, совместимость со старыми
полями не держим. Бандл виджета раздаём мы, старых копий на сайтах нет.
