# Лояльность, этап 3: абонементы - контракт

Источник правды для бэкенда (crm-core) и кабинета (crm-frontend) на время этапа 3. Решения: [план](./loyalty-plan.md),
раздел 6.3 (решения 2026-12-04 обязательны, здесь не пересматриваются). Этап 1 - [контракт
сертификатов](./loyalty-stage1-api.md): счёт, журнал, блокировки, продажа строкой заказа, аннулирование с возвратом,
токен номера. Макеты: Figma `MkKdfodEyjoE1UryUQ6PbC`, страница CRM, секция «Лояльность» (node `1500:713`), подсекции
00 (вкладка «Абонементы» `1502:1828`), 02 (шаблон `1502:5200` и `1564:860`, карточка `1502:5367`, заморозка, передача,
возврат `1502:5473`, «Списать визит», меню действий, настройки, уведомления, процент продавцу), 04 (продажа, поповер),
05 (окно записи, `1564:1115` и `1564:1204`), 06 (карточка клиента), 07 (онлайн-запись), 08 (отчёт). Форматы - как в
этапе 1: деньги в DTO - строки с двумя знаками, визиты - целые числа (`number`), моменты - ISO UTC, даты -
`YYYY-MM-DD`, местное время в запросах - без смещения. Имена полей - договорённость; если существующий DTO уже называет
то же самое иначе, остаётся существующее имя, а этот файл правится.

Правило проекта: прода нет, совместимость не нужна. Изменения делаются целиком, без старых полей и флагов.

Главный принцип ([учёт оплат](./payment-tracking-plan.md), раздел 0): отметка наличных и карты нужна только для сверки
с кассой. Списание визита, срок, заморозка, возврат и отчёты не зависят от неё и одинаково работают при
`paymentTrackingMode` `MANUAL` и `DISABLED`.

События домена: абонемент узнаёт о визитах по их событиям (раздел 6) и публикует свои факты через
`DomainEventPublisher.publish(tx, ...)` в транзакции изменения, аудит - часть `audit` публикации (раздел 12).

**Порядок этапов.** Этап 3 делается раньше этапа 2 (решение 2026-12-04). Абонемент - не способ оплаты: он меняет цену
позиции в ядре цен (раздел 5), а визит списывается при завершении. Поэтому `PaymentMethod` не меняется, а обобщение
«оплаты со счёта» остаётся в этапе 2 для бонусов. Этап 3 обобщает операции счёта: продление, передачу клиенту,
аннулирование с возвратом, сгорание, список «истекает» и процент продавцу работают для `CERTIFICATE` и `ABONEMENT`
одним кодом в `LoyaltyLedgerFacade`. В плане раздел 6.7 («`PaymentMethod` += `ABONEMENT`») заменяется этим абзацем.
Контракт этапа 2 при старте его работ правится под данные этого этапа (перечисления, `LoyaltyEntry.value`).

В этапе 3 нет: онлайн-продажи абонемента, оплаты абонемента сертификатом или бонусами, групповых занятий, «остался 1
визит» (это сценарий модуля «Рассылки и удержание»), уведомлений сотрудникам кроме сводки «истекают».

## 1. Данные (миграция `<дата>_loyalty_abonements`)

```prisma
enum LoyaltyAccountType { CERTIFICATE ABONEMENT }             // этап 2 добавит BONUS
enum LoyaltyEntryKind {
  ISSUE REDEEM REDEEM_REVERSAL REFUND CLIENT_LINKED EXTEND EXPIRE VOID   // этап 1
  START             // абонемент: пошёл срок (первый визит или конец «начать в течение»), amount 0
  VISIT             // абонемент: -1 визит при завершении (или неявке с настройкой)
  VISIT_REVERSAL    // абонемент: +1, визит вернули из «Завершён» или сняли с абонемента после списания
  WRITE_OFF         // абонемент: -N визитов вручную, с причиной
  FREEZE            // абонемент: заморозка, amount 0, срок сдвигается (validUntilFrom/To)
}
enum ValidityUnit { DAY MONTH }                                // было CertificateValidityUnit, переименовать
enum AbonementCounterMode { SHARED PER_SERVICE }
enum AbonementStartMode { ON_SALE ON_FIRST_VISIT }
enum AbonementChoiceMode { AUTO NONE ACCOUNT }

model AbonementTemplate {
  id                String               @id @default(uuid())
  brandId           String
  name              String               @db.VarChar(100)
  price             Decimal              @db.Decimal(10, 2)   // 1.00-100000.00
  counterMode       AbonementCounterMode
  visits            Int?                                       // SHARED: 1-200; PER_SERVICE: null (сумма строк)
  validityValue     Int                                        // DAY: 1-1095, MONTH: 1-36
  validityUnit      ValidityUnit
  startMode         AbonementStartMode
  startWithinDays   Int?                                       // ON_FIRST_VISIT: 1-365 (в форме 30), иначе null
  freezeMaxTimes    Int                  @default(0)           // 0 - заморозки нет; 1-12
  freezeMaxDays     Int                  @default(0)           // всего дней за срок; 1-365 при freezeMaxTimes > 0
  onSale            Boolean              @default(true)
  createdAt         DateTime             @default(now())
  updatedAt         DateTime             @updatedAt

  lines  AbonementTemplateLine[]
  levels AbonementTemplateLevel[]
  @@index([brandId])
}

/// Строка состава. SHARED - ровно одна строка без числа визитов. PER_SERVICE - строка на услугу («LPG-массаж» в
/// любых филиалах), у каждой своё число визитов.
model AbonementTemplateLine {
  id          String    @id @default(uuid())
  templateId  String                                 // Cascade
  title       String    @db.VarChar(100)             // PER_SERVICE: название услуги; SHARED: название шаблона
  visits      Int?                                   // PER_SERVICE: 1-200
  sortOrder   Int
  removedAt   DateTime?                              // убрана из шаблона: новым не продаётся, проданным остаётся
  services    AbonementTemplateLineService[]
}

model AbonementTemplateLineService {
  lineId     String                                  // Cascade
  serviceId  String                                  // Cascade при удалении услуги из каталога
  locationId String                                  // филиал услуги, для группировки и выборок
  removedAt  DateTime?                               // как у строки
  @@id([lineId, serviceId])
  @@index([serviceId])
}

/// Уровни мастеров, у которых действует абонемент. Филиал уровня = филиал услуг состава.
model AbonementTemplateLevel {
  templateId    String                               // Cascade
  priceLevelId  String                               // Cascade при удалении уровня из филиала
  removedAt     DateTime?                            // как у строки
  @@id([templateId, priceLevelId])
}

/// Данные проданного абонемента, 1:1 к LoyaltyAccount типа ABONEMENT. Общая таблица счетов не получает полей одного типа.
model AbonementDetails {
  accountId       String              @id            // Cascade
  templateId      String                             // Restrict: шаблон с продажами не удаляется; состав - по правилу «Состав»
  counterMode     AbonementCounterMode
  price           Decimal             @db.Decimal(10, 2)
  startMode       AbonementStartMode
  startDeadline   DateTime?           @db.Date       // ON_FIRST_VISIT: последний день, когда срок начнётся сам
  validFrom       DateTime?           @db.Date       // null - срок не начался
  validityValue   Int                                // снимок срока: у ON_FIRST_VISIT срок считается позже
  validityUnit    ValidityUnit
  freezeMaxTimes  Int                                // снимки шаблона
  freezeMaxDays   Int
  @@index([templateId])
}

/// Решение по неявке: принимается один раз, по настройке бренда на момент первой обработки неявки.
model AbonementNoShow {
  bookingItemId String   @id                         // Cascade
  writesOff     Boolean
  decidedAt     DateTime @default(now())
}

/// Счётчик проданного абонемента. SHARED - один, PER_SERVICE - по строке шаблона.
model AbonementCounter {
  id              String   @id @default(uuid())
  accountId       String                             // Cascade
  templateLineId  String?                            // Restrict: строка с проданными счётчиками только помечается removedAt
  title           String   @db.VarChar(100)          // снимок
  initialVisits   Int
  balance         Int                                // CHECK (balance >= 0)
  visitPrice      Decimal  @db.Decimal(10, 2)        // снимок, см. «Цена визита»
  sortOrder       Int
  @@index([accountId])
  @@index([templateLineId])
}

model AbonementFreeze {
  id          String    @id @default(uuid())
  accountId   String
  startDate   DateTime  @db.Date
  endDate     DateTime  @db.Date                     // включительно
  days        Int                                    // endDate - startDate + 1, после досрочного конца - фактические
  reason      String?   @db.VarChar(500)
  endedEarlyAt DateTime?
  createdById String?
  createdByName String  @db.VarChar(300)
  createdAt   DateTime  @default(now())
  @@index([accountId, startDate])
}
```

Изменения существующих таблиц:

