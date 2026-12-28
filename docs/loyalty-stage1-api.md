# Лояльность, этап 1: сертификаты и журнал остатков - контракт

Источник правды для бэкенда (crm-core) и кабинета (crm-frontend) на время этапа 1. Решения: [план](./loyalty-plan.md),
разделы 6.2, 6.7 и 8 (обязательны, здесь не пересматриваются). Макеты: Figma `MkKdfodEyjoE1UryUQ6PbC`, страница CRM,
секция «Лояльность» (node `1500:713`), подсекции 00, 01, 04, 05, 06, 07, 08. Форматы - как в
[контракте цен этапа 8](./pricing-stage8-api.md): деньги в DTO - строки с двумя знаками, моменты - ISO UTC, даты -
`YYYY-MM-DD`, местное время в запросах - без смещения. Имена полей ниже - договорённость; если существующий DTO уже
называет то же самое иначе, остаётся существующее имя, а этот файл правится.

Правило проекта: прода нет, совместимость не нужна. Изменения делаются целиком, без старых полей и флагов.

В этапе 1 нет: бонусов, уровней, абонементов (этапы 2 и 3), продажи сертификата онлайн, комиссии продавцу за продажу
сертификата, ручной корректировки остатка. Модель счёта и журнала общая для всех этапов: новые инструменты добавят
свой `LoyaltyAccountType` и свои виды строк журнала.

## 1. Данные (миграция `<дата>_loyalty_certificates`)

```prisma
enum LoyaltyAccountType { CERTIFICATE }                     // этап 2: BONUS, этап 3: ABONEMENT
enum LoyaltyAccountStatus { ACTIVE USED EXPIRED VOIDED }
enum LoyaltyEntryKind {
  ISSUE            // продажа: +номинал
  REDEEM           // оплата сертификатом: -сумма
  REDEEM_REVERSAL  // оплата заменена, аннулирована или отменена: +сумма
  REFUND           // возврат денег по заказу способом CERTIFICATE: +сумма
  CLIENT_LINKED    // закреплён за клиентом (первая оплата или вручную), сумма 0
  EXTEND           // продление срока; у истёкшего возвращает сгоревший остаток
  EXPIRE           // истёк срок: -остаток
  VOID             // аннулирование: -остаток
}
enum CertificateAmountType { FIXED RANGE }
enum CertificateValidityUnit { DAY MONTH }

model CertificateTemplate {
  id              String                  @id @default(uuid())
  brandId         String
  name            String                  @db.VarChar(100)
  amountType      CertificateAmountType
  amount          Decimal?                @db.Decimal(10, 2)   // FIXED
  minAmount       Decimal?                @db.Decimal(10, 2)   // RANGE
  maxAmount       Decimal?                @db.Decimal(10, 2)   // RANGE
  validityValue   Int                                          // 1-1095 дней или 1-36 месяцев
  validityUnit    CertificateValidityUnit
  forServices     Boolean
  forProducts     Boolean
  allLocations    Boolean                 @default(true)
  terms           String                  @db.VarChar(1000)    // «Порядок погашения», печатается на бланке
  onSale          Boolean                 @default(true)
  createdAt       DateTime                @default(now())
  updatedAt       DateTime                @updatedAt

  locations CertificateTemplateLocation[]                      // при allLocations = false, минимум одна
  @@index([brandId])
}

model CertificateTemplateLocation { templateId String; locationId String; @@id([templateId, locationId]) }

/// Остаток клиента: сертификат (этап 1), позже бонусный счёт и абонемент. Остаток меняется только строкой журнала.
model LoyaltyAccount {
  id              String               @id @default(uuid())
  brandId         String
  type            LoyaltyAccountType
  status          LoyaltyAccountStatus @default(ACTIVE)
  clientId        String?              // клиент сертификата: первый, кто им заплатил, или закреплён вручную;
                                       // null - ещё не платили. Сертификат всегда на предъявителя
  clientLinkedAt  DateTime?
  templateId      String?              // SetNull при удалении шаблона
  code            String?              @unique @db.VarChar(7)   // сертификат: 7 знаков без дефиса
  serialNumber    Int?                 // сертификат: сквозной номер в бренде, с 1
  publicToken     String?              @unique @db.VarChar(16)  // ссылка на публичную страницу
  name            String               @db.VarChar(100)         // снимок названия шаблона
  initialAmount   Decimal              @db.Decimal(12, 2)       // номинал
  balance         Decimal              @db.Decimal(12, 2)       // CHECK (balance >= 0)
  currency        String               @db.VarChar(3)
  validUntil      DateTime             @db.Date                 // последний день действия, включительно
  timezone        String               @db.VarChar(64)          // пояс филиала продажи: в нём считается «истёк»
  forServices     Boolean
  forProducts     Boolean
  allLocations    Boolean
  terms           String               @db.VarChar(1000)
  soldLocationId  String
  orderId         String
  orderItemId     String               @unique
  sellerStaffId   String?
  issuedAt        DateTime                                      // occurredAt продажи
  voidedAt        DateTime?
  voidReason      String?              @db.VarChar(500)
  createdAt       DateTime             @default(now())
  updatedAt       DateTime             @updatedAt

  locations LoyaltyAccountLocation[]                            // снимок филиалов при allLocations = false
  entries   LoyaltyEntry[]
  @@unique([brandId, serialNumber])
  @@index([brandId, type, status])
  @@index([clientId])
  @@index([status, validUntil])
}

model LoyaltyAccountLocation { accountId String; locationId String; @@id([accountId, locationId]) }

/// Журнал остатка, только добавление.
model LoyaltyEntry {
  id             String           @id @default(uuid())
  accountId      String
  kind           LoyaltyEntryKind
  amount         Decimal          @db.Decimal(12, 2)   // со знаком; у EXTEND без изменения остатка - 0
  balanceAfter   Decimal          @db.Decimal(12, 2)
  locationId     String?          // где произошло: продажа, оплата, возврат
  orderId        String?
  bookingId      String?
  paymentId      String?          // REDEEM, REDEEM_REVERSAL, REFUND: запись Payment; CLIENT_LINKED при оплате -
                                  // оплата, которая закрепила (по ней снимается привязка)
  clientId       String?          // CLIENT_LINKED: новый клиент, null - привязка снята; REDEEM: клиент заказа
  validUntilFrom DateTime?        @db.Date             // EXTEND
  validUntilTo   DateTime?        @db.Date             // EXTEND
  reason         String?          @db.VarChar(500)
  refundAmount   Decimal?         @db.Decimal(12, 2)   // VOID: сколько вернули деньгами, при любом учёте оплат (доработка 2026-12-04)
  occurredAt     DateTime                              // когда это случилось для отчёта (дата оплаты, дата продажи)
  createdById    String?
  createdByName  String           @db.VarChar(300)    // «Автоматически» у EXPIRE
  createdAt      DateTime         @default(now())

  @@index([accountId, createdAt])
  @@index([kind, occurredAt])
  @@index([locationId, occurredAt])
}
```

Изменения существующих таблиц:

- `OrderItemType` += `CERTIFICATE`. Строка сертификата: `title` = название шаблона, `quantity` = 1, все цены = номинал,
  скидок и слоёв нет, `catalogItemId` = `templateId`.
