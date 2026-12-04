# Лояльность, этап 2: бонусы, уровни, рекомендации - контракт

Источник правды для бэкенда (crm-core) и кабинета (crm-frontend) на время этапа 2. Решения: [план](./loyalty-plan.md),
разделы 6.4, 6.5, 6.7 и 8 (решения 1-18 обязательны, здесь не пересматриваются). Этап 1 - [контракт
сертификатов](./loyalty-stage1-api.md): счёт, журнал, блокировки, способ оплаты по счёту, токен номера. Макеты: Figma
`MkKdfodEyjoE1UryUQ6PbC`, страница CRM, секция «Лояльность» (node `1500:713`), подсекции 00 (вкладка «Бонусы»
`1502:2904`, выключенная программа `1502:4180`), 03 (диалоги), 04 (оплата, возврат), 05 (окно записи), 06 (карточка
и форма клиента), 07 (онлайн-запись). Форматы - как в этапе 1: деньги в DTO - строки с двумя знаками, бонусы - целые
числа (`number`), моменты - ISO UTC, даты - `YYYY-MM-DD`. Имена полей - договорённость; если существующий DTO уже
называет то же самое иначе, остаётся существующее имя, а этот файл правится.

Правило проекта: прода нет, совместимость не нужна. Изменения делаются целиком, без старых полей и флагов.

События домена ([план](./staff-notifications-events-plan.md), раздел 16 этого файла): бонусы узнают об изменениях
визитов, продаж и оплат по их событиям, сами публикуют свои факты через `DomainEventPublisher.publish(tx, ...)` в
транзакции изменения, аудит - часть `audit` той же публикации. Прямых вызовов чужих фасадов ради реакции нет.

Главный принцип ([учёт оплат](./payment-tracking-plan.md), раздел 0): оплату получают все филиалы за каждый завершённый
визит и каждую продажу. Отметка наличных и карты нужна только для сверки с кассой. Ни начисление, ни уровни, ни
списание бонусов от неё не зависят и одинаково работают при `paymentTrackingMode` `MANUAL` и `DISABLED`.

В этапе 2 нет: абонементов (этап 3), трат бонусов онлайн, комиссии мастеру с учётом бонусов, рассылок и сценариев
(модуль «Рассылки и удержание»), ручной смены уровня клиенту.

## 1. Данные (миграция `<дата>_loyalty_bonuses`)

```prisma
enum LoyaltyAccountType { CERTIFICATE BONUS }               // этап 3: ABONEMENT
enum LoyaltyEntryKind {
  ISSUE REDEEM REDEEM_REVERSAL REFUND CLIENT_LINKED EXTEND EXPIRE VOID   // этап 1, у бонусов - REDEEM*, REFUND, EXPIRE
  EARN             // за покупку: визит или продажа; со знаком, пересчёт пишет разницу
  WELCOME          // за первый визит; со знаком (снятие, если визит перестал быть завершённым)
  REFERRAL         // рекомендателю за первый визит нового клиента; со знаком
  GRANT            // ручное начисление
  DEDUCT           // ручное списание
}
enum LoyaltyRewardType { BONUS DISCOUNT }
enum LoyaltyPurchaseSource { BOOKING ORDER }
enum ReferralRewardState { PENDING GRANTED NOT_NEW LIMIT_REACHED PROGRAM_OFF }

/// Настройки бонусной программы бренда. Строки нет - программу ещё не настраивали.
model LoyaltyBonusProgram {
  brandId              String    @id
  enabled              Boolean
  enabledAt            DateTime?            // последнее включение; от него считается сгорание после паузы
  countPurchasesFrom   DateTime  @db.Date   // «Учитывать покупки с»: раньше этой даты покупки не идут в порог уровня
  maxPaymentPercent    Int                  // 1-100: сколько процентов суммы можно оплатить бонусами
  expiryDays           Int?                 // 30-1095: сгорают без визитов; null - не сгорают
  welcomeBonus         Int                  // 0-100000, 0 - награды нет
  referralBonus        Int                  // 0-100000
  referralMonthlyLimit Int?                 // 1-100 наград рекомендателю за календарный месяц; null - без лимита
  updatedAt            DateTime  @updatedAt
  levels LoyaltyLevel[]
}

/// Уровень. У программы всегда есть первый уровень с порогом 0 («Базовый»): его проценты - начисление без уровней.
model LoyaltyLevel {
  id              String            @id @default(uuid())
  brandId         String
  sortOrder       Int                                  // 0..4, по возрастанию порога
  name            String            @db.VarChar(40)
  threshold       Decimal           @db.Decimal(12, 2) // у sortOrder 0 - 0; дальше строго растёт
  rewardType      LoyaltyRewardType
  servicesPercent Decimal           @db.Decimal(5, 2)  // 0-100
  productsPercent Decimal           @db.Decimal(5, 2)  // 0-100
  createdAt       DateTime          @default(now())
  updatedAt       DateTime          @updatedAt
  @@unique([brandId, sortOrder])
}

/// Покупка клиента: завершённый визит или продажа. Основа начисления и порога уровня. Пишется всегда, даже при
/// выключенной программе: включение сразу видит покупки за 12 месяцев.
model LoyaltyPurchase {
  id              String                @id @default(uuid())
  brandId         String
  clientId        String
  source          LoyaltyPurchaseSource
  bookingId       String?               @unique
  orderId         String?               @unique     // ORDER: отдельная продажа (не заказ визита)
  locationId      String
  occurredAt      DateTime                          // начало визита или occurredAt продажи
  active          Boolean                           // визит завершён / продажа действует и не пустая
  servicesAmount  Decimal               @db.Decimal(12, 2)  // услуги, комплексы, свои позиции, сертификаты
  productsAmount  Decimal               @db.Decimal(12, 2)  // товары за вычетом возвратов
  nonMoneyAmount  Decimal               @db.Decimal(12, 2)  // оплачено сертификатом и бонусами, нетто
  spendAmount     Decimal               @db.Decimal(12, 2)  // max(0, услуги + товары - nonMoney); 0 у неактивной
  // Снимок правила начисления при первой активации; потом не меняется
  levelId         String?
  levelName       String?               @db.VarChar(40)
  rewardType      LoyaltyRewardType?
  servicesPercent Decimal?              @db.Decimal(5, 2)   // null - программа была выключена: бонусов нет
  productsPercent Decimal?              @db.Decimal(5, 2)
  bonusTarget     Int                   @default(0)         // сколько бонусов положено сейчас
  bonusForgiven   Int                   @default(0)         // не снято при уменьшении: бонусы уже потрачены
  earnedEventAt   DateTime?                                 // опубликован loyalty.bonuses-earned: второй раз не публикуется
  createdAt       DateTime              @default(now())
  updatedAt       DateTime              @updatedAt
  @@index([clientId, occurredAt])
  @@index([brandId, occurredAt])
}
```