- `LoyaltyAccount`:
  - `templateId` остаётся ссылкой на шаблон сертификата; шаблон абонемента - в `AbonementDetails`.
  - Единицы остатка по типу: у сертификата `initialAmount`/`balance` - деньги, у абонемента - визиты (целые, сумма
    счётчиков). Деньги абонемента - `AbonementDetails.price` и `LoyaltyEntry.value`.
  - `validUntil` становится `Date?`: null только у абонемента, срок которого не начался (CHECK по типу).
  - У абонемента `code`, `publicToken`, `terms`, `forServices`, `forProducts`, `allLocations` - null, `clientId`
    обязателен (CHECK по типу). `serialNumber` - своя нумерация абонементов бренда: строка
    `BrandCounter(brandId, kind = ABONEMENT, value)` (с 2026-12-06, раньше `Brand.lastAbonementNumber`), уникальность `@@unique([brandId, type, serialNumber])` вместо `[brandId, serialNumber]`. Показывается
    `Абонемент № 000031`.
- `LoyaltyEntry` += `counterId String?` (абонемент: какой счётчик), `bookingItemId String?` (VISIT, VISIT_REVERSAL;
  `@@index([bookingItemId])`), `value Decimal(12,2)?` (абонемент: деньги строки, со знаком; у ISSUE - `price`),
  `freezeId String?` (FREEZE). `amount` у абонемента - визиты.
- `BookingItem` += `abonementChoice AbonementChoiceMode?` (null = AUTO), `abonementAccountId String?`,
  `abonementCounterId String?` (`@@index`), `abonementVisitPrice Decimal(10,2)?` - последние три заполнены вместе
  (CHECK).
- `PriceAdjustmentKind` += `ABONEMENT`.
- `OrderItemType` += `ABONEMENT`: `catalogItemId` = id шаблона, `quantity` = 1, все цены = `price` шаблона.
- `StaffCompensationPlan` += `loyaltySaleCommissionPercent Decimal(5,2)?` («% с сертификатов и абонементов»).
  `StaffEarning` тип += `LOYALTY_SALE_COMMISSION`, источник += `LOYALTY_SALE`.
- `Brand` += `abonementNoShowWritesOff Boolean @default(false)`. Счётчик номеров - в `BrandCounter` (см. выше).
- `SmsMessageKind` += `ABONEMENT_EXPIRING`. Письмо `abonement-expiring`. `LocationClientNotifications` +=
  `smsAbonementExpiring` (false), `emailAbonementExpiring` (true), `textAbonementExpiring String? @db.VarChar(300)`.
- `StaffNotificationKind` += `ABONEMENTS_EXPIRING` (тема `CERTIFICATES`, подпись темы - «Сертификаты и абонементы»).
- `AuditEntity` += `ABONEMENT_TEMPLATE`.

Инварианты:

- Счётчик: `balance` = `initialVisits` + сумма `amount` строк журнала с этим `counterId`. Счёт: `balance` = сумма
  `balance` счётчиков. Пишется в одной транзакции под `SELECT ... FOR UPDATE` счёта, как в этапе 1.
- Статус абонемента: `ACTIVE` - есть визиты и срок не истёк (в том числе не начался); `USED` - визитов 0; `EXPIRED` -
  срок истёк, остаток списан `EXPIRE`; `VOIDED` - возвращён или аннулирован. Отдельных статусов «не начат» и
  «заморожен» нет: это производные `notStarted` (`validFrom = null`) и `frozenUntil` (заморозка покрывает сегодня).
- Цена, число визитов, цена визита, срок и лимиты заморозки копируются при продаже.

### Состав проданного абонемента (решение 2026-12-04)

Из абонемента ничего не исключается правкой шаблона: убранное из шаблона перестаёт продаваться новым, у проданных
остаётся. Добавленное в шаблон (филиал, услуга, уровень) сразу работает и у проданных.

- Убрать строку, услугу или уровень из шаблона - поставить `removedAt` (не удалять). Строку без единого проданного
  счётчика, услугу и уровень, которых не было ни в одной продаже до правки, кабинет удаляет сразу - тем же PUT, бэкенд
  решает сам.
- Абонемент покрывает строку, услугу и уровень шаблона, если `removedAt IS NULL OR removedAt > issuedAt` счёта. Одно
  условие в запросе подбора, копий состава по счетам нет.
- Вернуть убранное в шаблон - снять `removedAt`: это добавление, оно работает у всех проданных.
- Проданные теряют услугу только вместе с каталогом: услуга удалена (Cascade) или `INACTIVE` (её нельзя записать).
  Уровень удалён из филиала - его мастера переходят на основной уровень по правилам модуля цен; шаблон, где был этот
  уровень, получает основной уровень филиала (добавление), чтобы проданные не потеряли этих мастеров.
- Счётчик PER_SERVICE ссылается на строку и после её `removedAt`: проданные продолжают тратить эти визиты.

### Цена визита

- SHARED: `visitPrice` = `price / visits`, округление вниз до копейки. Остаток копеек снимает последняя строка (ниже).
- PER_SERVICE: `price` раскладывается пропорционально `visits × обычная цена` строк. Обычная цена строки - базовая цена
  (`Service.price`, основной уровень) первой услуги строки в филиале продажи, иначе первой по `sortOrder`. Пример:
  450 BYN, 10 LPG по 40 и 5 обёртываний по 50: база 650, LPG 27,69, обёртывание 34,61 (обе цены округляются вниз до копейки, остаток снимает последняя строка).
- `value` строки ISSUE = `price`, у остальных строк - визиты × `visitPrice` счётчика. Строка, после которой визитов на
  счёте 0 (`VISIT`, `WRITE_OFF`, `EXPIRE`, `VOID`), берёт весь оставшийся `value` счёта. Так обязательство сходится до
  копейки: 100 BYN на 3 визита - 33,33, 33,33, 33,34. Обратная строка (`VISIT_REVERSAL`) возвращает ровно тот `value`,
  который сняла отменённая строка.

## 2. Шаблоны абонементов

Контроллер `brands/:brandId/abonement-templates`.

| Метод | Путь | Тело / query | Ответ | Право |
|---|---|---|---|---|
| GET | `/` | `includeOffSale?` (по умолчанию `true`) | `AbonementTemplateDto[]` | `Read(LOYALTY)` |
| POST | `/` | `SaveAbonementTemplateDto` | `AbonementTemplateDto` | `Write(LOYALTY_SETTINGS)` |
| PUT | `/:templateId` | `SaveAbonementTemplateDto` | `AbonementTemplateDto` | `Write(LOYALTY_SETTINGS)` |
| DELETE | `/:templateId` | - | 204 | `Write(LOYALTY_SETTINGS)` |
| POST | `/:templateId/impact` | `SaveAbonementTemplateDto` | `{ keptByAccounts: number }` | `Write(LOYALTY_SETTINGS)` |
| GET | `/service-matches` | `serviceIds[]`, `locationId` | `{ serviceId, match: AbonementTemplateServiceDto \| null }[]` | `Write(LOYALTY_SETTINGS)` |

Для «Новой продажи»: `GET locations/:locationId/abonement-templates` - `onSale = true` с услугами хотя бы в одном
филиале бренда; право `Write(ORDER)`. Продать можно в любом филиале бренда, не только там, где абонемент действует.

```ts
SaveAbonementTemplateDto {
  name: string;                         // 1-100
  price: string;                        // 1.00-100000.00
  counterMode: AbonementCounterMode;    // после первой продажи не меняется (409 ABONEMENT_TEMPLATE_MODE_LOCKED)
  visits?: number | null;               // SHARED: 1-200; PER_SERVICE: игнорируется
  lines: {
    id?: string | null;                 // существующая строка: сохраняет связь проданных счётчиков
    title: string;                      // SHARED: игнорируется (= name)
    visits?: number | null;             // PER_SERVICE: 1-200
    serviceIds: string[];               // 1+ услуг бренда, ACTIVE; одна услуга - в одной строке шаблона
  }[];                                  // SHARED: ровно 1; PER_SERVICE: 1-20
  priceLevelIds: string[];              // уровни филиалов состава; у каждого филиала состава хотя бы один
  validityValue: number;
  validityUnit: ValidityUnit;
  startMode: AbonementStartMode;
  startWithinDays?: number | null;      // ON_FIRST_VISIT: 1-365
  freezeMaxTimes: number;               // 0-12
  freezeMaxDays: number;                // 0 при freezeMaxTimes = 0, иначе 1-365
  onSale: boolean;
}

AbonementTemplateDto {
  id: string; name: string; price: string; currency: string;
  counterMode: AbonementCounterMode; visits: number;        // PER_SERVICE: сумма строк
  lines: { id: string; title: string; visits: number | null; visitPrice: string;   // цена визита по филиалу продажи
           services: { id: string; title: string; locationId: string; status: ServiceStatus }[] }[];
  locations: { id: string; name: string;                    // где действует: филиалы услуг состава
               levels: { id: string; name: string; isDefault: boolean }[] }[];
  validityValue: number; validityUnit: ValidityUnit;
  startMode: AbonementStartMode; startWithinDays: number | null;
  freezeMaxTimes: number; freezeMaxDays: number;
  onSale: boolean;
  soldCount: number;                                        // без аннулированных продаж
  activeCount: number;
  createdAt: Date; updatedAt: Date;
}
```

- Филиалы, где действует абонемент, - филиалы услуг состава. Отдельного списка филиалов нет. Уровень не из филиала
  состава - 400 `ABONEMENT_LEVEL_OUTSIDE_COMPOSITION`; у филиала состава с уровнями не выбран ни один - 400
  `ABONEMENT_LEVEL_MISSING`. Филиал без уровней цен - абонемент действует у всех его мастеров (кабинет: «Мастера: все»).
  Форма кабинета подставляет основной уровень (`PriceLevel.isDefault`) при добавлении филиала.