- `PaymentMethod` += `CERTIFICATE`. `Payment.accountId String?` (обязателен у `CERTIFICATE`, CHECK). Частичный уникальный
  индекс «одна активная запись на способ и заказ» становится `(orderId, method, COALESCE(accountId, ''))`.
- `Booking.certificateCode String? @db.VarChar(7)` - код из онлайн-записи, как ввёл клиент после нормализации.
- `Brand`: `legalName String? @db.VarChar(255)`, `taxId String? @db.VarChar(20)` (УНП), `legalAddress String?
  @db.VarChar(255)`. Счётчик серийных номеров - строка `BrandCounter(brandId, kind = CERTIFICATE, value)`, следующий
  номер берёт `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` (с 2026-12-06; раньше `Brand.lastCertificateNumber`,
  что блокировало строку бренда, см. «Lock order» в CLAUDE.md).
- `SmsMessageKind` += `CERTIFICATE_LINK`, `CERTIFICATE_REDEEMED`, `CERTIFICATE_EXPIRING`; `SmsMessage.accountId
  String?`. Письма: шаблоны `certificate-link`, `certificate-redeemed`, `certificate-expiring`, `EmailMessage` с
  `accountId` в данных письма.
- `LocationClientNotifications` += `smsCertificateRedeemed`, `smsCertificateExpiring` (`Boolean @default(false)`),
  `emailCertificateRedeemed`, `emailCertificateExpiring` (`Boolean @default(true)`), `textCertificateLink`,
  `textCertificateRedeemed`, `textCertificateExpiring` (`String? @db.VarChar(300)`).
- `AuditEntity` += `CERTIFICATE_TEMPLATE`, `LOYALTY_ACCOUNT`; события ниже в разделе 9.

Инварианты:

- `balance` = сумма `amount` журнала; `balanceAfter` последней строки = `balance`. Строка журнала и изменение счёта
  пишутся в одной транзакции под `SELECT ... FOR UPDATE` счёта. Несколько счетов блокируются в порядке `id`.
- Статус: `ACTIVE` - остаток > 0 и срок не истёк; `USED` - остаток 0 после погашений; `EXPIRED` - срок истёк (остаток
  списан строкой `EXPIRE`); `VOIDED` - аннулирован. Возврат суммы на счёт `USED` делает его `ACTIVE`.
- «Истекает» не хранится: `ACTIVE` и `validUntil` не дальше 14 дней от сегодня в `timezone` счёта.
- Правка шаблона не меняет проданные сертификаты: название, номинал, срок, на что тратить, филиалы и порядок погашения
  копируются в счёт при продаже.

### Код и ссылка

- Код - 7 знаков из `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (без 0, O, 1, I, L), криптографически случайный, уникален
  глобально. Показывается как `K7M-4QX2` (дефис после третьего знака). Ввод нормализуется: верхний регистр, пробелы и
  дефисы убираются. После нормализации не 7 знаков или чужой алфавит - «не найден», без отдельной ошибки формата.
- `publicToken` - 11 случайных знаков `[0-9A-Za-z]` без 0, O, o, 1, I, l: ссылку с бланка набирают руками. Публичная страница: `<FRONTEND_URL>/c/<publicToken>`.
- Серийный номер показывается как `№ 000124` (6 знаков с ведущими нулями).

## 2. Шаблоны сертификатов

Контроллер `brands/:brandId/certificate-templates`.

| Метод | Путь | Тело / query | Ответ | Право |
|---|---|---|---|---|
| GET | `/` | `includeOffSale?` (по умолчанию `true`) | `CertificateTemplateDto[]` | `Read(LOYALTY)` |
| POST | `/` | `SaveCertificateTemplateDto` | `CertificateTemplateDto` | `Write(LOYALTY_SETTINGS)` |
| PUT | `/:templateId` | `SaveCertificateTemplateDto` | `CertificateTemplateDto` | `Write(LOYALTY_SETTINGS)` |
| DELETE | `/:templateId` | - | 204 | `Write(LOYALTY_SETTINGS)` |

Для «Новой продажи» шаблоны, доступные в филиале: `GET locations/:locationId/certificate-templates` - только
`onSale = true` и действующие в этом филиале; право `Write(ORDER)`.

```ts
SaveCertificateTemplateDto {
  name: string;                       // 1-100
  amountType: CertificateAmountType;
  amount?: string | null;             // FIXED: обязателен, 1.00-100000.00
  minAmount?: string | null;          // RANGE: обязателен, 1.00-100000.00
  maxAmount?: string | null;          // RANGE: необязателен, min < max <= 100000.00; null - продажа до 100000.00
  validityValue: number;              // DAY: 1-1095, MONTH: 1-36
  validityUnit: CertificateValidityUnit;
  forServices: boolean;               // хотя бы один из двух true (400 CERTIFICATE_SCOPE_EMPTY)
  forProducts: boolean;
  allLocations: boolean;
  locationIds?: string[];             // при allLocations = false: 1+ активных филиалов бренда, иначе игнорируется
  terms: string;                      // 1-1000
  onSale: boolean;
}