Своих сроков у бонусов нет: все бонусы клиента одинаковые и сгорают только по правилу «без визитов» (раздел 9).
Поэтому нет пачек и порядка списания.

Изменения существующих таблиц:

- `LoyaltyAccount`: поля только сертификата становятся необязательными (`name`, `initialAmount`, `validUntil`,
  `timezone`, `forServices`, `forProducts`, `allLocations`, `terms`, `soldLocationId`, `orderId`, `orderItemId`,
  `issuedAt`), CHECK по типу: у `CERTIFICATE` они заданы, как сейчас. Новые поля бонусного счёта:
  `levelId String?` (SetNull), `levelReachedOn Date?`, `levelReviewOn Date?`, `lastActivityOn Date?`,
  `expiringNoticeFor Date?`, `levelNoticeFor Date?`. CHECK: у `BONUS` `clientId` задан, `balance` целый. Частичный
  уникальный индекс `(brandId, clientId) WHERE type = 'BONUS'`: один бонусный счёт на клиента бренда. Статус бонусного
  счёта всегда `ACTIVE`. Счёт создаётся при первой строке журнала или первом уровне выше базового.
- `LoyaltyEntry` += `purchaseId String?` (EARN, WELCOME, REFERRAL), `referredClientId String?` (REFERRAL),
  `requestedAmount Decimal?` (снятие, которому не хватило остатка: сколько надо было снять). Суммы строк бонусного счёта
  целые.
- `PaymentMethod` += `BONUS`. CHECK `Payment`: `accountId` задан у `CERTIFICATE` и `BONUS`, иначе `null`.
- `Client` += `referredById String?` (клиент того же бренда, SetNull), `referredAt DateTime?`,
  `referralRewardState ReferralRewardState?` (`null`, когда рекомендателя нет).
- `SmsMessageKind` += `BONUS_EARNED`, `BONUS_REFERRAL`, `BONUS_EXPIRING`, `LEVEL_UP`, `LEVEL_EXPIRING`.
  Письма: `bonus-earned`, `bonus-referral`, `bonus-expiring`, `level-up`, `level-expiring`.
- `LocationClientNotifications` += `smsBonusEarned`, `emailBonusEarned` (`false`); `smsBonusReferral`,
  `smsBonusExpiring`, `smsLevelUp`, `smsLevelExpiring` (`false`); `emailBonusReferral`,
  `emailBonusExpiring`, `emailLevelUp`, `emailLevelExpiring` (`true`); `textBonusEarned`,
  `textBonusReferral`, `textBonusExpiring`, `textLevelUp`, `textLevelExpiring`
  (`String? @db.VarChar(300)`).
- `AuditEntity` += `BONUS_PROGRAM`; `AuditEvent` += `BONUS_PROGRAM_UPDATED`, `BONUS_ADJUSTED`, `BONUS_EXPIRED`.
  Записи журнала пишет только часть `audit` событий раздела 16, отдельных вызовов аудита нет.

Инварианты (в дополнение к этапу 1):

- Бонусы целые везде: остаток, строки, оплата бонусами. `Decimal` в БД хранит их с `.00`.
- Снятие никогда не уводит остаток в минус: снимается `min(нужно, balance)`, разница пишется в `requestedAmount`
  строки. Для EARN разница копится в `bonusForgiven` покупки (раздел 3).
- «Сегодня» и даты бонусного счёта - в часовом поясе бренда (`Brand.timezone`): уровень, сгорание, окно 12
  месяцев.

### Заполнение покупок

Одноразовый идемпотентный скрипт `scripts/loyalty-purchases-backfill.ts` после миграции: покупки по завершённым визитам
и действующим продажам с клиентом за последние 13 месяцев, без снимка правила (`servicesPercent = null`), без строк
журнала. Без него включение программы не увидит прошлых покупок.

## 2. Программа и уровни

Контроллер `brands/:brandId/loyalty/bonus-program`.

| Метод | Путь | Тело | Ответ | Право |
|---|---|---|---|---|
| GET | `/` | - | `BonusProgramResponseDto` | `Read(LOYALTY)` |
| PUT | `/` | `SaveBonusProgramDto` | `BonusProgramResponseDto` | `Write(LOYALTY_SETTINGS)` |

```ts
SaveBonusProgramDto {
  enabled: boolean;
  countPurchasesFrom: string;          // YYYY-MM-DD, не позже сегодня; новое значение - не раньше сегодня - 12 месяцев
  maxPaymentPercent: number;           // 1-100
  expiryDays: number | null;           // 30-1095 или null
  welcomeBonus: number;                // 0-100000, целые
  referralBonus: number;
  referralMonthlyLimit: number | null; // 1-100 или null
  levels: SaveLoyaltyLevelDto[];       // 1-5, по возрастанию порога
}
SaveLoyaltyLevelDto {
  id?: string | null;                  // есть - правка уровня, нет - новый
  name: string;                        // 1-40, без повторов в программе (без учёта регистра)
  threshold: string;                   // первый - "0.00"; дальше строго больше предыдущего, до 10000000.00
  rewardType: LoyaltyRewardType;
  servicesPercent: string;             // 0.00-100.00
  productsPercent: string;
}
BonusProgramResponseDto { program: BonusProgramDto | null }   // null - программу не настраивали
BonusProgramDto extends SaveBonusProgramDto {
  levels: (SaveLoyaltyLevelDto & { id: string; clientsCount: number })[];
  enabledAt: Date | null;
  currency: string;
}
```

- Весь объект сохраняется целиком: каждый диалог вкладки («Начисление», «Списание», «Уровни», «Сгорание», «Награды»)
  отправляет текущую программу со своими правками. Значения по умолчанию из макета (5% / 3%, 30%, 180 дней, награды
  20 / 100, лимит 5) подставляет кабинет при первом включении. Бэкенд их не подставляет.
- Карточка «Начисление» правит проценты первого уровня. Пока уровень один, кабинет показывает «Уровней нет».
- Проверки: 400 `LOYALTY_LEVELS_INVALID` с `{ reason: 'FIRST_NOT_ZERO' | 'NOT_ASCENDING' | 'DUPLICATE_NAME' |
  'UNKNOWN_ID' }`; валюта филиалов разная - 409 `CERTIFICATE_CURRENCY_MIXED` (существующий).
- Удалённый уровень: счета с ним получают `levelId = null` в той же транзакции. Пересчёт уровней делает подписчик
  события `loyalty.bonus-program-updated` (раздел 4): снизили порог - клиенты повышаются, удалили уровень - клиент получает
  уровень по сумме, подняли порог - полученные уровни держатся до своей даты пересмотра.