- **Подбор по названию** (`service-matches`, макет «Добавить филиал», «Подберём ... по названию»): для каждой услуги -
  `ACTIVE` услуга филиала `locationId` с тем же названием (без регистра и пробелов по краям), иначе `null`. Только
  подсказка: сохраняются явные id, во время работы по названиям ничего не ищется.
- **Влияние правки** (`impact`): у скольких `ACTIVE` абонементов останется то, что правка убирает из шаблона
  (раздел 1, «Состав»). Кабинет показывает под убранным «Новым не продаётся. У 12 проданных останется». Сохранение не
  блокируется. Ответ `{ keptByAccounts: number }`.
- В ответе шаблона только действующие строки, услуги и уровни (`removedAt IS NULL`). Число визитов строки, цена и срок
  правятся свободно, проданные не меняются.
- DELETE шаблона с проданными абонементами - 409 `ABONEMENT_TEMPLATE_IN_USE`, кабинет предлагает выключить «Продаётся».
- Валюта - как у сертификатов (409 `LOYALTY_CURRENCY_MIXED`, было `CERTIFICATE_CURRENCY_MIXED`), проверяется при создании.
- Реализация (шаг 2):
  - Шаблоны, их контроллеры и `resolveAbonementTemplateForSale` живут в модуле `loyalty`, рядом с шаблонами
    сертификатов: продажа (`orders`) импортирует `loyalty`, а `loyalty-abonements` импортирует `orders`, иначе цикл.
  - Услуга, которой ещё не было в строке, должна быть `ACTIVE`. Уже входящая может быть `INACTIVE`, чтобы шаблон
    сохранялся после выключения услуги. Ответ показывает `status`.
  - «Были в продаже» для услуги и уровня: у шаблона есть хотя бы один проданный абонемент. Для строки: у неё есть
    счётчики. SHARED-строка без `id` сохраняет существующую строку.
  - `impact`: все `ACTIVE` абонементы шаблона, если правка помечает услугу или уровень; если помечаются только
    строки - `ACTIVE` абонементы со счётчиком этих строк; иначе 0.
  - Уровень, удалённый из филиала: `LoyaltyFacade.replaceDeletedAbonementLevel(tx, priceLevelId, defaultLevelId)`,
    вызывается модулем цен в транзакции удаления (подключается на шаге 4).
  - `ABONEMENT_LEVEL_MISSING` с `{ locationId }`, `ABONEMENT_LEVEL_OUTSIDE_COMPOSITION` с `{ priceLevelId }`.
  - Цена визита в `lines[].visitPrice`: для `locations/:locationId/abonement-templates` - по этому филиалу, в списке
    бренда - по первой услуге строки.
- Удаление услуги или уровня из каталога филиала - раздел 1, «Состав». Делается в той же транзакции, что удаление в
  модуле услуг и цен, через `LoyaltyFacade` (уровень) или каскад (услуга).

### Настройки абонементов

`GET/PUT brands/:brandId/abonement-settings` → `{ noShowWritesOff: boolean }`. GET - `Read(LOYALTY)`, PUT -
`Write(LOYALTY_SETTINGS)`. Аудит `ABONEMENT_SETTINGS_UPDATED`. Применяется к неявкам, отмеченным после сохранения.

## 3. Продажа

Абонемент продаётся в существующей продаже, как сертификат: `POST locations/:locationId/orders` и `POST orders/pricing`
получают массив `abonements` рядом с `items` и `certificates`.

```ts
OrderAbonementItemDto {
  templateId: string;
  sellerStaffId?: string | null;
}
```

- Абонемент именной: владелец - клиент продажи. Продажа с `abonements` без `clientId` - 400 `ABONEMENT_REQUIRES_CLIENT`.
- Правила этапа 1 для строки сертификата действуют и здесь: только `confirmImmediately: true` (400
  `ABONEMENT_SALE_REQUIRES_CONFIRM`), не в заказе визита и не в `PUT`/`POST items` (409 `ABONEMENT_NOT_IN_VISIT`), до 20
  строк, шаблон выключен - 409 `ABONEMENT_TEMPLATE_NOT_ON_SALE`. Цена строки = `price`, промокод, акции, скидка клиента
  и своя цена не действуют. `expectedTotal` и hash продажи включают абонементы.
- **Только деньгами.** Строки `ABONEMENT` не входят в допустимую базу сертификата (этап 1, «На что можно тратить»), как
  строки `CERTIFICATE`. Продажа только из абонемента и сертификат в оплате - 409 `CERTIFICATE_SCOPE_EXCEEDED`.
- Проведение в той же транзакции: строка `CONFIRMED`; счёт `ABONEMENT` `ACTIVE` с клиентом, номером, снимками и
  счётчиками; строка `ISSUE` (`amount` = визиты, `value` = `price`, `occurredAt` = `occurredAt` продажи), строка
  `CLIENT_LINKED`. Срок:
  - `ON_SALE`: `validFrom` = день продажи в поясе филиала продажи, `validUntil` = `validFrom` + срок - 1 день (правило
    `addMonths` этапа 1), строка `START` той же датой.
  - `ON_FIRST_VISIT`: `validFrom`/`validUntil` = null, `startDeadline` = день продажи + `startWithinDays` - 1. Пример:
    продали 1 марта, 30 дней - `startDeadline` 30 марта, 31 марта задача начинает срок (раздел 8).
- Выручка - филиалу продажи в день продажи (раздел 10). Создаётся и при неоплаченной продаже.
- Ответ продажи и `OrderItemResponseDto` строки `ABONEMENT` += `abonement: { id, serialNumber, name } | null`.
  `POST orders/pricing` += `abonements: { templateId, title, amount, sellerStaffId }[]`.
- Экран после продажи (макет 04): «Абонемент в карточке клиента», ссылка «Открыть», подсказка кассы «продажа
  абонемента N BYN (аванс)».

### Аннулирование продажи

`POST orders/:orderId/void` с абонементом: абонемент должен быть нетронут - нет строк кроме `ISSUE`, `CLIENT_LINKED`,
`START`, `EXTEND`, `FREEZE`; иначе 409 `ABONEMENT_ALREADY_USED` с `{ accountIds }`. Будущие записи по нему снимаются с
абонемента (раздел 5, «Снятие с абонемента»). Счёт `VOIDED` строкой `VOID` (`amount` = -визиты, `value` = -`price`);
в отчёте такая продажа не считается ни проданной, ни возвращённой. Возврат товара строку `ABONEMENT` не принимает (409
`ORDER_ITEM_NOT_RETURNABLE`): деньги за абонемент возвращает «Вернуть» (раздел 7). Кнопка «Вернуть» в возврате продажи
ведёт в тот же диалог. `OrderItemAbonementDto` (позиция продажи) += `status: LoyaltyAccountStatus`: у возвращённого
(`VOIDED`) кабинет пишет «Возвращён», прячет «Вернуть» и подсказку «Пробить на кассе».

### Продажа и аннулирование (шаг 3)

- Код: `OrderAbonementSaleService` (рядом с `OrderCertificateSaleService`), `OrderCreationService`, `OrderPricingPreviewService`. Суммы
  фиксированных строк (сертификаты и абонементы) идут в `expectedTotal` и `PRICE_CHANGED` вместе.
- Порядок проверок `POST locations/:locationId/orders`: `ABONEMENT_SALE_REQUIRES_CONFIRM`, затем `ABONEMENT_REQUIRES_CLIENT` (по
  `clientId` запроса, до транзакции), затем шаблоны и продавцы. `ABONEMENT_NOT_IN_VISIT` - только в `POST orders/pricing` с
  `orderId`/`bookingId`: создание и правка позиций принимают только товары (лишние поля отсекает валидация DTO), как у сертификатов.
- Продажа без товаров и сертификатов, только с абонементами, допустима (`allowEmptyItems`).
- Хэш запроса включает `abonements` (`templateId`, `sellerStaffId`, по возрастанию) только когда они есть: прежние хэши не меняются.
- `OrderItemResponseDto.abonement` читается `LoyaltyFacade.soldAbonements(orderItemIds)` (новый метод, по `orderItemId`),
  `OrderPaymentView.abonements`. `returnableAmount` строки `ABONEMENT` всегда 0.
- Аннулирование: занятый абонемент роняет `voidForSale` (409 `ABONEMENT_ALREADY_USED`). Будущие записи занятым абонемент не
  делают. Аннулированный абонемент публикует `loyalty.abonement-voided`; записи снимают будущие визиты в подписчике
  `BookingAbonementReleaseSubscriber` (причина `SALE_VOIDED`). Ответ аннулирования - заказ, как раньше.
- Оплата сертификатом: `ABONEMENT` не входит в `SERVICE_TYPES` базы сертификата (`certificateEligibleBase`), поэтому
  `CERTIFICATE_SCOPE_EXCEEDED` возникает без отдельной проверки. Возврат товара строки `ABONEMENT` отклоняет: 409 `ORDER_ITEM_NOT_RETURNABLE`.

## 4. Процент продавцу (касается и сертификатов)

- `StaffCompensationPlan.loyaltySaleCommissionPercent` - поле «% с сертификатов и абонементов» в схеме оплаты, 0-100,
  пусто - не начисляется. DTO схемы оплаты += `loyaltySaleCommissionPercent: string | null`.