CertificateTemplateDto extends SaveCertificateTemplateDto (без locationIds) {
  id: string;
  locations: { id: string; name: string }[];   // пусто при allLocations
  currency: string;                            // валюта бренда (филиалов)
  soldCount: number;                           // проданных за всё время, без аннулированных при отмене продажи
  createdAt: Date; updatedAt: Date;
}
```

- Поля другого типа номинала (у `FIXED` - `minAmount`/`maxAmount`, у `RANGE` - `amount`) сохраняются как `null`.
- Значения по умолчанию в форме кабинета: срок 6 месяцев, услуги и товары, все филиалы, текст порядка погашения из
  макета. Бэкенд значений по умолчанию не подставляет.
- Валюта: у всех филиалов бренда одна валюта; если нет - 409 `CERTIFICATE_CURRENCY_MIXED` при создании шаблона.
- DELETE шаблона, по которому есть проданные сертификаты: 409 `CERTIFICATE_TEMPLATE_IN_USE`. Кабинет предлагает
  выключить «Продаётся».
- Удалённый филиал выпадает из списка шаблона; шаблон без единого филиала не продаётся.

## 3. Продажа

Сертификат продаётся в существующей продаже: `POST locations/:locationId/orders` и `POST orders/pricing` получают
массив `certificates` рядом с `items` (товары). Минимум одна позиция в `items` или `certificates`.

```ts
OrderCertificateItemDto {
  templateId: string;
  amount?: string | null;         // RANGE: обязателен, в [minAmount, maxAmount ?? 100000.00]; FIXED: игнорируется
  sellerStaffId?: string | null;  // как у товара
}
```

- Сертификат продаётся на предъявителя и ни к кому не привязан, даже если у продажи есть клиент: покупатель - тот,
  кто дарит. Клиент появляется при первой оплате (раздел 4).

- Только с `confirmImmediately: true` (иначе 400 `CERTIFICATE_SALE_REQUIRES_CONFIRM`): черновиков сертификатов нет.
  `PUT orders/:orderId` и `POST orders/:orderId/items` сертификатов не принимают, заказ визита - тоже (409
  `CERTIFICATE_NOT_IN_VISIT`).
- До 20 сертификатов в продаже. Шаблон не продаётся в этом филиале или выключен - 409 `CERTIFICATE_TEMPLATE_NOT_ON_SALE`.
- Цена строки = номинал. Промокод, акции, скидка клиента и своя цена на строку сертификата не действуют: она не
  кандидат ядра цен. `expectedTotal` и hash продажи включают сертификаты (шаблон, сумма, продавец).
- Проведение в той же транзакции: строка `CONFIRMED`, счёт `ACTIVE` с кодом, номером и токеном, строка журнала
  `ISSUE` (`occurredAt` = `occurredAt` продажи). `validUntil` = дата продажи в поясе филиала + срок (месяцы через
  `addMonths` date-fns, последний день включительно минус один день: продажа 25.11.2026 на 6 месяцев - до 24.05.2027, 31.08.2026 на 6 месяцев -
  до 27.02.2027).
- Оплата продажи - как сейчас (`payment` в `POST orders`). Сертификатом сертификат не оплачивается (раздел 4,
  «На что можно тратить»). Сертификат создаётся и при неоплаченной продаже: учёт оплат может быть выключен.
- Комиссии продавцу нет: правила зарплаты строки `CERTIFICATE` не видят.

Ответ продажи и `OrderItemResponseDto` строки `CERTIFICATE` получают
`certificate: { id, code, serialNumber, publicUrl, validUntil } | null`.
`POST orders/pricing` с `certificates`: ответ += `certificates: { templateId, title, amount, sellerStaffId }[]`, номиналы
входят в `listTotalAmount`, `subtotalAmount` и `totalAmount`; с `orderId`/`bookingId` - 409 `CERTIFICATE_NOT_IN_VISIT`.
`PRICE_CHANGED` продажи считает `expectedTotal` и `total` всей продажи (товары + номиналы); у продажи только из
сертификатов - `{ expectedTotal, total, products: [], promoCode: null }`.

Экран после сохранения (макет 04): код, «Печать», «Отправить», «Скопировать ссылку», подсказка для кассы.

Подсказка для кассы строит кабинет из заказа: строки `CERTIFICATE` - «продажа сертификата N BYN (аванс)», оплата
сертификатом - «сертификатом N BYN», деньги - как сейчас.

### Аннулирование продажи

`POST orders/:orderId/void` (существующий) при строках `CERTIFICATE`:

- Каждый сертификат продажи должен быть нетронут: `ACTIVE`, `balance = initialAmount`, нет строк кроме `ISSUE` и
  `EXTEND`. Иначе 409 `CERTIFICATE_ALREADY_USED` с `{ accountIds }`. Оплаты по-прежнему сначала аннулируются или
  возвращаются (`ORDER_HAS_PAYMENTS`).
- Сертификаты становятся `VOIDED` строкой `VOID` (`reason` = причина аннулирования продажи). В отчёте такие
  сертификаты не считаются ни проданными, ни аннулированными: продажа исчезает из периода целиком.
- Возврат товара (`POST orders/:orderId/returns`) строки `CERTIFICATE` не принимает (409 `ORDER_ITEM_NOT_RETURNABLE`).
  Отменить проданный сертификат с деньгами - операция «Аннулировать» (раздел 5).

## 4. Погашение в оплате

### Ввод

`PaymentDetailsDto` (и наследники: `PaymentInputDto`, `PayBookingDto`, `payment` в создании и правке записи,
`POST orders`, `items/confirm`) получает:

```ts
certificates?: { accountId: string; amount: string }[];   // 1-5, amount > 0, accountId без повторов
method?: PaymentInputMethod | null;                        // становится необязательным, см. ниже
```

- `remainder = due + активные возвраты - Σ certificates.amount`.
- `remainder > 0`: `CASH`/`CARD` записывают `remainder`, `MIXED` - `cashAmount + cardAmount = remainder` (иначе
  409 `PAYMENT_AMOUNT_MISMATCH` с `{ amountDue, requiredAmount }`, где `requiredAmount` = remainder). С сертификатами
  `method` можно не передавать при любом учёте оплат: остаток деньгами не отмечается (визит или продажа всё равно
  оплачены, см. [учёт оплат](./payment-tracking-plan.md), раздел 0).
- `remainder = 0`: `method` не передаётся (400 `PAYMENT_SPLIT_INVALID`, если передан). Нет ни `method`, ни сертификатов -
  400 `PAYMENT_SPLIT_INVALID`.
- `remainder < 0`: 409 `CERTIFICATE_AMOUNT_EXCEEDS_DUE` с `{ requiredAmount }`. Сдачи с сертификата нет.
- `expectedAmount` (оплата в один клик) с `certificates` - 400 `PAYMENT_SPLIT_INVALID`.
- `certificates` входят в hash намерения (отсортированы по `accountId`).

**Учёт оплат выключен** (`paymentTrackingMode = DISABLED`). Учёт выключает отметку денег, а не продажи и не списание
сертификата, поэтому правило выше то же. Отличие одно: отметить деньги нельзя. `method`, `cashAmount`, `cardAmount`
и `expectedAmount` запрещены (400 `PAYMENT_SPLIT_INVALID`), оплата без сертификатов - 409 `PAYMENT_TRACKING_DISABLED`.
Статус оплаты такого заказа остаётся `NOT_TRACKED` (`NOT_REQUIRED`, если due ≤ 0), сумма видна в `certificateAmount`.
Общее правило статуса: оплата не учитывается для визита или продажи и в журнале нет наличных и карты - статус
`NOT_TRACKED` / `NOT_REQUIRED` при любых сертификатных записях. Долга нет ни в каком режиме.
В кабинете при выключенном учёте окно называется «Списать сертификат» и содержит только блок сертификатов.

### Проверки каждого сертификата

Под блокировкой счетов, после отмены прежней активной оплаты этого заказа (её сертификатные записи уже вернули сумму):

| Проверка | Ошибка 409 | `responseValue` |
|---|---|---|
| Счёт есть, тип `CERTIFICATE`, бренд заказа | `CERTIFICATE_NOT_FOUND` (404) | `{ accountId }` |
| `VOIDED` | `CERTIFICATE_VOIDED` | `{ accountId }` |
| `EXPIRED` или `validUntil` раньше дня оплаты в поясе счёта | `CERTIFICATE_EXPIRED` | `{ accountId, validUntil }` |
| Филиал заказа не в списке сертификата | `CERTIFICATE_WRONG_LOCATION` | `{ accountId }` |
| `amount > balance` | `CERTIFICATE_BALANCE_EXCEEDED` | `{ accountId, balance }` |
| Сумма по допустимым строкам превышена | `CERTIFICATE_SCOPE_EXCEEDED` | `{ accountId, eligibleAmount }` |

«День оплаты» - дата `occurredAt` оплаты, но не раньше продажи сертификата (`issuedAt`). Оплата задним числом в день,
когда сертификат ещё действовал, проходит, если сертификат не `EXPIRED` к моменту записи; истёкший сертификат сначала
продлевают. Оплату прошлого визита сертификатом, проданным позже, не отклоняем: запись `Payment` хранит день визита,
а строки счёта датируются продажей (см. «Запись»).

**На что можно тратить.** Допустимая база заказа: строки услуг (`SERVICE`, `BUNDLE`, `CUSTOM` и услуги записи) - если
`forServices`, товары (`PRODUCT`, за вычетом возвратов) - если `forProducts`. Строки `CERTIFICATE` не входят никогда.
Для визита до завершения база услуг - цены позиций записи, как `amountDue` визита. Проверка: сумма сертификатов только
на услуги ≤ база услуг; только на товары ≤ база товаров; все сертификаты вместе ≤ due. `eligibleAmount` в ошибке -
сколько этот сертификат может закрыть при остальных сертификатах запроса.

### Запись

- Одна запись `Payment` `CERTIFICATE` на сертификат, в той же `PaymentOperation`, что наличные и карта. На счёт - строка
  `REDEEM` (`-amount`, `paymentId`, `orderId`, `bookingId`, `locationId`, `occurredAt` оплаты).
- **Ни одна строка счёта не раньше `ISSUE`.** `occurredAt` строки = max(дата операции, `issuedAt` счёта): `REDEEM`,
  `REDEEM_REVERSAL`, `REFUND` и `clientLinkedAt` оплаты, датированной раньше продажи, получают `issuedAt`.
- **Привязка к клиенту.** У сертификата без клиента (`clientId = null`) оплата заказа с клиентом (клиент визита или
  продажи) закрепляет сертификат за этим клиентом: `clientId`, `clientLinkedAt`, строка `CLIENT_LINKED` в той же
  транзакции. Заказ без клиента ничего не закрепляет. У сертификата с другим клиентом оплата проходит, привязка не
  меняется: сертификат на предъявителя.
- Если оплату, которая закрепила сертификат, аннулируют, отменяют или заменяют без этого сертификата, привязка
  снимается (`CLIENT_LINKED` с `clientId = null`), но только если после неё не было ручной привязки и у этого
  клиента нет других активных оплат этим сертификатом. Замена, которая снова тратит этот сертификат, привязку не
  трогает и строк не пишет: привязка переходит к новой оплате по цепочке замен заказа (`replacesOperationId`), пока
  каждая заменённая операция тратила этот сертификат. Аннулирование последней оплаты цепочки снимает привязку по тем же
  условиям.
- Замена оплаты: записи прежней операции аннулируются как сейчас, каждой сертификатной - `REDEEM_REVERSAL` (`+amount`).
  Затем новая операция. Одна транзакция.
- Аннулирование операции (`payment-operations/:id/void`) и отмена за 10 минут (`payment/undo`) - `REDEEM_REVERSAL`.
- Сумма вернулась на счёт `EXPIRED` или `VOIDED` - сразу следом строка `EXPIRE` или `VOID` на ту же сумму: деньги
  клиенту не возвращаются, обязательство не растёт. На счёт `USED` - счёт снова `ACTIVE`.
- Сумма вернулась на счёт `USED` или `ACTIVE`, а дата возврата (`occurredAt` строки) позже `validUntil` в поясе счёта -
  сразу следом `EXPIRE` всего остатка с той же датой, статус `EXPIRED`. Задача сгорания не пишет его задним числом в
  закрытый период. Возврат отменённой оплаты, датированной в срок, возвращает сумму как обычно.
- Отмена завершённого визита и аннулирование продажи требуют аннулировать оплату, как сейчас.

### Возврат денег

Способ возврата не спрашивается (решение 2026-12-06, `refundSplit`): `RefundInputDto` (`POST orders/:orderId/refunds`)
и возврат товара делят сумму по оплате заказа - сначала каждому сертификату, не больше того, что он принёс заказу за
вычетом его возвратов, затем карта, затем наличные. Всего не больше оплаченного за вычетом возвратов (409
`PAYMENT_REFUND_EXCEEDS_PAID` с `{ paidAmount }`). На счёт - строка `REFUND` (`+amount`), правило для
`EXPIRED`/`VOIDED` - как у отмены. Сдачу деньгами с сертификата не дают.
Возврат на сертификат не аннулируется (`payment-operations/:id/void` - 409 `CERTIFICATE_REFUND_NOT_VOIDABLE`): с
сертификата деньги могли уже потратить.

### Ответы

- `PaymentPartDto` += `accountId: string | null`, `certificateCode: string | null` (с дефисом). Порядок частей:
  сертификаты (по коду), наличные, карта.
- `PaymentSummaryDto` += `certificateAmount` (сертификаты нетто). `paidAmount` включает сертификаты. `cashAmount` и
  `cardAmount` не меняются.
- История заказа (`PAYMENT_*`) получает `parts` с `accountId` и `certificateCode`, в том же порядке.
- Все отчёты по деньгам (касса, оплаты клиента, «Деньги» аналитики, зарплата по способам выплаты) берут только
  `CASH` и `CARD`. Список оплат клиента (`GET brands/:brandId/clients/:clientId/history/payments`) показывает и
  сертификатные записи, со способом.

### Поиск сертификата для оплаты

`GET locations/:locationId/certificates/lookup?code=&orderId=&bookingId=` - право `Write(ORDER)` или
`Write(BOOKING)`/`Write(BOOKING_OWN)` (как оплата).

```ts
CertificateLookupDto {
  certificate: CertificateBriefDto;
  usable: boolean;
  unusableReason: 'EXPIRED' | 'VOIDED' | 'USED' | 'WRONG_LOCATION' | 'WRONG_SCOPE' | null;
  maxAmount: string;         // min(balance, допустимая база заказа без учёта других сертификатов); 0 без orderId/bookingId
  linkOnPayment: boolean;    // у сертификата нет клиента, у заказа есть: «Сертификат закрепится за <клиент>»
  linkedToOtherClient: boolean;  // закреплён за другим клиентом: «Сертификат закреплён за <client>», оплата разрешена
}
CertificateBriefDto {
  id: string; code: string; serialNumber: number; name: string;
  status: LoyaltyAccountStatus; expiringSoon: boolean;
  initialAmount: string; balance: string; currency: string; validUntil: string;
  forServices: boolean; forProducts: boolean;
  client: { id: string; firstName: string; lastName: string; phone: string } | null;
  clientLinkedAt: Date | null;
}
```

Не найден - 404 `CERTIFICATE_NOT_FOUND`. `WRONG_SCOPE` - заказ не содержит строк, на которые можно тратить сертификат.
У непригодного сертификата `maxAmount` = 0. `bookingId` важнее `orderId`; база - как у оплаты (услуги визита по записи,
товары нетто). Контроллер - отдельный модуль `src/modules/loyalty/lookup`: `LoyaltyModule` импортируют заказы и оплаты.
Лимит запросов - пресет `@PublicRateLimit()` (120/мин на IP): защищает от перебора кодов изнутри кабинета.

Сертификаты клиента для окна оплаты - из `GET brands/:brandId/clients/:clientId/certificates` (раздел 6); код из
онлайн-записи - `BookingResponseDto.certificateCode`, кабинет сам вызывает `lookup`.

## 5. Сертификаты: список, карточка, операции

Контроллер `brands/:brandId/certificates`.

| Метод | Путь | Тело / query | Ответ | Право |
|---|---|---|---|---|
| GET | `/` | `CertificateSearchDto` | `PaginationResponseDto` с `items: CertificateListItemDto[]` | `Read(LOYALTY)` |
| GET | `/export` | как список, без пагинации | xlsx | `Read(LOYALTY)` |
| GET | `/summary` | `DashboardRangeDto` без сравнения | `CertificateSummaryDto` | `Read(LOYALTY)` |
| GET | `/:id` | - | `CertificateDto` | `Read(LOYALTY)` |
| GET | `/:id/entries` | `page`, `pageSize` | `PaginationResponseDto` с `items: LoyaltyEntryDto[]` | `Read(LOYALTY)` |
| PATCH | `/:id/client` | `{ clientId: string \| null; reason?: string \| null }` | `CertificateDto` | `Write(LOYALTY)` |
| POST | `/:id/extend` | `ExtendCertificateDto` | `CertificateDto` | `Write(LOYALTY_MANAGE)` |
| POST | `/:id/void` | `VoidCertificateDto` | `CertificateDto` | `Write(LOYALTY_MANAGE)` |
| POST | `locations/:locationId/certificates/:id/send` | `SendCertificateDto` | `SendCertificateResultDto` | `Write(LOYALTY)` или `Write(ORDER)` |
| GET | `locations/:locationId/certificates/send-channels` | - | `{ sms: boolean }` | `Write(LOYALTY)` или `Write(ORDER)` |

```ts
CertificateSearchDto extends PaginationRequestDto {
  search?: string;                     // код (нормализуется), имя или телефон клиента сертификата
  status?: LoyaltyAccountStatus | 'EXPIRING';
  locationId?: string;                 // филиал продажи
  clientId?: string;
  orderBy?: 'issuedAt' | 'validUntil' | 'balance';   // по умолчанию issuedAt desc
  orderDirection?: 'asc' | 'desc';
}