- Выключение: начисление, награды, списание бонусами и скидка уровня перестают работать, остатки и уровни
  сохраняются, сгорание и пересмотр уровней стоят. Включение (`enabled` false → true) ставит `enabledAt = now` и
  запускает пересчёт уровней: клиенты сразу получают уровень по сумме покупок за 12 месяцев с учётом
  `countPurchasesFrom`, без уведомлений. Бонусы за прошлые покупки не начисляются.
- `countPurchasesFrom` (диалог «Учитывать покупки с», строка «Учитываем покупки с 10 дек 2025» в карточке «Уровни»):
  кабинет при первом включении ставит сегодня - 12 месяцев. Неизменённое значение принимается всегда; новое - в
  [сегодня - 12 месяцев, сегодня], иначе 400 `VALIDATION_ERROR`. Смена даты запускает тот же пересчёт уровней:
  перенос раньше повышает, перенос позже никого не понижает до пересмотра.
- `clientsCount` уровня: счета с этим `levelId`, у первого уровня - клиенты с покупками без счёта или без уровня.
- Сохранение публикует `loyalty.bonus-program-updated` с аудитом `BONUS_PROGRAM_UPDATED` (поля программы и уровни,
  как изменения).

## 3. Покупки и начисление

### Расчёт покупки

`LoyaltyFacade.syncPurchase(tx, { bookingId } | { orderId })` - одна идемпотентная функция: читает текущее состояние
визита или продажи и приводит к нему покупку и журнал. Её вызывает только подписчик событий (ниже): код записи,
оплаты и продажи её не знает.

- **Визит** (`source = BOOKING`): активен, если статус `COMPLETED` и у записи есть клиент. Суммы - из заказа визита:
  `servicesAmount` - строки услуг (`SERVICE`, `BUNDLE`, `CUSTOM`) по цене со всеми скидками, `productsAmount` -
  проданные товары визита за вычетом возвратов.
- **Продажа** (`source = ORDER`, заказ без записи): активна, если заказ не аннулирован, у него есть клиент и
  проведённые строки. `servicesAmount` += строки `CERTIFICATE` (номинал) минус `refundAmount` строк `VOID` этих
  сертификатов: покупка сертификата даёт бонусы покупателю по проценту услуг, а возврат денег за сертификат снимает
  их по правилу «сколько есть». Аннулирование без возврата бонусы не трогает: деньги остались у салона. Сертификат и
  абонемент - предоплата услуг. Подписчик пересчёта слушает и `loyalty.certificate-voided` (заказ продажи
  сертификата).
- `nonMoneyAmount` = нетто записей `CERTIFICATE` и `BONUS` заказа (оплаты минус возвраты, без аннулированных).
  Наличные и карта не читаются вовсе.
- `spendAmount` = max(0, услуги + товары - nonMoney); у неактивной покупки 0.
- **Снимок правила** пишется при первой активации и потом не меняется: уровень клиента на этот момент, его тип и
  проценты. Программа выключена - `servicesPercent = null`: за эту покупку бонусов не будет никогда. Уровень со
  скидкой - `rewardType = DISCOUNT`, бонусов тоже нет.
- **Сколько положено**: `bonusTarget = roundHalfUp((услуги × servicesPercent + товары × productsPercent) / 100 ×
  доля денег)`, где доля денег = `spendAmount / (услуги + товары)` (0 при нулевой сумме). Часть, закрытая
  сертификатом или бонусами, вычитается пропорционально из услуг и товаров. Округляется итог, а не строки.
  Неактивная покупка - 0.
- **Разница** `delta = bonusTarget - (начислено строками EARN этой покупки + bonusForgiven)`:
  - `delta > 0`: сначала гасится `bonusForgiven` (уменьшается на `min(delta, bonusForgiven)`), остаток - строка EARN
    `+`.
  - `delta < 0`: строка EARN на `-min(|delta|, balance)`, `requestedAmount = delta`, не снятое добавляется к
    `bonusForgiven`.
  Строка EARN: `purchaseId`, `locationId`, `bookingId`/`orderId`, `occurredAt` = момент изменения (у первой -
  `occurredAt` покупки).
- **Клиент сменился** (визит или продажа перевесили на другого клиента): у прежнего покупка становится неактивной со
  снятием, у нового создаётся своя. Технически одна строка `LoyaltyPurchase` на визит или продажу: функция снимает
  бонусы со старого счёта и переписывает `clientId`, снимок правила берётся заново.
- **После расчёта** в той же транзакции: `lastActivityOn` счёта = дата последней активной покупки, проверка
  повышения уровня (раздел 4), награды за первый визит и рекомендацию (раздел 6).

Пример: маникюр 47,50 (уровень «Базовый», 5% / 3%), крем 30,00, сертификатом 40,00. Сумма 77,50, деньгами 37,50,
доля 0,4839. Бонусов: (47,50 × 5% + 30 × 3%) × 0,4839 = 1,58 → 2. В порог уровня идёт 37,50.

### Пересчёт: подписчик событий домена (решение 2026-12-04, пересмотрено после перехода на события)

Изменить визит или продажу можно десятком путей: завершение (вручную, оплатой, кроном), отмена, удаление, смена
клиента, оплаты и их отмена, товары визита, возвраты, продажа и её аннулирование. Все они уже публикуют события в
транзакции изменения (outbox), поэтому покупки пересчитывает подписчик, а не задача по следам `updatedAt`.

`BonusEventsSubscriber` - `@DomainEventSubscriber('loyalty-bonuses.events')`:

| События | Что пересчитать |
|---|---|
| `booking.completed`, `booking.status-changed`, `booking.cancelled`, `booking.restored`, `booking.deleted`, `booking.updated` (клиент, услуги, цены) | `syncPurchase({ bookingId })` |
| `order.created`, `order.updated`, `order.deleted`, `order.voided`, `order.items-confirmed`, `order.items-returned` | `syncPurchase({ orderId })`: заказ визита ведёт к его записи |
| `payment.recorded`, `payment.replaced`, `payment.voided`, `payment.refunded` | `syncPurchase({ orderId })`: части сертификатом и бонусами |
| `loyalty.certificate-voided` | `syncPurchase({ orderId })` заказа продажи сертификата: возврат денег снимает бонусы |
| `loyalty.bonus-program-updated` (свой) | пересчёт уровней (раздел 4) |

- **Повтор и порядок.** Доставка не меньше одного раза и без порядка. `syncPurchase` приводит покупку к текущему
  состоянию визита или продажи, а не прибавляет: повтор и обратный порядок дают тот же итог. Отметка
  `DomainEventInbox` для пересчёта не нужна.