- Начисление - при проведении строки `CERTIFICATE` или `ABONEMENT` с `sellerStaffId`: план продавца на дату продажи,
  база = цена строки (база `LIST`/`CHARGED` не важна, скидок у строки нет), `StaffEarning` `LOYALTY_SALE_COMMISSION`,
  ключ идемпотентности `orderItem`. Филиал - филиал продажи.
- Возврат денег при аннулировании сертификата или «Вернуть» абонемента: отрицательная строка
  `-commission × refundAmount / price` на дату возврата. Без возврата денег процент остаётся. Аннулирование продажи
  целиком сторнирует начисление, как у товаров.
- Код: отдельный путь `StaffEarningsService.recordForLoyaltySale` и `reverseForLoyaltyRefund`, вызываются из продажи и
  операций счёта в той же транзакции. Фильтр «только `PRODUCT`» товарного пути не меняется.

## 5. Запись по абонементу

### Подбор абонемента (ядро цен)

Загрузка одна на расчёт, не на позицию: `PricingContextService.facts` (один раз на сессию цен, `PricingSession`) одним запросом берёт абонементы клиента со
счётчиками, покрытыми услугами и уровнями (правило покрытия - в SQL), и резервом по счётчикам (`NOT EXISTS` по
`LoyaltyEntry.bookingItemId`). Ядро цен (`PriceBook`) получает готовый список и остаётся чистой функцией без доступа к
базе; блокировка и повторная проверка резерва - в транзакции создания записи.

`PricingContextService.facts` для клиента записи (по `clientId`, в онлайн-записи - только по токену номера, раздел 9)
загружает `ACTIVE` абонементы клиента через `LoyaltyFacade.abonementsFor(brandId, clientId)`. Для позиции услуги S
у мастера M в день D (в поясе филиала) абонемент подходит, если:

1. S есть в строке состава этого счётчика (у SHARED - единственный) по правилу покрытия (раздел 1, «Состав»).
2. Уровень M (`Staff.priceLevelId`, null - основной) входит в уровни шаблона для филиала S по тому же правилу.
3. D не позже последнего дня: `validUntil`, а у не начавшегося - `startDeadline` + срок - 1 день.
4. D не в заморозке (`AbonementFreeze`, с учётом досрочного конца).
5. У счётчика есть свободный визит: `balance - reserved > 0`.

**Резерв** считается по счёту бренда, во всех филиалах: позиции с этим `abonementCounterId` в записях, которые не
`CANCELLED`, не удалены и не `NO_SHOW` без списания, и по которым нет нетто-строки `VISIT` (то есть завершённая, но ещё
не списанная позиция тоже держит визит). Позиции самой правимой записи не считаются.

Выбор при `AUTO`: подходит несколько - тот, что раньше истекает (не начавшийся - по последнему дню), затем раньше
продан. Позиции одной записи резервируют визиты по очереди: при одном свободном визите на две позиции - только первая.

**Слой `ABONEMENT`.** Позиция по абонементу: базовая цена, цена мастера и `listPrice` считаются как обычно (для
отчётов и процента мастера «по прайсу»), наценки, акции, промокод и скидка клиента не применяются, слой `ABONEMENT`
снимает всю `listPrice`: `discountTotal = listPrice`, `chargedPrice = 0`. Заголовок слоя: кабинет «По абонементу
«Массаж спины ×10»», клиенту «По абонементу». В позиции сохраняются `abonementAccountId`, `abonementCounterId`,
`abonementVisitPrice`. Аналитика скидок слой `ABONEMENT` не считает скидкой.

Комплекс: по абонементу идёт только позиция из состава, остальные позиции комплекса - по своей цене. Комплекс с
фиксированной ценой (`BundlePricingMode.FIXED`) по абонементу не идёт: его цена не делится по позициям.

### Выбор в кабинете

`ManualBookingItemDto` (создание, правка, pricing) += `abonement?: { mode: AbonementChoiceMode; accountId?: string | null }`:

- нет поля - `AUTO` (при правке - прежний выбор позиции);
- `NONE` - «Без абонемента», позиция по обычной цене;
- `ACCOUNT` - этот абонемент; не подходит - 409 `ABONEMENT_NOT_APPLICABLE` с `{ accountId, reason }`.

`BookingPricingItemResponseDto` и позиция записи += 

```ts
abonement: { accountId: string; counterId: string; name: string; visitPrice: string;
             remaining: number; total: number; validUntil: string | null } | null;   // remaining - после этой записи
abonementOptions: { accountId: string; name: string; remaining: number; total: number;
                    validUntil: string | null; usable: boolean;
                    reason: 'NOT_CLIENT_SHARE' | 'NO_FREE_VISITS' | 'LEVEL' | 'FROZEN' | 'ENDS_BEFORE' | null;
                    levelNames: string[];            // LEVEL: «Абонемент у уровня «Мастер»»
                    frozenUntil: string | null }[];  // все абонементы клиента, где есть эта услуга
abonementChoice: AbonementChoiceMode;
```

Окно записи (макет 05): чип «По абонементу · осталось 3 из 10», меню выбора из `abonementOptions`, жёлтый чип с
причиной, если абонемент есть, но не подходит («Абонемент занят», «Абонемент у уровня «Мастер»», «Абонемент заморожен
до 12 дек»). Строка «По абонементу -45,00» в итогах - сумма слоёв `ABONEMENT`.

### Создание и правка

- Создание и правка записи с позицией по абонементу блокируют строки счетов абонементов (`FOR UPDATE`, по `id`) и
  проверяют резерв заново. Не хватило визита из-за гонки при `AUTO` - позиция идёт по обычной цене и сверка цены
  срабатывает как обычно (`PRICE_CHANGED`); при `ACCOUNT` - 409 `ABONEMENT_NOT_APPLICABLE` (`NO_FREE_VISITS`).
- Правка услуги, мастера или даты позиции пересчитывает выбор: `AUTO` подбирает заново, `ACCOUNT` проверяется.
  Перенос (этап 5 цен) - так же.
- `BOOKING_REPRICE_COMPLETED` действует: завершённую запись не пересчитывают.
- Календарь: `BookingListItem` += `hasAbonement: boolean` (значок на карточке). Поповер: «Оплачено абонементом · визит
  8 из 10» строит кабинет из позиции.

### Снятие с абонемента

Когда абонемент перестаёт покрывать будущую запись (заморозка на её день, передача другому клиенту, «Вернуть»,
аннулирование продажи), позиция снимается с абонемента: выбор `NONE`, цена пересчитывается текущими правилами как при
«Без абонемента», событие `booking.updated` с причиной. Правка шаблона записи не снимает: у проданных ничего не
убирается. Касается записей `PENDING` и `CONFIRMED` с датой с сегодняшнего дня. Ответы
операций возвращают `releasedBookings: { bookingId, startAt, serviceTitle }[]`. Диалоги показывают их заранее из
`GET .../release-preview` (раздел 7).

## 6. Списание визита

Подписчик `loyalty-abonements.events` (модуль `loyalty-abonements`) слушает `booking.completed`,
`booking.status-changed`, `booking.updated`, `booking.cancelled`, `booking.restored`, `booking.deleted` и для записи
вызывает `syncBookingVisits(bookingId)`: под блокировкой счетов приводит журнал к нужному состоянию.

- Нужно списать позицию, если у неё есть `abonementCounterId` и запись `COMPLETED`, или `NO_SHOW` с решением
  `AbonementNoShow.writesOff`. Решение пишется при первой обработке неявки по настройке бренда в этот момент, повтор и
  поздние события его не меняют; запись ушла из `NO_SHOW` - строка решения удаляется. Модуль записей о решении не знает.
- Нетто строк по позиции (`VISIT` -1, `VISIT_REVERSAL` +1) сравнивается с нужным: нужно и нет - `VISIT`; не нужно и есть
  - `VISIT_REVERSAL`. Повтор события ничего не пишет, порядок событий не важен.
- Строка `VISIT`: `amount` -1, `value` = -`abonementVisitPrice`, `counterId`, `bookingId`, `bookingItemId`,
  `locationId` позиции, `occurredAt` = начало визита. Две услуги из состава в одном визите - две строки.
- Первый `VISIT` абонемента `ON_FIRST_VISIT` без срока: в той же транзакции `START`, `validFrom` = день визита,
  `validUntil` = `validFrom` + срок - 1. Возврат этого визита срок не отменяет.
- Остаток стал 0 - `USED`; `VISIT_REVERSAL` на `USED` - снова `ACTIVE`. Визит вернулся на `EXPIRED` или `VOIDED` счёт -
  сразу `EXPIRE`/`VOID` на ту же единицу (как у сертификатов): клиенту не возвращается.
- Деньги не нужны: отметка оплаты ничего не решает. `chargedPrice` позиции 0, к оплате визита она не добавляет.

**Ручное списание** (макет «Списать визит»): `POST brands/:brandId/abonements/:id/write-off`
`{ counterId?: string | null; visits: number /* 1-50 */; reason: string /* 1-500 */; idempotencyKey: string }` →
`AbonementDto`. `counterId` обязателен у PER_SERVICE. Больше свободных визитов (`balance - reserved`) - 409
`ABONEMENT_NOT_ENOUGH_VISITS` с `{ free }`. Строка `WRITE_OFF`, право `Write(LOYALTY_MANAGE)`.