CertificateListItemDto extends CertificateBriefDto {
  issuedAt: Date;
  soldLocation: { id: string; name: string };
}

CertificateDto extends CertificateListItemDto {
  publicUrl: string;
  allLocations: boolean;
  locations: { id: string; name: string; city: string | null; addressLine: string | null; phone: string | null }[];
                                       // все действующие филиалы, при allLocations тоже (для бланка)
  terms: string;
  template: { id: string; name: string } | null;
  order: { id: string; locationId: string; occurredAt: Date };
  seller: { staffId: string | null; name: string | null };
  paymentMethods: PaymentMethod[];     // чем оплачена продажа: «Анна Смирнова · Карта»
  voidedAt: Date | null; voidReason: string | null;
  issuer: { brandName: string; logo: FileResponseDto | null; legalName: string | null; taxId: string | null;
            legalAddress: string | null };                 // реквизиты для бланка
}

LoyaltyEntryDto {
  id: string; kind: LoyaltyEntryKind; amount: string; balanceAfter: string;
  occurredAt: Date; createdByName: string; reason: string | null;
  location: { id: string; name: string } | null;
  booking: { id: string; startAt: Date; serviceTitles: string[] } | null;   // «20 ноя 2026, 14:00 · Стрижка · Центр»
  orderId: string | null;
  validUntilFrom: string | null; validUntilTo: string | null;
  paymentMethods: PaymentMethod[] | null;  // ISSUE: чем оплатили продажу
  client: { id: string; firstName: string; lastName: string } | null;  // CLIENT_LINKED: новый клиент, null - привязка снята
}