- **Гонка.** Два события одного визита у двух воркеров: `syncPurchase` берёт `pg_advisory_xact_lock` по визиту или
  продаже, затем блокировку бонусного счёта (порядок блокировок как в оплате).
- **Ошибка** пробрасывается: pg-boss повторяет событие. Последняя неудача - «Событие потеряно» (лог, метрика
  `klendo_domain_events_lost_total`, правило Grafana); исправленный баг закрывается повтором события. Ночной сверки
  и `LoyaltySyncState` нет.
- **Новый путь изменения** визита или продажи обязан публиковать событие (правило проекта). Тест: каждый путь из
  списка выше публикует одно из событий таблицы.

Следствия:
- Бонусы и уровень появляются через доли секунды после коммита (relay по `LISTEN`), а не в том же ответе. Кабинет
  после завершения визита не ждёт начисления.
- Ошибка начисления не откатывает ни оплату, ни запись. `syncPurchase` не проверяет права и учёт оплат.

### Окно возврата: сколько бонусов снимем

Существующий `POST locations/:locationId/orders/:orderId/returns/preview` получает в ответе:

```ts
bonus: {
  remove: number;       // насколько уменьшится начисление за покупку
  removable: number;    // min(remove, balance): сколько снимем на самом деле
} | null                // null - у покупки нет начисленных бонусов
```

Кабинет показывает строку при `remove > 0`: «Снимем 10 бонусов» или «Снимем 4 бонуса из 10: остальные уже
потрачены» (макет 04, «Возврат товара / Бонусы уже потрачены»).

## 4. Уровни

- **Текущий уровень** клиента: `levelId` счёта; нет счёта или `levelId = null` - первый уровень программы.
- **Сумма за 12 месяцев** (`spend12m`): Σ `spendAmount` активных покупок клиента с `occurredAt` в (сегодня - 12
  месяцев, сегодня], даты в поясе бренда. Начало окна не раньше `countPurchasesFrom`; то же ограничение у
  `keepRemaining` и пересмотра.
- **Повышение** - в `syncPurchase` после расчёта: уровень с наибольшим порогом ≤ `spend12m`. Выше текущего - счёт
  получает его, `levelReachedOn = сегодня`, `levelReviewOn = сегодня + 12 месяцев` (`addMonths`), уведомление
  `LEVEL_UP`.
- **Откат ошибки**: покупка стала неактивной, а текущий уровень получен в её день или позже, - уровень пересчитывается
  по `spend12m` без неё (вниз до того, на что хватает суммы), даты не меняются. Ошибочно завершённый визит не
  оставляет клиенту чужой уровень.
- **Пересмотр** - ежедневная задача (раздел 9) для счетов с `levelReviewOn ≤ сегодня`: уровень по `spend12m` на этот
  день. Не ниже первого. Получен уровень выше первого (тот же или другой) - `levelReachedOn = сегодня`,
  `levelReviewOn = сегодня + 12 месяцев`. Первый уровень - `levelId = null`, даты `null`: первый уровень не кончается.
  Понижение уведомлений не шлёт, повышение на пересмотре шлёт `LEVEL_UP`.
- **Сколько осталось для продления** (`keepRemaining`): порог текущего уровня минус Σ `spendAmount` активных
  покупок с `occurredAt` в (`levelReviewOn` - 12 месяцев, сегодня]; не меньше 0. Это сумма, которая будет в окне в
  день пересмотра, если клиент больше ничего не купит.
- **«Уровень скоро закончится»**: за 14 дней до `levelReviewOn`, если `keepRemaining > 0`, одно на дату пересмотра
  (`levelNoticeFor`).
- **Пересчёт после сохранения программы и при включении** - подписчик `loyalty.bonus-program-updated`, пакетами по
  100 счетов, каждый пакет в своей транзакции (повтор события безопасен: уровень по сумме не выше текущего ничего не
  меняет): клиенты с покупками
  за 12 месяцев, у которых уровень по сумме выше текущего, повышаются (`LEVEL_UP` только при правке порогов, при
  включении - без уведомлений); счета с удалённым уровнем получают уровень по сумме. Понижения нет.
- Программа выключена - уровни не меняются, скидка уровня и проценты не действуют.

## 5. Скидка уровня в ядре цен

Скидка уровня - это та же «скидка клиента» (`CLIENT_DISCOUNT`), только с другим источником (решение 2026-12-04).
Нового вида слоя, режима выбора и причины в аналитике нет: ядро цен, раскладка, ручной выбор и отчёты не меняются.

- `PricingContextService.build` считает `QuoteClient.servicesDiscountBp` и `productsDiscountBp` как бо́льшее из
  личной скидки клиента и скидки его уровня, отдельно для услуг и товаров. Уровень берётся через
  `LoyaltyFacade.levelDiscountFor(brandId, clientId)`: программа включена, `rewardType = DISCOUNT`, процент > 0.
  Клиента находит тот же `findClient` (по `clientId` или по телефону), поэтому скидка уровня видна в онлайн-записи по
  введённому номеру, как личная скидка.
- `QuoteClient` += `servicesDiscountSource`, `productsDiscountSource`: `'PERSONAL' | 'LEVEL'` (при равенстве -
  `PERSONAL`) и `levelName`. По источнику кандидат `CLIENT_DISCOUNT` получает заголовки: личная - как сейчас
  («Скидка клиента» / «Ваша скидка»), уровень - кабинет «Уровень «VIP»», клиенту «Скидка уровня «VIP»». Заголовок
  сохраняется в слое записи, как сейчас.
- Выбор - одна самая выгодная скидка из личной или уровня, акций и промокода. Промокод, проигравший уровню, получает
  `BETTER_APPLIED` («Применена более выгодная скидка»).
- Цена фиксируется в записи при создании, как все слои. Уровень, полученный после создания записи, цену не меняет;
  пересчёт при переносе (этап 5 цен) берёт текущий уровень.
- Аналитика скидок (этап 8 цен) и статистика скидок в карточке клиента показывают личную скидку и скидку уровня одной
  строкой «Скидка клиента».

## 6. Оплата бонусами

Сертификат и бонусы - один механизм «оплата со счёта лояльности» (решение 2026-12-04). Код этапа 1 обобщается:
части оплаты со счёта (`accountParts`: тип счёта, `accountId`, сумма) проходят одни и те же блокировка, проверки,
запись `REDEEM`, замена, отмена, возврат и уведомления; различаются только правила проверки по типу счёта (у
сертификата - срок, филиалы, на что тратить; у бонусов - программа, клиент, лимит). Абонементы этапа 3 встанут сюда
же. API для кабинета остаётся раздельным: `certificates` и `bonus`.