## 7. Абонементы: список, карточка, операции

Контроллер `brands/:brandId/abonements`.

| Метод | Путь | Тело / query | Ответ | Право |
|---|---|---|---|---|
| GET | `/` | `AbonementSearchDto` | `PaginationResponseDto` с `items: AbonementListItemDto[]` | `Read(LOYALTY)` |
| GET | `/export` | как список | xlsx | `Read(LOYALTY)` |
| GET | `/summary` | `DashboardRangeDto` без сравнения | `AbonementSummaryDto` | `Read(LOYALTY)` |
| GET | `/:id` | - | `AbonementDto` | `Read(LOYALTY)` |
| GET | `/:id/entries` | `page`, `pageSize` | `PaginationResponseDto` с `items: LoyaltyEntryDto[]` | `Read(LOYALTY)` |
| GET | `/:id/release-preview` | `operation`, `from?`, `to?` | `{ bookings: { bookingId, startAt, serviceTitle, staffName }[] }` | `Read(LOYALTY)` |
| POST | `/:id/freezes` | `FreezeAbonementDto` | `AbonementDto` | `Write(LOYALTY)` |
| POST | `/:id/freezes/:freezeId/end` | `{ endDate: string }` | `AbonementDto` | `Write(LOYALTY)` |
| PATCH | `/:id/client` | `{ clientId: string; reason?: string \| null }` | `AbonementDto` | `Write(LOYALTY)` |
| POST | `/:id/extend` | `ExtendCertificateDto` | `AbonementDto` | `Write(LOYALTY_MANAGE)` |
| POST | `/:id/write-off` | раздел 6 | `AbonementDto` | `Write(LOYALTY_MANAGE)` |
| GET | `/:id/refund-preview` | - | `AbonementRefundPreviewDto` | `Write(LOYALTY_MANAGE)` |
| POST | `/:id/refund` | `RefundAbonementDto` | `AbonementDto` | `Write(LOYALTY_MANAGE)` |

`operation` в `release-preview`: `FREEZE` (с `from`/`to`), `TRANSFER`, `REFUND`.

```ts
AbonementSearchDto extends PaginationRequestDto {
  search?: string;                                  // имя или телефон клиента, номер абонемента
  status?: LoyaltyAccountStatus | 'EXPIRING' | 'NOT_STARTED' | 'FROZEN';
  templateId?: string;
  locationId?: string;                              // филиал продажи
  clientId?: string;
  orderBy?: 'issuedAt' | 'validUntil' | 'balance';  // по умолчанию issuedAt desc
  orderDirection?: 'asc' | 'desc';
}

AbonementBriefDto {
  id: string; serialNumber: number; name: string; status: LoyaltyAccountStatus;
  initialVisits: number; balance: number; reserved: number;   // свободно = balance - reserved
  counters: { id: string; title: string; initialVisits: number; balance: number; reserved: number;
              visitPrice: string }[];
  price: string; currency: string;
  notStarted: boolean; startDeadline: string | null;
  validFrom: string | null; validUntil: string | null; expiringSoon: boolean;
  frozenUntil: string | null;
  client: { id: string; firstName: string; lastName: string; phone: string };
}

AbonementListItemDto extends AbonementBriefDto {
  issuedAt: Date; soldLocation: { id: string; name: string };
}

AbonementDto extends AbonementListItemDto {
  template: { id: string; name: string } | null;
  counterMode: AbonementCounterMode;
  locations: { id: string; name: string; levels: { id: string; name: string }[];
               services: { id: string; title: string; counterId: string }[] }[];   // живой состав
  freeze: { maxTimes: number; maxDays: number; usedTimes: number; usedDays: number;
            items: { id: string; startDate: string; endDate: string; days: number; reason: string | null }[] };
  order: { id: string; locationId: string; occurredAt: Date };
  seller: { staffId: string | null; name: string | null };
  paymentMethods: PaymentMethod[];
  upcoming: { bookingId: string; startAt: Date; serviceTitle: string; staffName: string; locationName: string }[];
  voidedAt: Date | null; voidReason: string | null; refundAmount: string | null;
}

AbonementSummaryDto {                       // вкладка «Абонементы», 4 карточки
  currency: string;
  outstanding: { visits: number; value: string };   // сейчас: ACTIVE, остаток визитов и его value
  active: { count: number; notStarted: number };
  frozen: { count: number };
  expiringThisMonth: { visits: number; clients: number };   // до конца месяца в поясе бренда, свободные визиты
}
```

`LoyaltyEntryDto` += `counter: { id, title } | null`, `visits: number | null` (у абонемента = `amount`), `value: string
| null`, `freeze: { startDate, endDate, days } | null`, `booking.staffName`, `booking.status: BookingStatus` (статус
записи сейчас: строка `VISIT` записи `NO_SHOW` - «Неявка 7 дек, 09:00»). Журнал (макет 02) показывает и будущие
записи («Записан на 28 ноя, 18:00 · 1 в резерве») - их кабинет берёт из `upcoming`, это не строки журнала.

**Заморозка.** `FreezeAbonementDto { startDate: string; endDate: string; reason?: string | null }`:

- `startDate` не раньше сегодня в поясе счёта, `endDate ≥ startDate`; не пересекается с другими заморозками (409
  `ABONEMENT_FREEZE_OVERLAP`). Срок начался; у не начавшегося - 409 `ABONEMENT_NOT_STARTED`.
- Лимиты снимка: заморозок не больше `freezeMaxTimes` (409 `ABONEMENT_FREEZE_LIMIT` с `{ usedTimes, maxTimes }`), дней
  не больше `freezeMaxDays` (409 `ABONEMENT_FREEZE_DAYS_LIMIT` с `{ usedDays, maxDays, left }`). 0 - заморозки нет (409
  `ABONEMENT_FREEZE_DISABLED`).
- Строка `FREEZE`: `validUntil` += дни, `validUntilFrom/To`. Записи на дни заморозки снимаются с абонемента (раздел 5).
- **Досрочный конец** (`end`): `endDate` не раньше `startDate - 1` и не позже прежнего конца; заморозка, которая не
  началась, при `endDate = startDate - 1` отменяется (дни 0, не считается в лимите). `validUntil` уменьшается на
  неиспользованные дни, строка `FREEZE` с отрицательным сдвигом. Снятые записи обратно не возвращаются.

**Передача** (`PATCH client`): только другому клиенту бренда, у `VOIDED`/`EXPIRED`/`USED` - 409 `ABONEMENT_CLOSED`.
Остаток, срок, цена визита и заморозки переходят. Будущие записи по абонементу остаются у прежнего клиента и
снимаются с абонемента. Строка `CLIENT_LINKED` с причиной, аудит.

**Продление** - как у сертификата (этап 1): `validUntil` позже текущего, не дальше 3 лет; у истёкшего возвращает
сгоревшие визиты строкой `EXTEND` (`amount` = визиты, `value` по сгоревшим строкам). У не начавшегося - 409
`ABONEMENT_NOT_STARTED`.

**Вернуть** (макет «Вернуть абонемент»):

```ts
AbonementRefundPreviewDto {
  price: string;                       // заплатили
  usedVisits: number;                  // VISIT + WRITE_OFF нетто
  byAbonementPrice: string;            // price - Σ value использованных; не меньше 0
  byRegularPrice: string;              // price - Σ listPrice позиций списанных визитов (ручные списания - по цене визита); не меньше 0
  regularVisitPrice: string | null;    // средняя listPrice списанных визитов, для подписи «по 50,00»
  maxAmount: string;                   // price
  trackingEnabled: boolean;            // учёт оплат филиала продажи: нужен ли способ
  releasedBookings: { bookingId: string; startAt: Date; serviceTitle: string }[];
}

RefundAbonementDto {
  reason: string;                      // 1-500
  amount: string;                      // 0.00 - без возврата; не больше price (409 ABONEMENT_REFUND_EXCEEDS_PRICE)
  method?: 'CASH' | 'CARD' | null;     // только при учёте оплат филиала продажи и amount > 0, тогда обязателен
  occurredAt?: string | null;
  idempotencyKey: string;
}
```

- Пример: 450 BYN, 10 визитов по 45, использовано 7, обычная цена 50: «по цене абонемента» 135,00, «по обычной цене
  визитов» 100,00. Управляющий выбирает вариант, «Без возврата» или вводит свою сумму. Klendo ничего не обещает клиенту
  (план, 4.2): это решение салона.
- Строка `VOID` на остаток (`amount` = -визиты, `value` = -остаток value), `refundAmount` = сумма (если > 0), статус
  `VOIDED`, будущие записи снимаются. Возврат денег - правило этапа 1 «Доработка 2026-12-04»: сумма пишется всегда,
  при учёте оплат - ещё `REFUND` в заказ продажи с тем же лимитом журнала оплат. Отменить нельзя; уже `VOIDED` - 200.
- Работает и у `USED`/`EXPIRED` абонемента (вернуть часть денег за неиспользованное после срока): строка `VOID` с
  `amount` 0 и `refundAmount`.
- Процент продавцу снимается пропорционально (раздел 4).

## 8. Задачи