CertificateSummaryDto {                // вкладка «Сертификаты», 4 карточки
  currency: string;
  outstanding: { amount: string; count: number };    // сейчас, по всему бренду: ACTIVE, остаток > 0
  sold: { amount: string; count: number };           // ISSUE в периоде, без аннулированных продаж
  redeemed: { amount: string; count: number };       // REDEEM - REDEEM_REVERSAL - REFUND в периоде; count - оплат
  expired: { amount: string; count: number };        // EXPIRE в периоде
}
```

- Список - по всему бренду: сертификат принадлежит бренду. Сортировка «Истекает» в статусе - производный
  `expiringSoon`.
- **Клиент сертификата.** У сертификата не больше одного клиента. Обычно он закрепляется сам при первой оплате
  (раздел 4). `PATCH client` закрепляет за другим клиентом бренда или снимает привязку (`null`), например когда
  сертификат передарили. Строка `CLIENT_LINKED` с причиной, аудит. Уведомлений нет. `VOIDED` - 409
  `CERTIFICATE_VOIDED`.
- **Продление.** `ExtendCertificateDto { validUntil: string /* YYYY-MM-DD */; reason: string /* 1-500 */ }`.
  `validUntil` позже текущего (400 `CERTIFICATE_EXTEND_NOT_LATER`), не дальше 3 лет от сегодня. Разрешено для
  `ACTIVE`, `USED` и `EXPIRED`; у `VOIDED` - 409 `CERTIFICATE_VOIDED`. У истёкшего возвращает остаток, сгоревший
  после последнего продления (строки `EXPIRE` после последней `EXTEND`, вместе со списаниями возвратов в истёкший
  сертификат): строка `EXTEND` с `amount` = этот остаток, статус `ACTIVE`. Иначе строка `EXTEND` с 0.
- **Аннулирование.**
  ```ts
  VoidCertificateDto {
    reason: string;                    // 1-500
    refund?: {
      amount: string;
      method?: 'CASH' | 'CARD' | null; // только при учёте оплат филиала продажи, тогда обязателен
      occurredAt?: string | null;
    } | null;
    idempotencyKey: string;            // как у оплат; повтор - первый результат
  }
  ```
  Строка `VOID` на весь остаток, статус `VOIDED`. Отменить нельзя. `refund` - необязательный возврат денег (по
  умолчанию нет): `0 < amount ≤ balance` (409 `CERTIFICATE_REFUND_EXCEEDS_BALANCE`).

  **Доработка 2026-12-04: возврат денег не зависит от учёта оплат** (как возврат товара; принцип - [учёт
  оплат](./payment-tracking-plan.md), раздел 0). Сумма возврата - факт, способ - отметка для сверки с кассой.
  - Сумма пишется всегда: `LoyaltyEntry.refundAmount` строки `VOID`. `occurredAt` строки `VOID` при возврате - дата
    возврата (`refund.occurredAt` или сейчас, не раньше последней строки счёта).
  - Учёт оплат филиала продажи включён: дополнительно пишется возврат (`PaymentOperation` `REFUND`) в заказ продажи
    сертификата, в филиале продажи, с причиной аннулирования и той же датой, той же транзакцией. Способ не
    спрашивается (2026-12-06): сумма делится по оплате продажи - сертификаты, карта, наличные; превью -
    `GET brands/:brandId/certificates/:id/refund-split?amount=` (`parts`, `unmarkedAmount`). Лимит - только остаток:
    в журнал идёт часть, которую покрывают отметки оплат продажи, остаток - без отметки способа и без записи
    (`refundMarked`). 409 `PAYMENT_REFUND_EXCEEDS_PAID` здесь не бывает; `refundAmount` строки `VOID` - вся сумма.
  - Учёт выключен: журнал оплат не трогается, лимит - только остаток. `PAYMENT_TRACKING_DISABLED` здесь больше не бывает.
  - Уже `VOIDED` - 200 без изменений.
- **Отправка.** `SendCertificateDto { phone?: string | null; email?: string | null }` - хотя бы одно (400
  `VALIDATION_ERROR`). Ссылка на сертификат уходит по каждому указанному каналу, от имени филиала из пути (где работает
  администратор), по правилам модуля уведомлений. SMS - через SMS-сервис филиала, текстом `textCertificateLink`; нет
  подключения - 409 `SMS_NOT_CONNECTED` (существующий код), письмо тогда тоже не уходит. Email - письмо
  `certificate-link` через почту Klendo, оформлено от салона (логотип и название бренда), как письма о записи. Номер и
  адрес не сохраняются и клиента не создают. По умолчанию в форме - контакты клиента сертификата. Только `ACTIVE`.
  ```ts
  SendCertificateResultDto { sms: SmsMessageDto | null; emailId: string | null }
  ```
  Кабинет узнаёт, подключены ли SMS в филиале, из `GET locations/:locationId/certificates/send-channels` →
  `{ sms: boolean }` (право как у отправки; настройки уведомлений с подключением доступны только с
  `location.settings:write`). Без подключения окно показывает «SMS не подключены в этом филиале» вместо поля телефона.
- Excel: колонки списка, тот же поиск и фильтры.

## 6. Карточка клиента

`GET brands/:brandId/clients/:clientId/certificates` - сертификаты, закреплённые за клиентом, все статусы, сначала
`ACTIVE` по `validUntil`, затем остальные по `issuedAt` desc. Ответ `CertificateListItemDto[]`, право `Read(CLIENT)`.

Блок «Лояльность» в обзоре (макет 06) в этапе 1 показывает только сертификат: сумма остатков активных и ближайший срок
считаются кабинетом из этого списка. Окно записи и окно оплаты берут его же.

`ClientResponseDto` не меняется.

## 7. Онлайн-запись

- Публичная проверка: `GET public/locations/:locationId/certificates/:code` - `@StrictRateLimit()` (10/мин на IP).
  ```ts
  PublicCertificateCheckDto {
    status: 'ACTIVE' | 'USED' | 'EXPIRED' | 'VOIDED' | 'WRONG_LOCATION';
    balance: string; initialAmount: string; currency: string; validUntil: string;
  }
  ```
  Не найден - 404 `CERTIFICATE_NOT_FOUND`. `status` считается на момент запроса: `ACTIVE` с прошедшим последним днём (по
  часовому поясу бренда) отдаётся как `EXPIRED`, даже если часовая задача ещё не отработала. Счёт, который не
  сертификат (бонусный), для проверки не найден. Кабинет показывает «Сертификат на N BYN, действует до ... Спишем при оплате в
  салоне» или «Не нашли такой сертификат. Проверьте код или спросите в салоне». Клиент и номер не раскрываются.

### Сертификаты по подтверждённому номеру

Подтверждение телефона (`VerifiedPhone`) хранится по номеру, а не по браузеру: показывать личные данные «по
подтверждённому номеру» нельзя, их увидит любой, кто введёт чужой номер. Поэтому нужен токен номера в браузере.

- `POST public/locations/:locationId/phone-verifications/:verificationId/confirm` отвечает
  `{ verified: true, phoneToken: string }`. `phoneToken` - подписанный HMAC токен `{ phone, brandId, exp }` на 90 дней, ключ -
  HMAC от `jwt.emailTokenSecret` с меткой `phone-token:v1`. Форма хранит его в localStorage с TTL (по токену на номер)
  и при следующей записи с этого номера отправляет снова. Повтор `confirm` после успеха тоже отдаёт токен.
- Номер подтверждён раньше, но токена в этом браузере нет: форма показывает ссылку «Показать мои сертификаты» и
  запрашивает код. Запуск подтверждения для уже подтверждённого номера разрешён (состояние `ALREADY_VERIFIED`
  удалено): тот же поток, те же лимиты SMS, `CODE_SENT`, а `confirm` отдаёт токен.
- `GET public/locations/:locationId/loyalty/me` с заголовком `X-Phone-Token` - `@PublicRateLimit()`, `Cache-Control: no-store`.
  `X-Phone-Token` добавлен в `allowedHeaders` публичного CORS. Токен считается неверным и тогда, когда номер больше не
  подтверждён (`VerifiedPhone` удалён), и когда он выдан в виджете другого бренда (`phone-verification-api.md`, `confirm`).
  ```ts
  PublicLoyaltyMeDto {
    certificates: {                    // закреплённые за клиентом бренда с этим номером, ACTIVE и действуют в филиале
      code: string; name: string; balance: string; initialAmount: string; currency: string; validUntil: string;
      expiringSoon: boolean;
    }[];
  }
  ```
  Токен неверный или истёк - 401 `PHONE_TOKEN_INVALID`, форма удаляет его. Клиента с номером нет - пустой список. Этап 2
  добавит в этот ответ бонусы и уровень, этап 3 - абонементы.
- Форма на шаге «Контакты»: есть токен этого номера - блок «У вас сертификат K7M-4QX2: 40 BYN до 12 мая 2027. Спишем при
  оплате в салоне», без ввода кода. Ссылка «У меня есть подарочный сертификат» с полем кода остаётся для других
  сертификатов. Цену записи сертификат не меняет ни в одном случае.
- Виджет (`klendo-widget`) делает то же по этому контракту отдельной задачей, как подтверждение телефона.
- `POST public/locations/:locationId/bookings` += `certificateCode?: string | null`. Нормализуется и сохраняется в
  `Booking.certificateCode` как есть, если сертификат найден и `ACTIVE` в этом филиале; иначе 409
  `CERTIFICATE_NOT_USABLE` с `{ status }` (`status` - значение `PublicCertificateCheckDto.status` или `NOT_FOUND`, когда
  такого кода нет), запись не создаётся (форма проверяет код заранее, это защита от гонки). Проверка идёт до подбора
  мастера и расчёта цены. Пустая строка - то же, что без кода.
  Цену записи не меняет. `PRICE_CHANGED` и сверка цены не затрагиваются.
- `BookingResponseDto` (кабинет и `public/bookings/me`) += `certificateCode: string | null` (с дефисом).
- Ручная запись и правка записи: `certificateCode` можно указать или очистить в `PATCH`/`POST` кабинета теми же
  правилами (без проверки статуса при очистке). В `PATCH` отсутствие поля оставляет код, `null` или пустая строка
  очищает, тот же код (в любой записи) не проверяется повторно, другой проверяется как при создании.

### Публичная страница сертификата

`GET public/certificates/:token` - `@PublicRateLimit()`.

```ts
PublicCertificateDto {
  code: string; name: string; status: LoyaltyAccountStatus; expiringSoon: boolean;
  initialAmount: string; balance: string; currency: string; validUntil: string;
  forServices: boolean; forProducts: boolean; terms: string;
  brand: { name: string; logo: FileResponseDto | null };
  locations: { id: string; name: string; city: string | null; addressLine: string | null; phone: string | null;
               bookingPageSlug: string | null }[];         // кнопка «Записаться» - на страницу записи филиала
}
```

Не найден - 404. Филиалы - те, где сертификат действует (`isValidAtLocation`); `bookingPageSlug` отдаётся только для
`PUBLIC`-филиалов с опубликованной страницей записи, иначе `null`. `Cache-Control: no-store`. Страница на фронте: `/c/[token]`, публичная тема (`PublicProviders`), metadata без кода в `title`.

## 8. Бланк

Бланк (макет 01) строит кабинет: страница печати сертификата с `@media print`, «Скачать PDF» - печать браузера в PDF.
Данные - `CertificateDto` (`issuer`, `locations`, `terms`, код, номер, номинал, даты), QR - ссылка `publicUrl`, тем же
компонентом QR, что у просьбы об отзыве. Новых пакетов и генерации PDF на бэкенде нет.

Реквизиты бренда: `UpdateBrandDto` и `BrandResponseDto` += `legalName`, `taxId`, `legalAddress` (`null` - очистить),
право `Write(BRAND_SETTINGS)`. Пусто - бланк печатается без строки «Исполнитель», кабинет показывает над бланком
«Заполните реквизиты в настройках бренда» со ссылкой.

## 9. Уведомления и аудит

Каналы и правила - как в [уведомлениях клиентам](./client-notifications-api.md): email через почту Klendo от имени
салона (логотип и название бренда, без Reply-To), SMS - только через подключённый SMS-сервис филиала, ночь и повторы
- по тем же правилам. На SMS как на единственный канал не полагаемся: ссылка и печать бланка работают всегда.
Отправка после коммита транзакции.

| Вид | Когда | Кому | Филиал отправки | SMS по умолчанию |
|---|---|---|---|---|
| `CERTIFICATE_LINK` | кнопка «Отправить» | указанные телефон и email | из пути | `{salon}: подарочный сертификат на {amount}, действует до {validUntil}. {link}` |
| `CERTIFICATE_REDEEMED` | оплата сертификатом с клиентом | клиент сертификата | оплаты | `{salon}: сертификатом оплачено {amount}, остаток {balance}` |
| `CERTIFICATE_EXPIRING` | за 14 дней до `validUntil`, остаток > 0, в 12:00 по поясу счёта | клиент сертификата | продажи | `{salon}: на сертификате {balance}, успейте потратить до {validUntil}. {link}` |

- Автоматические (`REDEEMED`, `EXPIRING`) уходят только клиенту сертификата: email - если у клиента есть почта и
  включено (по умолчанию включено, как письма о записи), SMS - если сервис подключён и включено (по умолчанию
  выключено, SMS стоят денег салона). Сертификат без клиента автоматических уведомлений не получает.
- `CERTIFICATE_LINK` - ручное действие, переключателя нет, текст SMS - `textCertificateLink`.
- Письма: тема и текст фиксированы, как у писем о записи. В письме карточка сертификата: номинал или остаток, срок,
  код, QR, кнопка «Открыть сертификат» (`{link}`), где действует.
- Переменные: `{salon}`, `{amount}` (номинал или сумма оплаты), `{balance}`, `{validUntil}` (`ДД.ММ.ГГГГ`), `{code}`
  (`K7M-4QX2`), `{link}` (полная ссылка `/c/<token>`). Худший случай для подсчёта длины - фактические значения, сумма 9
  знаков.
- `CERTIFICATE_REDEEMED` при замене оплаты не повторяется, если сумма по этому сертификату не изменилась.
- Событие `loyalty.certificate-redeemed` `{ accountId, amount, paymentOperationId }` публикует сам журнал лояльности (`LoyaltyLedgerFacade.redeem`) в транзакции оплаты, вместе со строкой `REDEEM`. Замена оплаты передаёт `replacedAmount` - сумму этого сертификата в заменённой оплате; та же сумма события не даёт. Подписчик - `CertificateNoticesService` в `client-notifications/loyalty` (очередь `client-notifications.certificates`, `DomainEventInbox`). `{amount}` в `CERTIFICATE_LINK` - номинал.
- Аннулированная или отменённая за 10 минут оплата не отменяет уже отправленное уведомление.

Аудит: `CERTIFICATE_TEMPLATE_CREATED`, `_UPDATED`, `_DELETED`; `CERTIFICATE_CLIENT_CHANGED` (только ручная привязка),
`CERTIFICATE_EXTENDED`,
`CERTIFICATE_VOIDED`, `CERTIFICATE_EXPIRED` (актор - система). Продажа и погашение видны в истории заказа.

### Задача сгорания

Каждый час: счета `CERTIFICATE` `ACTIVE`, у которых `validUntil` < сегодня в их `timezone`, - строка `EXPIRE` на
остаток (`occurredAt` = max(начало дня после `validUntil` в поясе счёта, последний `occurredAt` журнала счёта)), статус
`EXPIRED`. Так строка не ложится раньше уже записанных и не делает остаток периода отрицательным. Остаток 0 - статус `USED` без
строки. Пакетами, каждый счёт под своей блокировкой. Та же задача ставит уведомление `CERTIFICATE_EXPIRING`, одно на
последний день: отмечает `LoyaltyAccount.expiringNoticeFor = validUntil` и публикует `loyalty.certificate-expiring`
`{ accountId, balance, validUntil }`. Письмо и SMS шлёт подписчик в `client-notifications/loyalty`. Продление сдвигает
последний день, и клиент узнаёт о новом.

## 10. Отчёт и аналитика

### Блок «Сертификаты» в «Аналитике» филиала

`GET locations/:locationId/analytics/certificates` - `DashboardRangeDto` (сравнение игнорируется), право
`Read(ANALYTICS_LOCATION)`. Макет 08, в этапе 1 только строка «Сертификаты» и погашения сертификатом.

```ts
CertificateAnalyticsDto {
  period: { from: string; to: string };   // моменты UTC, `to` не входит; валюта - валюта филиала
  movement: {                 // сертификаты, проданные в этом филиале, где бы их ни погасили
    opening: string;          // остаток на начало периода
    sold: string;             // ISSUE
    redeemed: string;         // REDEEM - REDEEM_REVERSAL - REFUND
    expired: string;          // EXPIRE - EXTEND с суммой
    voided: string;           // VOID, кроме аннулированных продаж
    closing: string;          // opening + sold - redeemed - expired - voided
  };
  redeemedHere: { amount: string; paymentsCount: number };   // погашено в этом филиале, любыми сертификатами
  money: { cash: string; card: string; total: string };       // нетто CASH/CARD филиала за период
}
```

- Все суммы по `LoyaltyEntry.occurredAt` в периоде; начало и конец - сумма строк до границы. Строки не датируются
  раньше `ISSUE`, а сгорание - раньше последней строки счёта, поэтому остаток на любую границу не уходит в минус: возврат после
  срока сгорает в своём периоде, а не в уже закрытом. Продажа, аннулированная
  целиком, не входит ни в одну колонку (её `ISSUE` и `VOID` исключаются парой).
- Карточка «Погашено» - `redeemedHere`; «Непогашено на конец» - `movement.closing`; «Продано» и «Сгорело» -
  `movement`.
- Excel блока - на фронте из этого ответа.

### Выручка

Решение плана 4.5: сертификат - выручка в день продажи, погашения в итоговую выручку не входят. Для виджетов
дашборда (`REVENUE_TOTAL`, `REVENUE_COMPLETED`, `REVENUE_SERIES`):

`выручка = услуги + товары (как сейчас) + продажи сертификатов (строки CERTIFICATE CONFIRMED по occurredAt)
- погашения сертификатом (записи CERTIFICATE нетто по occurredAt оплаты) - деньги, возвращённые при аннулировании
сертификата (по occurredAt возврата)`.

Правило возврата денег при аннулировании (доработка 2026-12-04): «возвращённые деньги» - `refundAmount` строк `VOID`
сертификатов этого филиала продажи, по `occurredAt` строки. Одинаково при включённом и выключенном учёте оплат:
операции `REFUND` журнала оплат для выручки не читаются, они нужны только сверке с кассой. У строк `VOID`
аннулированной продажи `refundAmount` нет. Возврат заказа (`orderReturnId`) идёт обычным путём и сюда не входит.
Погашение сертификатом - платёж `CERTIFICATE`: `PAYMENT` плюс, `REFUND` минус (нетто).

Корректировка по сертификатам не применяется, когда в виджете задан фильтр по мастеру, услуге или категории:
продажа сертификата к ним не относится.

`REVENUE_BY_SALE_TYPE`, `AVG_TICKET`, аналитика услуг, мастеров, товаров, скидок и зарплата не меняются: они считают
услуги и товары по цене, как сейчас. Продажи и погашения сертификатов владелец видит в блоке «Сертификаты», в
круговой диаграмме их нет: отрицательный сектор «погашено» в ней ничего не объясняет. Средний чек без продаж
сертификатов: один сертификат на 500 BYN иначе сдвигает его.

## 11. Права

Новые claims, область `SHARED` (бренд, как `CLIENT`):

| Claim | Действие | Что даёт | OWNER | MANAGER | STAFF |
|---|---|---|---|---|---|
| `LOYALTY` | READ | список, карточка, журнал, сводка | да | да | настраивается, по умолчанию нет |
| `LOYALTY` | WRITE | клиент сертификата, отправка | да | да | нет |
| `LOYALTY_SETTINGS` | WRITE | шаблоны | да | настраивается, по умолчанию да | нет |
| `LOYALTY_MANAGE` | WRITE | продление, аннулирование | да | настраивается, по умолчанию да | нет |

- Продажа сертификата - `Write(ORDER)` (это продажа), погашение - права оплаты заказа или визита. Отдельных прав нет:
  в Klendo «администратор» - это MANAGER филиала.
- Зависимости: `LOYALTY` WRITE, `LOYALTY_SETTINGS`, `LOYALTY_MANAGE` требуют `Read(LOYALTY)`.
- `frontend-permissions.json` и [карта RBAC](./architecture/rbac-permissions-map.md) обновляются, `permissions-version`
  повышается.

## 12. Коды ошибок

Новые в `error-codes` (бэкенд и `src/shared/lib/error-codes.ts`), тексты кабинета:

| Код | HTTP | Текст |
|---|---|---|
| `CERTIFICATE_NOT_FOUND` | 404 | Не нашли такой сертификат |
| `CERTIFICATE_VOIDED` | 409 | Сертификат аннулирован |
| `CERTIFICATE_EXPIRED` | 409 | Сертификат истёк {validUntil} |
| `CERTIFICATE_WRONG_LOCATION` | 409 | Не действует в этом филиале |
| `CERTIFICATE_BALANCE_EXCEEDED` | 409 | На сертификате осталось {balance} |
| `CERTIFICATE_SCOPE_EXCEEDED` | 409 | Сертификатом можно оплатить не больше {eligibleAmount} |
| `CERTIFICATE_AMOUNT_EXCEEDS_DUE` | 409 | Сертификаты больше суммы к оплате |
| `CERTIFICATE_NOT_USABLE` | 409 | Этот сертификат нельзя использовать |
| `CERTIFICATE_ALREADY_USED` | 409 | Сертификатом уже платили, продажу не аннулировать. Аннулируйте сертификат |
| `CERTIFICATE_TEMPLATE_IN_USE` | 409 | По шаблону есть проданные сертификаты. Выключите «Продаётся» |
| `CERTIFICATE_TEMPLATE_NOT_ON_SALE` | 409 | Шаблон не продаётся в этом филиале |
| `CERTIFICATE_SALE_REQUIRES_CONFIRM` | 400 | - (ошибка кабинета) |
| `CERTIFICATE_NOT_IN_VISIT` | 409 | Сертификат продаётся отдельной продажей |
| `CERTIFICATE_SCOPE_EMPTY` | 400 | Выберите услуги, товары или оба |
| `CERTIFICATE_CURRENCY_MIXED` | 409 | У филиалов разная валюта |
| `CERTIFICATE_EXTEND_NOT_LATER` | 400 | Новая дата должна быть позже текущей |
| `CERTIFICATE_REFUND_EXCEEDS_BALANCE` | 409 | Вернуть можно не больше остатка {balance} |
| `CERTIFICATE_REFUND_NOT_VOIDABLE` | 409 | Возврат на сертификат нельзя аннулировать |
| `ORDER_ITEM_NOT_RETURNABLE` | 409 | Сертификат нельзя вернуть |
| `PHONE_TOKEN_INVALID` | 401 | - (форма удаляет токен и скрывает блок) |

## 13. Порядок работ

| # | Что | Где |
|---|---|---|
| 1 | Миграция, модуль `loyalty` (счёт, журнал, блокировки, `LoyaltyFacade`), коды, ссылки | crm-core |
| 2 | Шаблоны, реквизиты бренда, права | crm-core |
| 3 | Строка `CERTIFICATE` в продаже и pricing, аннулирование продажи | crm-core |
| 4 | Способ `CERTIFICATE` в журнале оплат: ввод, проверки, замена, аннулирование, отмена, возвраты, lookup | crm-core |
| 5 | Список, карточка, журнал, сводка, Excel, клиент сертификата, отправка, продление, аннулирование, сертификаты клиента | crm-core |
| 6 | Онлайн-запись: проверка кода, `certificateCode`, токен номера и `loyalty/me`, публичная страница | crm-core |
| 7 | Уведомления (email и SMS), задача сгорания, аудит, блок аналитики, выручка дашборда | crm-core |
| 8 | Раздел «Лояльность» → «Сертификаты»: шаблоны, список, карточка, продление, аннулирование, пустое состояние | crm-frontend |
| 9 | «Новая продажа» с сертификатом, экран после продажи, бланк и печать, реквизиты бренда | crm-frontend |
| 10 | Окно оплаты визита и продажи, поповер записи, возврат на сертификат | crm-frontend |
| 11 | Карточка клиента, окно записи (код из онлайн-записи), онлайн-запись, страница `/c/[token]`, уведомления | crm-frontend |
| 12 | Тесты: гонка двух оплат одним сертификатом, замена и отмена оплаты, сгорание и продление, аннулирование с возвратом, допустимая база | оба |

Шаги 1-7 и 8-11 идут параллельно после согласования контракта: кабинет работает по этому файлу и OpenAPI.