### Ввод

`PaymentDetailsDto` (и наследники, как сертификаты в этапе 1) += `bonus?: number | null` - сколько бонусов списать,
целое ≥ 1. Счёт - бонусный счёт клиента заказа.

- `remainder = due + активные возвраты - Σ certificates - bonus`. Дальше - как в этапе 1: `remainder > 0` требует
  `method`, `= 0` запрещает его, `< 0` - 409 `CERTIFICATE_AMOUNT_EXCEEDS_DUE` (текст общий: «Сертификаты и бонусы
  больше суммы к оплате»).
- `bonus` входит в hash намерения; `expectedAmount` с `bonus` - 400 `PAYMENT_SPLIT_INVALID`.
- Учёт оплат выключен - оплата с `bonus` проходит, как с сертификатами: пишутся только записи по счетам. Окно в этом
  случае - «Списать сертификат или бонусы».

### Проверки (под блокировкой счёта, после отмены прежней оплаты заказа)

| Проверка | Ошибка | `responseValue` |
|---|---|---|
| Программа включена | 409 `BONUS_PROGRAM_DISABLED` | - |
| У заказа есть клиент | 409 `BONUS_NO_CLIENT` | - |
| `bonus ≤ balance` | 409 `BONUS_BALANCE_EXCEEDED` | `{ balance }` |
| `bonus ≤ floor(base × maxPaymentPercent / 100)` | 409 `BONUS_LIMIT_EXCEEDED` | `{ maxAmount }` |

`base` - сумма к оплате без строк `CERTIFICATE` (сертификат бонусами не покупают). Пример: 77,50 × 30% = 23,25 →
списать можно 23.

### Запись

- Одна запись `Payment` `BONUS` (`accountId` - бонусный счёт, `amount` - число бонусов) в той же операции. На счёт -
  `REDEEM` (`-bonus`). Порядок частей в ответах: сертификаты, бонусы, наличные, карта.
- Замена, аннулирование и отмена за 10 минут - `REDEEM_REVERSAL` (`+bonus`).
- Возврат: `RefundInputDto.method = 'BONUS'` с `accountId` - строка `REFUND` (`+amount`, целое), не больше того, что
  бонусы принесли заказу (`PAYMENT_REFUND_EXCEEDS_PAID`). Возврат товара, оплаченного бонусами, кабинет по умолчанию
  делит как сертификат: бонусная часть - на бонусы.
- Уведомлений об оплате бонусами нет.
- `PaymentPartDto.accountId` заполнен; `PaymentSummaryDto` += `bonusAmount` (нетто). `paidAmount` включает бонусы.
  Отчёты по деньгам по-прежнему берут только `CASH | CARD`.

### Что показать в окне оплаты

`GET locations/:locationId/loyalty/bonus-payment?bookingId=&orderId=` - право как у оплаты (`Write(ORDER)` или
`Write(BOOKING)`/`Write(BOOKING_OWN)`).

```ts
BonusPaymentInfoDto {
  available: boolean;
  reason: 'PROGRAM_DISABLED' | 'NO_CLIENT' | 'NO_BALANCE' | null;
  balance: number;
  maxAmount: number;          // min(balance, floor(base × maxPaymentPercent / 100)) без учёта сертификатов
  maxPaymentPercent: number;
}
```

Кабинет подставляет `min(maxAmount, сумма к оплате - сертификаты)` и пересчитывает при изменении сертификатов (решение
8: строка бонусов сразу заполнена максимумом).

## 7. Награды и «Кто порекомендовал»

### За первый визит (`WELCOME`)

`syncPurchase` визита, ставшего активным: программа включена, `welcomeBonus > 0`, у клиента нет других завершённых
визитов в бренде (по записям, а не по покупкам), нетто `WELCOME` счёта = 0 - строка `WELCOME` `+welcomeBonus` с
`purchaseId`. Визит перестал быть завершённым - снятие `WELCOME` этой покупки по правилу «сколько есть».

### Дня рождения в бонусах нет

Подарок имениннику - акция «Именинникам» модуля цен (скидка в окне ± N дней от даты), поздравление - сценарий модуля
«Рассылки и удержание» (решение 2026-12-04).

### За рекомендацию (`REFERRAL`)

- `Client.referredById` - клиент того же бренда, не сам клиент. Задаётся только при `acquisitionSource = REFERRAL`;
  другой источник очищает поле. Иначе 400 `REFERRAL_INVALID` с `{ reason: 'SELF' | 'OTHER_BRAND' | 'SOURCE' }`.
- `CreateClientDto`, `UpdateClientDto` += `referredById?: string | null`. Создание записи с новым клиентом (окно
  записи, «Откуда запись») += `referredById` рядом с `trafficSource`: `recordAcquisition` записывает его клиенту
  вместе с источником, по тем же правилам (только первому визиту, не импортированному клиенту).
- При установке или смене рекомендателя: `referredAt = now`, `referralRewardState = PENDING`, если у клиента нет
  завершённых визитов, иначе `NOT_NEW` (макет: «Клиент уже был в салоне: награды за рекомендацию не будет»). Награда
  уже начислена (`GRANTED`) - смена рекомендателя её не переносит, состояние остаётся.
- Первый завершённый визит клиента с `PENDING` (та же проверка, что у `WELCOME`): программа выключена или
  `referralBonus = 0` - `PROGRAM_OFF`; у рекомендателя в этом календарном месяце (пояс бренда) уже
  `referralMonthlyLimit` наград - `LIMIT_REACHED`; иначе строка `REFERRAL` `+referralBonus` на счёт рекомендателя
  (`referredClientId`, `purchaseId`) и `GRANTED`, рекомендателю - уведомление `BONUS_REFERRAL`. Визит перестал быть
  завершённым - снятие по правилу «сколько есть», состояние снова `PENDING`.
- Поля рекомендателя в онлайн-записи нет: номер, введённый клиентом, часто не найдётся (план 6.5).
- `ClientResponseDto` += `referredBy: { id, firstName, lastName, phone } | null`,
  `referralReward: { state: ReferralRewardState; amount: number | null } | null`. `amount` - из программы для
  `PENDING`, из строки для `GRANTED`.
- Аудит клиента: поле «Кто порекомендовал» в `CLIENT_AUDIT_FIELDS`.
- Подсказка в форме: `PENDING` - «Мария получит 100 бонусов после первого визита клиента», `NOT_NEW` - «Клиент уже был
  в салоне: награды за рекомендацию не будет». Программа выключена или награда 0 - подсказки нет.

## 8. Ручное начисление и списание