Каждый час (`LoyaltyExpiryJob` с обработчиком абонементов `AbonementExpiryHandler`, как у сертификатов, пакеты по 100, каждый счёт под блокировкой):

- **Начало срока.** `ACTIVE`, `validFrom = null`, `startDeadline` < сегодня в поясе счёта: `validFrom` = `startDeadline`
  + 1 день, `validUntil` от него, строка `START` (`occurredAt` - начало этого дня).
- **Сгорание.** `ACTIVE`, `validUntil` < сегодня: по каждому счётчику `EXPIRE` на `balance - reserved` (записи в срок,
  ещё не завершённые, держат визит и спишутся позже; отменят - визит сгорит сразу, раздел 6), `value` - весь остаток
  value, если резерва нет. Статус `EXPIRED`, если резерва нет; иначе счёт остаётся `ACTIVE` до последнего списания или
  возврата резерва. `occurredAt` - как у сертификатов.
- **Напоминание клиенту.** В 12:00 по поясу счёта, `validUntil` через 14 дней, свободных визитов > 0: событие
  `loyalty.abonement-expiring` (одно на последний день, отметка - `LoyaltyAccount.expiringNoticeFor`, как у сертификатов).
- **Сводка сотрудникам.** Вместе со сводкой сертификатов: по филиалу продажи, раз в день, абонементы со свободными
  визитами, истекающие через 14 дней - событие `loyalty.abonements-expiring` `{ count, visits, until }`.

## 9. Клиент и онлайн-запись

- `GET brands/:brandId/clients/:clientId/abonements` - `AbonementListItemDto[]`, сначала `ACTIVE` по последнему дню,
  затем остальные по `issuedAt` desc, право `Read(CLIENT)`. Окно записи, карточка клиента (блок «Абонементы» в
  «Лояльности» и в обзоре) и меню выбора берут его.
- Кнопка «Продать абонемент» в карточке клиента ведёт в «Новую продажу» с клиентом.
- `PublicLoyaltyMeDto` += `abonements: { name: string; remaining: number; total: number; validUntil: string | null;
  frozenUntil: string | null; services: string[] }[]` - `ACTIVE`, действуют в филиале (есть счётчик, строка которого покрывает услугу филиала по правилу «Состав»). `remaining` и `total` - по таким счётчикам, `remaining` = `balance` минус визиты в резерве (записи не отменены, не удалены, не неявка, `VISIT` не списан). `validUntil` - `null`, пока срок не начался; `frozenUntil` - последний день заморозки, покрывающей сегодня. Сначала ближайший последний день, не начавшиеся в конце.
- Публичный pricing (`POST public/locations/:locationId/pricing`) с заголовком `X-Phone-Token` того же номера, что
  `clientPhone`, подбирает абонемент (`AUTO`) как кабинет. Без токена абонемент не применяется: это личные данные.
  Позиция в ответе: `abonement` как в кабинете, клиенту - заголовок «По абонементу», «Останется 5 из 10».
- Ссылка «Оплатить отдельно»: `items[].abonement = { mode: 'NONE' }` в pricing и создании публичной записи.
- `POST public/locations/:locationId/bookings` с токеном применяет тот же выбор под блокировкой. **Сверка цены:**
  `PRICE_CHANGED` только когда цена выросла (план 6.8). Цена ниже ожидаемой - запись создаётся, ответ несёт новую сумму.
  Правило общее для всех слоёв, не только абонемента.
- Виджет (`klendo-widget`) - отдельной задачей по этому контракту.

## 10. Отчёт, выручка, зарплата

**Выручка** (виджеты `REVENUE_TOTAL`, `REVENUE_COMPLETED`, `REVENUE_SERIES`): `+` строки `ABONEMENT` `CONFIRMED` по
`occurredAt` продажи, `-` `refundAmount` строк `VOID` абонементов филиала продажи по `occurredAt`. Визит по абонементу
в выручку услуг не входит сам собой: его `chargedPrice` = 0. Средний чек и круговая диаграмма абонементы не считают, как
сертификаты.

**Аналитика услуг и мастеров** считает визиты по абонементу в количестве визитов, сумма - 0 (это не деньги филиала).

**Процент мастера** с визита по абонементу (`syncForCompletedBooking` и начисление при завершении, одно правило `EarningCalculator.serviceBase`): база `CHARGED` - `abonementVisitPrice` вместо
`chargedPrice`, база `LIST` - `listPrice` (не больше из двух, как у обычной позиции: у визита по абонементу `customPrice` не бывает). Индивидуальные ставки по услугам действуют.

**Блок аналитики филиала** - `GET locations/:locationId/analytics/certificates` переименовать в `.../loyalty` (ответ
`LoyaltyAnalyticsDto`):

```ts
LoyaltyAnalyticsDto {
  period: { from: string; to: string };
  currency: string;                            // валюта филиала, как у CertificateAnalyticsDto
  movement: {
    certificates: LoyaltyMovementDto;          // как CertificateAnalyticsDto.movement этапа 1
    abonements: LoyaltyMovementDto;            // деньги по value: продано, погашено визитами, сгорело, возвращено и аннулировано
    total: LoyaltyMovementDto;
  };
  redeemedHere: {
    certificate: { amount: string; paymentsCount: number };
    abonement: { value: string; visits: number };   // «Визиты по абонементам: 5 на 150,00 BYN», любые абонементы
  };
  money: { cash: string; card: string; total: string };
}
LoyaltyMovementDto { opening: string; sold: string; redeemed: string; expired: string; voided: string; closing: string }
```

`redeemed` абонемента = -Σ `value` (`VISIT`, `VISIT_REVERSAL`, `WRITE_OFF`); `redeemedHere.abonement` - те же три вида по `locationId` строки, `visits` = -Σ `amount`, `expired` = `EXPIRE` - `EXTEND`, `voided` =
`VOID` кроме аннулированных продаж. Строки по филиалу продажи, как у сертификатов. Excel - на фронте.

## 11. Уведомления

| Вид | Когда | Кому | Филиал отправки | SMS по умолчанию |
|---|---|---|---|---|
| `ABONEMENT_EXPIRING` | раздел 8 | клиент абонемента | продажи | `{salon}: у вас {visits} по абонементу «{name}». Успейте до {validUntil}: {link}` |

- Email по умолчанию включён, SMS выключено (настройки филиала, карточка «Сертификаты и абонементы» в «Уведомлениях»).
- `{visits}` - свободные визиты с числительным («3 визита»), `{link}` - короткая ссылка на страницу записи филиала
  продажи (без страницы - без ссылки). Письмо: карточка абонемента (название, осталось, до какого числа, где действует),
  кнопка «Записаться».
- Отправляет подписчик `loyalty.abonement-expiring` с `DomainEventInbox`, как уведомления сертификатов. Подписчик (`AbonementNoticesService`) живёт в `client-notifications/loyalty` (`ClientLoyaltyNoticesModule`), очередь `client-notifications.abonements`: модуль отдельный, потому что ему нужны страницы записи (`BookingChannelsModule`), а они импортируют bookings. Повтор события ничего не шлёт (отметка в инбоксе). Повтор напоминания задача не публикует: `expiringNoticeFor` уже равен `validUntil`. Событие, у которого последний день уже сдвинулся, ничего не шлёт.
- Настройки филиала: ключ `abonementExpiring` в картах `email` (boolean) и `sms` (`{ enabled, text }`), как `certificateExpiring`; `defaults.ABONEMENT_EXPIRING`. Переменные текста: `{salon}`, `{name}`, `{visits}`, `{validUntil}`, `{link}`; при проверке длины имя считается в 20 знаков.
- `{link}` - `klendo.by/b/<slug>` (первая опубликованная страница филиала продажи): отдельного короткого кода у страницы нет, он есть только у записи. В письме - полный `https://.../b/<slug>`. Без страницы ссылки нет: в SMS пропадает «: ссылка», в письме - кнопка. «Где действует» в письме - филиалы с услугами состава.
- Сотрудникам: `ABONEMENTS_EXPIRING` в теме `CERTIFICATES` (подпись темы и раздела настроек - «Сертификаты и
  абонементы»), текст «Абонементы истекают: 3 абонемента, 7 визитов, до 18 мая», ссылка на вкладку с фильтром
  `EXPIRING`: `link = { type: 'ABONEMENTS_EXPIRING', locationId }`, данные `{ kind: 'ABONEMENTS_EXPIRING', count, visits, until }`. Письмо - шаблон `staff-abonements-expiring`. Подпись темы «Сертификаты и абонементы» - на фронте (бэкенд отдаёт тему `CERTIFICATES`). Получатели - как у сертификатов (право `Read(LOYALTY)`).

## 12. События домена

Модуль `src/modules/loyalty-abonements` (операции, задачи, подписчик, уведомления); шаблоны, настройки, счёт и
журнал - модуль `loyalty`. Каталог событий абонементов - `loyalty-abonements/events/abonement.events.ts`, события
шаблонов и настроек (`AbonementTemplate*`, `AbonementSettingsUpdated`) - `loyalty/events/loyalty.events.ts`, их
публикует модуль `loyalty`. Очередь `loyalty-abonements.events`. У настроек `subject` - `BRAND`. `subject` - `LOYALTY_ACCOUNT` (у шаблона - `ABONEMENT_TEMPLATE`).

| Событие | Когда | Данные | Аудит |
|---|---|---|---|
| `loyalty.abonement-template-created` / `-updated` / `-deleted` | CRUD шаблона | `{ templateId }` | `ABONEMENT_TEMPLATE_*` |
| `loyalty.abonement-settings-updated` | настройки | `{ noShowWritesOff }` | `ABONEMENT_SETTINGS_UPDATED` |
| `loyalty.abonement-started` | `START` | `{ accountId, validFrom, validUntil, reason: 'SALE' \| 'FIRST_VISIT' \| 'DEADLINE' }` | нет |
| `loyalty.abonement-visit-written-off` | `VISIT`, `VISIT_REVERSAL`, `WRITE_OFF` | `{ accountId, counterId, visits, balance, bookingId }` | `ABONEMENT_WRITTEN_OFF` только у `WRITE_OFF` |
| `loyalty.abonement-frozen` | заморозка и её конец | `{ accountId, freezeId, startDate, endDate, validUntil }` | `ABONEMENT_FROZEN` |
| `loyalty.abonement-client-changed` | передача | `{ accountId, fromClientId, toClientId }` | `ABONEMENT_CLIENT_CHANGED` |
| `loyalty.abonement-extended` | продление | `{ accountId, validUntilFrom, validUntilTo }` | `ABONEMENT_EXTENDED` |
| `loyalty.abonement-refunded` | «Вернуть» | `{ accountId, refundAmount }` | `ABONEMENT_REFUNDED` |
| `loyalty.abonement-expired` | сгорание | `{ accountId, visits }` | `ABONEMENT_EXPIRED` |
| `loyalty.abonement-expiring` | напоминание | `{ accountId, visits, validUntil }` | нет |
| `loyalty.abonements-expiring` | сводка | `{ count, visits, until }` | нет |

Продажа и аннулирование продажи - события заказа (`order.created`, `order.voided`); снятие записи с абонемента -
`booking.updated` записи. Будущий модуль «Рассылки и удержание» берёт «остался 1 визит» из
`loyalty.abonement-visit-written-off`.

## 13. Права

Новых claims нет:

| Действие | Право |
|---|---|
| Шаблоны, настройки | `Write(LOYALTY_SETTINGS)` |
| Список, карточка, журнал, сводка | `Read(LOYALTY)` |
| Заморозка, передача | `Write(LOYALTY)` |
| Продление, списание визита, «Вернуть» | `Write(LOYALTY_MANAGE)` |
| Продажа | `Write(ORDER)` |
| Запись по абонементу, выбор абонемента | права записи (`Write(BOOKING)`/`Write(BOOKING_OWN)`) |
| Абонементы клиента | `Read(CLIENT)` |
| «% с сертификатов и абонементов» | права схемы оплаты |

## 14. Коды ошибок

| Код | HTTP | Текст |
|---|---|---|
| `ABONEMENT_NOT_FOUND` | 404 | Абонемент не найден |
| `ABONEMENT_REQUIRES_CLIENT` | 400 | Выберите клиента: абонемент именной |
| `ABONEMENT_SALE_REQUIRES_CONFIRM` | 400 | - (ошибка кабинета) |
| `ABONEMENT_NOT_IN_VISIT` | 409 | Абонемент продаётся отдельной продажей |
| `ABONEMENT_TEMPLATE_NOT_ON_SALE` | 409 | Шаблон не продаётся |
| `ABONEMENT_TEMPLATE_IN_USE` | 409 | По шаблону есть проданные абонементы. Выключите «Продаётся» |
| `ABONEMENT_TEMPLATE_MODE_LOCKED` | 409 | Счётчик нельзя поменять: абонементы уже продавали |
| `ABONEMENT_LEVEL_MISSING` | 400 | Выберите уровни мастеров для каждого филиала |
| `ABONEMENT_LEVEL_OUTSIDE_COMPOSITION` | 400 | - (ошибка кабинета) |
| `ABONEMENT_ALREADY_USED` | 409 | По абонементу уже были визиты, продажу не аннулировать. Верните абонемент |
| `ABONEMENT_NOT_APPLICABLE` | 409 | Абонемент не подходит для этой услуги |
| `ABONEMENT_NOT_ENOUGH_VISITS` | 409 | Свободных визитов: {free} |
| `ABONEMENT_NOT_STARTED` | 409 | Срок абонемента ещё не начался |
| `ABONEMENT_CLOSED` | 409 | Абонемент закрыт |
| `ABONEMENT_FREEZE_DISABLED` | 409 | Этот абонемент нельзя заморозить |
| `ABONEMENT_FREEZE_LIMIT` | 409 | Заморозок уже {usedTimes} из {maxTimes} |
| `ABONEMENT_FREEZE_DAYS_LIMIT` | 409 | Осталось дней заморозки: {left} |
| `ABONEMENT_FREEZE_OVERLAP` | 409 | Даты пересекаются с другой заморозкой |
| `ABONEMENT_REFUND_EXCEEDS_PRICE` | 409 | Вернуть можно не больше {price} |
| `LOYALTY_CURRENCY_MIXED` | 409 | У филиалов разная валюта (было `CERTIFICATE_CURRENCY_MIXED`) |

### Журнал абонемента (шаг 1)

- `ISSUE` без `counterId`: `amount` = все визиты, `value` = `price`. `START`, `CLIENT_LINKED`, `FREEZE` и продление без
  сгоревших визитов - `amount` 0, `value` 0.
- Общие методы журнала (`voidAccount`, `expire`, `extend`, `changeClient`) отвечают 404 `CERTIFICATE_NOT_FOUND` на
  несуществующий счёт. Операции абонемента сначала проверяют счёт сами (404 `ABONEMENT_NOT_FOUND`).
- Процент продавцу в расчёте зарплаты складывается в «процент с товаров» (`productCommissionTotal`), отдельной
  колонки нет. Снятие при аннулировании продажи целиком - `StaffEarningsService.reverseForLoyaltyOrder`. Снятие при
  возврате денег берёт цену из `baseAmount` начисления.
- SMS `ABONEMENT_EXPIRING` (шаг 6): текст по умолчанию, переменные и поля настроек в DTO есть, сохранение настроек их больше не сбрасывает.

### Операции, списание и задачи (шаг 5)

Модуль `loyalty-abonements`. Уточнения к разделам 6-9 и 12:

- **Ответ операций.** `POST .../freezes`, `.../freezes/:freezeId/end`, `PATCH .../client`, `.../extend`,
  `.../write-off`, `.../refund` отвечают `AbonementOperationDto` = `AbonementDto` + `releasedBookings: { bookingId,
  startAt, serviceTitle }[]`. Заморозка - записи на её дни, передача и «Вернуть» - все будущие, остальные - `[]`.
- **Перечисления.** Фильтр статуса - `AbonementStatusFilter` (`ACTIVE USED EXPIRED VOIDED EXPIRING NOT_STARTED
  FROZEN`), сортировка - `AbonementOrderBy` (`issuedAt validUntil balance`; у не начавшихся `validUntil` - в конце),
  операция превью - `AbonementReleaseOperation`.
- **Журнал.** `LoyaltyEntryDto` (общий с сертификатами) += `visits`, `value`, `counter`, `freeze`, `booking.staffName`
  (мастер позиции визита, иначе первой позиции) и `refundAmount` (у `VOID`, иначе null). `validUntilFrom/To` заполнены
  и у `START`, `FREEZE`.
- **Карточка.** `upcoming` - все позиции в резерве (включая прошедшие, ещё не завершённые или не списанные), по
  `startAt`. `refundAmount` - из строки `VOID`. `client` в DTO nullable по типу, у абонемента всегда есть.
- **Сводка** не использует период запроса, только проверяет валюту и пояс бренда. «Истекают в этом месяце» -
  `validUntil` от сегодня до конца месяца в поясе бренда.
- **Резерв** считает один запрос `AbonementReserveQuery` (позиции записей по столбцам абонемента), его используют
  подбор, кабинет, онлайн-запись и джобы. `NO_SHOW` без строки решения следует текущей настройке бренда
  «Неявка списывает визит»: это решение запишет первая синхронизация.
- **Списание по событиям.** Синхронизация идемпотентна и без отметки inbox. Визит, который счёт принять не может
  (закрыт или у счётчика 0 визитов - списали вручную или вернули абонемент), не пишется и не повторяется, только лог.
  Позиция перешла на другой абонемент - `VISIT_REVERSAL` со старого и `VISIT` на новый. После синхронизации счёт,
  чей срок уже прошёл, сгорает сразу (отменённая запись из резерва не ждёт часовой задачи).
- **Ручное списание:** повтор с тем же `idempotencyKey` возвращает карточку без второго списания. Ключ хранится в
  строке `WRITE_OFF` (`LoyaltyEntry.idempotencyKey`, уникален в пределах счёта). Без `counterId`
  у PER_SERVICE и чужой `counterId` - 400 `VALIDATION_ERROR { field: counterId }`.