`POST brands/:brandId/loyalty/bonus-adjustments` - `Write(LOYALTY_MANAGE)`.

```ts
BonusAdjustmentDto {
  clientIds: string[];          // 1-500, клиенты бренда
  kind: 'GRANT' | 'DEDUCT';
  amount: number;               // 1-100000
  reason: string;               // 1-500, клиент не видит
  notify: boolean;              // GRANT: SMS клиенту (BONUS_EARNED), минуя переключатель; DEDUCT: false
  locationId: string;           // филиал администратора: от него уходит SMS
  idempotencyKey: string;
}
BonusAdjustmentResultDto {
  items: { clientId: string; amount: number; balance: number }[];  // amount - сколько снято на самом деле у DEDUCT
  smsQueued: number;
  smsSkipped: number;           // нет SMS-сервиса, нет телефона
}
```

- Программа выключена - 409 `BONUS_PROGRAM_DISABLED`. Счета создаются при необходимости. Каждый клиент - своя
  блокировка и своя строка (`GRANT` или `DEDUCT` с `requestedAmount`, если снято меньше), одна транзакция на запрос.
- `DEDUCT` снимает `min(amount, balance)`: списать больше остатка нельзя, ошибки нет.
- На каждый счёт - событие `loyalty.bonuses-adjusted` с аудитом `BONUS_ADJUSTED`. Повтор ключа - первый результат.
- Кабинет показывает число SMS до отправки: «3 SMS за счёт салона» (макет 03).

## 9. Сгорание и ежедневные задачи

`BonusDailyService` - `@ExclusiveCron(EVERY_HOUR)`, как задача сертификатов: бренды с включённой программой, у которых
в поясе бренда наступил нужный час; счета пакетами по 100, каждый под своей блокировкой, ошибка счёта логируется и
пропускается. Пропущенный час догоняется: условия - «наступило», а не «ровно сегодня».

| Час (пояс бренда) | Что |
|---|---|
| 03:00 | Сгорание без визитов (ниже). Пересмотр уровней |
| 12:00 | `BONUS_EXPIRING`, `LEVEL_EXPIRING` |

- **Без визитов**: `burnOn = max(lastActivityOn, день enabledAt, день создания счёта) + expiryDays`. Наступил и
  `balance > 0` - `EXPIRE` на весь остаток, `reason` = «Не было визитов {expiryDays} дней».
  `expiryDays = null` - не сгорают. Активность - любая активная покупка (визит или продажа).
- **Предупреждение**: за 14 дней до `burnOn`, `balance > 0`, одно на дату (`expiringNoticeFor`).
- Системный автор строк - «Автоматически», как у сертификатов. Сгорание публикует `loyalty.bonuses-expired` с аудитом
  `BONUS_EXPIRED`; предупреждения - `loyalty.bonuses-expiring` и `loyalty.level-expiring` в транзакции, которая ставит
  `expiringNoticeFor` и `levelNoticeFor` (раздел 16).

## 10. Кабинет

### Вкладка «Бонусы»

Контроллер `brands/:brandId/loyalty/bonuses`.

| Метод | Путь | Тело / query | Ответ | Право |
|---|---|---|---|---|
| GET | `/summary` | `DashboardRangeDto` без сравнения | `BonusSummaryDto` | `Read(LOYALTY)` |
| GET | `/accounts` | `BonusAccountSearchDto` | `PaginationResponseDto` с `BonusAccountListItemDto[]` | `Read(LOYALTY)` |
| GET | `/accounts/export` | как список, без пагинации | xlsx | `Read(LOYALTY)` |

```ts
BonusSummaryDto {                       // 4 карточки
  outstanding: { amount: number; clients: number };  // сейчас: Σ balance > 0
  earned: number;                       // EARN + WELCOME + REFERRAL + GRANT нетто в периоде
  spent: { amount: number; payments: number };       // REDEEM - REDEEM_REVERSAL - REFUND в периоде
  expired: { amount: number; clients: number };      // EXPIRE в периоде
}
BonusAccountSearchDto extends PaginationRequestDto {
  search?: string;                      // имя или телефон
  levelId?: string;
  balance?: 'POSITIVE' | 'EXPIRING' | 'ZERO';        // EXPIRING - burnOn в ближайшие 14 дней
  orderBy?: 'balance' | 'burnOn' | 'spend12m' | 'lastActivityOn';   // по умолчанию balance desc
  orderDirection?: 'asc' | 'desc';
}
BonusAccountListItemDto {
  accountId: string;
  client: { id: string; firstName: string; lastName: string; phone: string };
  level: LoyaltyLevelBriefDto;          // { id, name, rewardType, servicesPercent, productsPercent }
  levelReviewOn: string | null;         // «до 14 мар 2027»; null у первого уровня
  balance: number;
  burnOn: string | null;                // когда сгорят без визитов
  expiringSoon: boolean;
  spend12m: string;
  nextLevel: { name: string; remaining: string } | null;   // «до «VIP» 880,00 BYN»
  lastVisit: { day: string; location: { id: string; name: string } } | null;
}
```

Список - бонусные счета бренда (клиент с бонусами, журналом или уровнем выше первого). Excel - те же колонки.

### Клиент

`brands/:brandId/clients/:clientId/bonus`, право `Read(CLIENT)` (как сертификаты клиента):

| Метод | Путь | Ответ |
|---|---|---|
| GET | `/` | `ClientBonusDto` |
| GET | `/entries` | `PaginationResponseDto` с `BonusEntryDto[]` |

```ts
ClientBonusDto {
  programEnabled: boolean;
  balance: number;
  burnOn: string | null;                // «Сгорят 14 января 2027, если клиент не придёт»
  level: LoyaltyLevelBriefDto;
  levelReachedOn: string | null;
  levelReviewOn: string | null;
  keepRemaining: string | null;         // «Для продления осталось 600,00 BYN»; null у первого уровня
  spend12m: string;
  nextLevel: { name: string; threshold: string; remaining: string } | null;
}
BonusEntryDto {
  id: string; kind: LoyaltyEntryKind; amount: number; balanceAfter: number;
  requestedAmount: number | null;       // «Снято 4 из 10»
  occurredAt: Date; createdByName: string; reason: string | null;
  location: { id: string; name: string } | null;
  purchase: {                           // EARN, WELCOME, REFERRAL
    source: LoyaltyPurchaseSource; bookingId: string | null; orderId: string | null;
    occurredAt: Date; titles: string[]; spendAmount: string;
    levelName: string | null; servicesPercent: string | null; productsPercent: string | null;
  } | null;
  referredClient: { id: string; firstName: string; lastName: string } | null;   // REFERRAL
}
```

Блок «Бонусы и уровень» карточки клиента, ящик «Бонусы» вкладки и окно записи берут `ClientBonusDto`. Окно записи
показывает в строке клиента уровень и бонусы, скидка уровня приходит слоем цены.

## 11. Онлайн-запись

- Скидка уровня - в цене по введённому номеру (раздел 5), без кода.
- `PublicLoyaltyMeDto` (по `X-Phone-Token`) += 
  ```ts
  bonus: { balance: number; burnOn: string | null } | null;   // null - программа выключена
  level: { name: string; rewardType: LoyaltyRewardType; servicesPercent: string; productsPercent: string;
           reviewOn: string | null } | null;                   // null - программа выключена или уровень один
  ```
  Форма показывает «У вас 120 бонусов, потратить можно в салоне» и уровень. Тратить онлайн нельзя.
- Виджет (`klendo-widget`) делает то же по этому контракту отдельной задачей.

## 12. Уведомления

Каналы и правила - как у сертификатов (этап 1, раздел 9): email через почту Klendo от имени салона, SMS через
SMS-сервис филиала, ночь и повторы по общим правилам. Уходят только клиенту счёта. Ставит их в очередь подписчик
событий бонусов (раздел 16) в одной транзакции с отметкой `DomainEventInbox`: повтор события не шлёт второй раз.

**Филиал отправки** - филиал последней активной покупки клиента; покупок нет - филиал, где создан первый визит
(`acquisitionBookingId`); нет и его - первый по созданию активный филиал бренда. От него - название салона, пояс,
SMS-сервис, переключатели и тексты, `{link}` - его страница записи (нет опубликованной страницы - пусто).

| Вид | Когда | SMS / email по умолчанию | SMS по умолчанию |
|---|---|---|---|
| `BONUS_EARNED` | EARN, WELCOME с `+`; ручное начисление с `notify` | выкл. / выкл. | `{salon}: вам начислено {amount} бонусов, всего {balance}. Ими можно оплатить визит` |
| `BONUS_REFERRAL` | REFERRAL | выкл. / вкл. | `{salon}: спасибо, что порекомендовали нас {friend}! Вам начислено {amount} бонусов, всего {balance}` |
| `BONUS_EXPIRING` | за 14 дней до сгорания без визитов, 12:00 | выкл. / вкл. | `{salon}: у вас {balance} бонусов. Оплатите ими визит до {date}: {link}` |
| `LEVEL_UP` | повышение уровня | выкл. / вкл. | `{salon}: у вас новый уровень - {level}. Это {reward}` |
| `LEVEL_EXPIRING` | за 14 дней до пересмотра, если `keepRemaining > 0`, 12:00 | выкл. / вкл. | `{salon}: сохраните уровень {level} - {reward}. До {date} осталось набрать {amount}: {link}` |

- Переменные: `{salon}`, `{amount}` (бонусы целым числом или сумма для продления по правилу `formatMoneyShort`),
  `{balance}`, `{date}` (`ДД.ММ.ГГГГ`, как у сертификатов), `{level}`, `{reward}` («скидка 10% на услуги»,
  «5% бонусами»; при разных процентах на услуги и товары - процент услуг), `{friend}` (имя нового клиента, без
  фамилии), `{link}`.
- `BONUS_EARNED` за одну покупку уходит один раз: `loyalty.bonuses-earned` публикуется при первом `+` покупки и
  ставит `earnedEventAt`; пересчёт той же покупки его не повторяет.
- Ручное начисление с `notify` отправляет SMS без учёта `smsBonusEarned`, письмо не отправляет.
- Настройки в «Уведомлениях»: группа «Бонусы и уровни» с теми же переключателями и текстами, что у сертификатов.
  Карточка «Уведомления клиенту» на вкладке ведёт туда.

### Охват

Управляющий должен видеть, что без SMS уведомления дойдут не до всех. `GET brands/:brandId/loyalty/bonuses/reach` -
`Read(LOYALTY)`:

```ts
BonusReachDto {
  clients: number;        // клиенты бренда с активными покупками за 12 месяцев
  withEmail: number;      // из них с email
  locations: number;      // активные филиалы бренда
  smsLocations: number;   // филиалы с подключённым SMS-сервисом и хотя бы одним включённым SMS о бонусах и уровнях
}
```

Кабинет показывает:
- карточка «Уведомления клиенту» на вкладке: «Email есть у 120 из 521 клиента (23%)»; при `smsLocations = 0` -
  предупреждение «SMS о бонусах выключены во всех филиалах. Без них о бонусах узнают только 23% клиентов: у остальных
  нет email»; при `0 < smsLocations < locations` - «SMS о бонусах включены в 1 из 3 филиалов»;
- диалог «Награды»: под рекомендацией «Он получит письмо или SMS о награде: сейчас письма получат 23% клиентов, SMS
  выключены»;
- «Уведомления», группа «Бонусы и уровни»: та же строка охвата (без `Read(LOYALTY)` - не показывается).

`clients = 0` - строки охвата нет.

## 13. Аналитика и выручка

- **Выручка** (`REVENUE_TOTAL`, `REVENUE_COMPLETED`, `REVENUE_SERIES`): вычитаются оплаты бонусами нетто по
  `occurredAt` оплаты, как погашения сертификатом (решение 11: бонусы не выручка). Те же исключения при фильтре по
  мастеру, услуге и категории. `REVENUE_BY_SALE_TYPE`, средний чек, зарплата не меняются.
- **Блок «Бонусы» в «Аналитике» филиала**: `GET locations/:locationId/analytics/bonuses` - `DashboardRangeDto`,
  `Read(ANALYTICS_LOCATION)`:
  ```ts
  BonusAnalyticsDto {
    period: { from: string; to: string };
    earned: number;                      // EARN нетто по покупкам этого филиала
    spent: { amount: number; payments: number };   // оплачено бонусами в этом филиале («Оплачено бонусами»)
  }
  ```
- Аналитика скидок: скидка уровня входит в строку «Скидка клиента» (раздел 5).

## 14. Права

Новых claims нет:

| Действие | Право |
|---|---|
| Программа, сводка, список, Excel, охват | `Read(LOYALTY)` |
| Сохранить программу | `Write(LOYALTY_SETTINGS)` |
| Ручное начисление и списание | `Write(LOYALTY_MANAGE)` |
| Бонусы и журнал клиента | `Read(CLIENT)` |
| «Кто порекомендовал» | `Write(CLIENT)`, в записи - права записи |
| Оплата бонусами, `bonus-payment` | права оплаты визита или продажи |
| Блок аналитики | `Read(ANALYTICS_LOCATION)` |

`frontend-permissions.json`: описания `loyalty.settings` и `loyalty.manage` дополняются бонусами.