- **«Вернуть».** Способ не спрашивается (2026-12-06): при учёте оплат филиала продажи сумма идёт в оплаты продажи с
  делением по тому, как её оплатили (сертификаты, карта, наличные), для части, которую покрывают отметки оплат;
  остаток - без отметки способа и без записи (`refundMarked`). Лимит - только цена, 409 `PAYMENT_REFUND_EXCEEDS_PAID`
  здесь не бывает; `refundAmount` строки `VOID` - вся сумма. Превью - `GET brands/:brandId/abonements/:id/refund-split?amount=`. При `amount` 0 строка `VOID` без `refundAmount`, процент продавцу не
  снимается, событие `refundAmount: '0.00'`. Порядок блокировок: ключ оплаты, заказ продажи, счёт, записи.
- **Напоминание клиенту** - как сводка сертификатов: с 12:00 пояса счёта, `validUntil` в пределах 14 дней (не ровно
  14), свободных визитов > 0. Отметка - `LoyaltyAccount.expiringNoticeFor` (последний день, о котором напомнили):
  заморозка или продление, сдвинувшие последний день, дают новое напоминание. Сводка сотрудникам
  `loyalty.abonements-expiring` - по филиалу продажи в той же транзакции, только по абонементам, о которых только что
  напомнили, `locationId` - филиал продажи.

### Запись по абонементу (шаг 4)

Уточнения к разделам 5, 9 и 10:

- **Подбор.** `LoyaltyFacade.abonementsFor(brandId, clientId, { excludeBookingId?, tx? })` - один SQL на расчёт
  (`AbonementCoverageService`), результат идёт в чистый `PriceBook` (`AbonementMatcher`). Мастер без уровня или с
  уровнем, которого в филиале уже нет, - на основном уровне. Последний день не начавшегося -
  `startDeadline + срок - 1 день`, без срока начала - без ограничения.
- **Резерв.** Позицию держат записи не удалённые, не `CANCELLED`, не `NO_SHOW` с решением «не списывать» и без нетто
  `VISIT`. `NO_SHOW` без строки решения следует настройке бренда (решение пишет подписчик шага 5 при первой синхронизации).
- **409 `ABONEMENT_NOT_APPLICABLE`** - `{ lineIndex, accountId, reason }`, `reason` += `NOT_COVERED` (абонемента нет у
  клиента, в нём нет этой услуги, комплекс с фиксированной ценой). Отвечает и pricing, и создание, и правка.
- **Запись компанией.** Абонемент платит только за строку контакта (`clientShare`). Строка гостя абонемент не берёт:
  в вариантах он с причиной `NOT_CLIENT_SHARE`, выбор `ACCOUNT` на ней - 409 `ABONEMENT_NOT_APPLICABLE`
  (`NOT_CLIENT_SHARE`). Проверяется первой (docs/companies-groups-tech.md, 7.2).
- **`customPrice`.** `AUTO` позицию со своей ценой не берёт. `ACCOUNT` свою цену снимает. Позиция по абонементу
  хранит `customPrice = null`. Та же `customPrice`, присланная в правке без изменений, не считается правкой цены.
- **Правка.** Выбор позиции хранится в `abonementChoice` (null = `AUTO`). Без поля `abonement` в правке - прежний
  выбор. Гонка при правке - 409 `ABONEMENT_NOT_APPLICABLE` (`NO_FREE_VISITS`) и при `AUTO`: правку не сохраняют с
  чужой ценой молча. Перенос без смены абонемента цены не трогает. Перенос клиентом по ссылке: `ACCOUNT`, который
  больше не подходит, становится `AUTO`. Абонемент у завершённой, отменённой записи и неявки не выбирается: 400
  `BOOKING_REPRICE_COMPLETED`.
- **Создание.** Блокировка всех абонементов клиента из контекста (`FOR UPDATE`, по `id`), затем резерв читается
  заново и позиции считаются из того же снимка цен. Позиции не сменили счётчик - пишутся как есть. `AUTO` потерял
  визит - обычная цена и сверка `expectedTotal`. `ACCOUNT` потерял визит - 409 `ABONEMENT_NOT_APPLICABLE`.
- **Онлайн.** `X-Phone-Token` того же номера, что `phone`, включает `AUTO`. Без токена, с чужим, просроченным,
  поддельным или выданным в виджете другого бренда токеном абонементов нет (не 401). Режим онлайн - только `AUTO` и `NONE` (`PublicAbonementChoiceMode`).
  `ACCOUNT` в публичном pricing без кабинетного токена - 403. Публичное создание: `items?: { serviceId: string;
  abonement?: { mode: 'AUTO' | 'NONE' } }[]` вместо `serviceIds`, не вместе с `bundleId`. Публичный pricing берёт
  те же `items` (`ManualBookingItemDto`), `abonementOptions` с токеном отдаются и онлайн.
- **Сверка цены.** `PRICE_CHANGED` только при росте суммы: создание (онлайн и окно записи с `expectedTotal`), перенос
  клиентом, `RECALCULATE` в кабинете. Ниже - запись создаётся, ответ несёт новую `totalChargedPrice`. Онлайн другой
  мастер вместо показанного при меньшей сумме - запись создаётся. В окне записи другой мастер при меньшей сумме -
  409 `BOOKING_STAFF_CHANGED`.
- **Ответы.** Строка pricing (`BookingPricingItemResponseDto`) и позиция записи:

```ts
abonement: { accountId: string; counterId: string; name: string; visitPrice: string;
             remaining: number; total: number; validUntil: string | null } | null;
abonementOptions: { accountId: string; name: string; remaining: number; total: number; validUntil: string | null;
                    usable: boolean;
                    reason: 'NOT_CLIENT_SHARE' | 'NO_FREE_VISITS' | 'LEVEL' | 'FROZEN' | 'ENDS_BEFORE' | null;
                    levelNames: string[]; frozenUntil: string | null }[];   // только в pricing
abonementChoice: 'AUTO' | 'NONE' | 'ACCOUNT';
```

  В pricing `remaining` - свободные визиты после этой записи (с резервом). В позиции записи `remaining` - остаток
  счётчика (`balance`, только списанные визиты), `total` - `initialVisits`, `abonementOptions` нет: варианты даёт
  pricing с `bookingId`. Клиенту (`ClientBookingItemResponseDto`) визит по абонементу показывается как скидка
  «По абонементу» на всю цену (`discount`, `listPrice`).
- **Календарь.** `CalendarEventItemDto.hasAbonement` - у карточки есть позиция по абонементу (false у блоков и
  интеграций).
- **Снятие.** Подписчик записей `BookingAbonementReleaseService.release(tx, { accountId, from?, to?, reason })` блокирует записи
  (`FOR UPDATE`, по `id`), филиал не блокирует. Позиции `PENDING`/`CONFIRMED` с `startAt` от начала сегодняшнего дня
  в поясе филиала записи (и `from`, до конца `to`) получают `NONE` и цену по текущим правилам канала записи; промокод
  остаётся. Запись, которую посчитать уже нельзя (услуга выключена, комплекс изменён), - `listPrice` без слоёв.
  Событие `booking.updated` с `abonementRelease: reason`, актор - система, журнал записи: поля `abonement` и `price`
  по позициям и `reason`. Ответ - одна строка на запись: `startAt` - самая ранняя снятая позиция, `serviceTitle` -
  названия снятых позиций через запятую (в превью так же и `staffName`), по `startAt`.
- **Аналитика скидок** позиции по абонементу не берёт (`abonementCounterId IS NULL`).
- **Удаление уровня цен** (не основного) в той же транзакции вызывает `replaceDeletedAbonementLevel` с основным
  уровнем филиала.

## 15. Порядок работ

| # | Что | Где |
|---|---|---|
| 1 | Миграция; обобщение `LoyaltyLedgerService` по типам (единицы, `value`, продление, передача, аннулирование с возвратом, сгорание), процент продавцу сертификата и абонемента, поле схемы оплаты | crm-core |
| 2 | Шаблоны (строки, услуги, уровни), подбор по названию, влияние правки, настройки, права, коды | crm-core |
| 3 | Строка `ABONEMENT` в продаже и pricing, счёт и счётчики, аннулирование продажи | crm-core |
| 4 | Слой `ABONEMENT` в ядре цен: подбор, резерв с блокировкой, выбор в позиции, `abonementOptions`, снятие с абонемента | crm-core |
| 5 | Подписчик списания, ручное списание, заморозка, передача, продление, «Вернуть», задачи, события и аудит | crm-core |
| 6 | Список, карточка, сводка, Excel, клиент, `loyalty/me`, публичный pricing с токеном, сверка «только рост цены», уведомления, аналитика, выручка, процент мастера | crm-core |
| 7 | Вкладка «Абонементы»: шаблоны (оба счётчика), настройки, список, карточка с журналом, заморозка, передача, продление, списание, «Вернуть» | crm-frontend |
| 8 | Продажа и экран после продажи, окно записи (чип, меню, причины), календарь и поповер, карточка клиента, поле процента в схеме оплаты | crm-frontend |
| 9 | Онлайн-запись («По абонементу», «Оплатить отдельно»), уведомления, блок аналитики | crm-frontend |
| 10 | Тесты: резерв между филиалами, гонка двух записей, списание и возврат визита (повтор и порядок событий), неявка с настройкой, уровни мастеров, заморозка и её конец, начало срока, поштучный счётчик и цена визита, сгорание с резервом, «Вернуть» с учётом оплат и без, процент продавцу и его снятие | оба |

Шаги 1-6 и 7-9 идут параллельно после согласования контракта: кабинет работает по этому файлу и OpenAPI.