## 15. Коды ошибок

| Код | HTTP | Текст |
|---|---|---|
| `BONUS_PROGRAM_DISABLED` | 409 | Бонусная программа выключена |
| `BONUS_NO_CLIENT` | 409 | Бонусами платит только клиент. Выберите клиента |
| `BONUS_BALANCE_EXCEEDED` | 409 | У клиента {balance} бонусов |
| `BONUS_LIMIT_EXCEEDED` | 409 | Бонусами можно оплатить не больше {maxAmount} |
| `LOYALTY_LEVELS_INVALID` | 400 | По `reason`: «Первый уровень - от 0», «Пороги должны расти», «Названия уровней повторяются» |
| `REFERRAL_INVALID` | 400 | По `reason`: «Клиент не может порекомендовать сам себя», остальные - ошибка кабинета |
| `CERTIFICATE_AMOUNT_EXCEEDS_DUE` | 409 | Текст меняется: «Сертификаты и бонусы больше суммы к оплате» |

## 16. События домена

Бонусы живут на шине событий так же, как сертификаты ([план событий](./staff-notifications-events-plan.md)).

**Модуль.** `src/modules/loyalty-bonuses`: программа, уровни, покупки, ежедневные задачи, уведомления клиенту. Счёт и
журнал пишет `LoyaltyFacade` (модуль `loyalty`), как у сертификатов. Каталог - `loyalty-bonuses/events/bonus.events.ts`,
одна очередь подписчика `loyalty-bonuses.events`.

**Что слушаем** - события визитов, заказов и оплат (раздел 3) и своё `loyalty.bonus-program-updated`. Других модулей
бонусы не вызывают ради реакции, и их никто не вызывает: `bookings`, `orders`, `payments` про бонусы не знают.
Оплата бонусами - исключение по смыслу: это способ оплаты со счёта, он проверяется и пишется синхронно в операции
оплаты, как сертификат (раздел 6).

**Что публикуем** - в транзакции изменения, автор - автор изменения или `SYSTEM`, `subject` - `LOYALTY_ACCOUNT`
(у программы - `BONUS_PROGRAM`):

| Событие | Когда | Данные | Аудит | Кто слушает сейчас |
|---|---|---|---|---|
| `loyalty.bonus-program-updated` | сохранение программы | `{ enabledChanged, levelsChanged, notifyLevelUp }` | `BONUS_PROGRAM_UPDATED` | пересчёт уровней |
| `loyalty.bonuses-earned` | первый `+` покупки (EARN или WELCOME) | `{ accountId, purchaseId, amount, balance }` | нет | `BONUS_EARNED` |
| `loyalty.referral-rewarded` | строка REFERRAL | `{ accountId, referredClientId, amount, balance }` | нет | `BONUS_REFERRAL` |
| `loyalty.bonuses-adjusted` | ручное начисление или списание | `{ accountId, kind, amount, balance, notify }` | `BONUS_ADJUSTED` | SMS `BONUS_EARNED` при `notify` |
| `loyalty.level-changed` | повышение, откат ошибки, пересмотр, пересчёт после программы | `{ accountId, fromLevelId, toLevelId, reason, notify }` | нет | `LEVEL_UP` при `notify` |
| `loyalty.bonuses-expiring` | 12:00, за 14 дней до сгорания, с отметкой `expiringNoticeFor` | `{ accountId, balance, burnOn }` | нет | `BONUS_EXPIRING` |
| `loyalty.level-expiring` | 12:00, за 14 дней до пересмотра, с отметкой `levelNoticeFor` | `{ accountId, levelId, reviewOn, keepRemaining }` | нет | `LEVEL_EXPIRING` |
| `loyalty.bonuses-expired` | сгорание без визитов | `{ accountId, amount }` | `BONUS_EXPIRED` | никто |

- `reason` уровня: `PURCHASE`, `ROLLBACK`, `REVIEW`, `PROGRAM`. `notify` = повышение и не включение программы
  (раздел 4). Деньги и даты в данных - строки, бонусы - целые.
- Начисление за каждую покупку (EARN со знаком) событием не публикуется: это проекция визита и продажи, их события
  уже есть. Будущие подписчики (рассылки, Telegram, вебхуки) берут факты из таблицы выше.
- Аудит только через часть `audit` публикации. «Кто порекомендовал» пишется в журнал событием клиента
  `client.updated` (поле в `CLIENT_AUDIT_FIELDS`).

**Уведомления сотрудникам.** В этапе 2 новых нет (решение 2026-12-04): факты бонусов касаются одного клиента, сотруднику
в колокольчике нечего с ними делать. Тема `CERTIFICATES` и уведомление «Сертификаты истекают» этапа 1 не меняются.
Если понадобится (например, «Клиент получил уровень VIP» для мастеров), это новое определение на существующее
событие `loyalty.level-changed`, без правок в бонусах.

## 17. Порядок работ

| # | Что | Где |
|---|---|---|
| 1 | Миграция, скрипт покупок, программа и уровни (CRUD, пересчёт уровней), права, коды | crm-core |
| 2 | `syncPurchase` и подписчик событий визитов, заказов и оплат: расчёт, разница, прощение, награды за первый визит и рекомендацию, повышение и откат уровня | crm-core |
| 3 | Скидка уровня как источник «скидки клиента» в контексте цен, заголовки | crm-core |
| 4 | Способ `BONUS`: обобщение оплаты со счёта лояльности, ввод, проверки, замена, отмена, возврат, `bonus-payment`, `returns/preview` | crm-core |
| 5 | Ежедневные задачи, ручные операции, события раздела 16 с аудитом, уведомления клиенту подписчиком (с наградой за рекомендацию), охват | crm-core |
| 6 | Вкладка, клиент, онлайн (`loyalty/me`), аналитика и выручка | crm-core |
| 7 | Вкладка «Бонусы»: программа, диалоги, список, ящик счёта, ручное начисление, выключенная программа | crm-frontend |
| 8 | Окно оплаты (бонусы), возврат товара, окно записи (уровень, рекомендация), форма и карточка клиента | crm-frontend |
| 9 | Онлайн-запись: бонусы и уровень, уведомления в «Уведомлениях», блок аналитики | crm-frontend |
| 10 | Тесты: пересчёт покупки по всем путям, подписчик (повтор события, обратный порядок, гонка двух событий одного визита), каждый путь изменения визита и продажи публикует событие, уведомление не уходит дважды при повторе, прощение и его погашение, гонка двух оплат, пересмотр уровня, откат ошибки, лимит рекомендаций | оба |

Шаги 1-6 и 7-9 идут параллельно после согласования контракта: кабинет работает по этому файлу и OpenAPI.
