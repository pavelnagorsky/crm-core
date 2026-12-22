# План рефакторинга crm-core: операции синхронно, реакции через события

Статус: проект на утверждение, 2026-12-05. Основа: пять аудитов (bookings, orders/stock/payments, pricing/loyalty/clients,
infra, payroll) и сверка с кодом. Метки: **[V]** - проверено по коду при сведении, **[R]** - взято из отчёта, по коду
не перепроверялось (только размеры файлов и оценки строк). Пути без префикса - от `src/modules/`.

## 0. Кратко

- Правило из `CLAUDE.md` («Operations and reactions») сейчас нарушено в 18 местах: bookings, orders и loyalty сами
  пишут комиссии мастеров в своей транзакции (`StaffEarningsService`, 10 файлов) и падают на закрытом периоде.
- Зарплата становится одним подписчиком `payroll.earnings`. Он пересчитывает строку источника (позиция визита,
  позиция заказа) из текущего состояния и пишет разницу. Дата строки берётся из одной политики `EarningPlacementPolicy`.
  9 путей записи комиссий сводятся к одному, около 1100 строк уходит.
- Закрытый период ничего не блокирует (решено 2026-12-05, вопросы В1, В2). Любая правка визита и любая денежная
  операция проходит, а поправка комиссии ложится в открытый период с исходной датой и причиной. Закрытый период
  при этом не меняется никогда. Фронт показывает предупреждение с необязательным комментарием для мастера.
- Реакции уходят из путей записи в подписчики: источник клиента (`acquisition`), отмена ожидающих писем, снятие
  визитов с абонемента, уведомления по сертификатам. Окно отмены уведомления клиенту уходит в отложенную задачу:
  6 колонок `Booking.clientNotice*` и минутный крон удаляются.
- Шина: `NOTIFY` триггером на `DomainEvent` вместо опроса раз в секунду, отложенные события (`deliverAt`), dead
  letter, replay, тестовый `RecordingPublisher` и `DomainEventTestBus.drain()` для e2e на реальной БД.
- Найдены и проверены дыры в событиях. Визит, созданный сразу завершённым, не списывает абонемент. Правка без
  «журнальных» полей не публикует ничего. Удаление визита не снимает источник клиента. Подробнее в разделе 5.
- Цены: один `PricingSession` с `QuoteSubject` вместо ручной сборки `priceBook + context.build` примерно в 45 местах
  13 файлов.
- Лояльность: `AccountTypePolicy` убирает копии операций сертификатов и абонементов и готовит место для бонусов:
  тип счёта, бонусная доля как вход `CommissionSourceLine`, подписчик покупок.
- Идемпотентность: один `IdempotentOperation` (advisory lock + поиск) вместо четырёх механизмов и разбора P2002. Плюс
  колонки вместо разбора JSON в `DomainEvent`.
- 10 фаз. Ф0 - дешёвые независимые фиксы, их можно выкатить завтра. Каждая фаза деплоится отдельно, без флагов и
  dual-write: продакшена нет, только stage.

## 1. Принципы

| # | Правило | Зачем |
|---|---|---|
| P1 | Операция, её инварианты и запреты - синхронно, в одной транзакции | Пользователь сразу видит отказ, данные не расходятся |
| P2 | Запрет чужого модуля - read-only запрос к его фасаду | Владелец правила один, запись в чужие таблицы не нужна |
| P3 | Реакции других модулей (зарплата, лояльность, уведомления, аналитика, проекции) - только через outbox-события | Операция не знает о подписчиках, нет циклов модулей |
| P4 | Подписчик синхронизирует текущее состояние: читает источник, считает цель, пишет разницу | Повтор, перестановка и потеря промежуточного события дают тот же результат |
| P5 | Подписчик никогда не запрещает | Ему некому показать ошибку, а брошенное исключение - потерянное событие |
| P6 | Каждый путь, меняющий визит, продажу или оплату, публикует событие. Тест на каждый путь | Пропущенное событие - тихий рассинхрон (уже 3 случая, см. B2, B3) |
| P7 | Публикация не зависит от аудита: событие есть всегда, запись в журнал - если есть что показать | B3 появился из-за этой связки |
| P8 | Подписчик не парсит payload ради состояния: payload тонкий (`id` + `before`/`changed` для уведомлений), состояние читается из источника | Порядок и задержка не важны |
| P9 | Отметка оплаты (нал/карта) ничего не гейтит; зарплата, лояльность, сумма клиента считаются от визита и продажи | `payment-tracking-plan.md` §0 |
| P10 | Дедупликация и идемпотентность - в колонках и уникальных индексах своей таблицы, не в `DomainEvent.data` и не в журналах сообщений | `DomainEvent` чистится через 30 дней |
| P11 | Кроны выбирают пачками (`take`) и обрабатывают последовательно или с ограничением параллельности; ошибка одной строки логируется и не останавливает пачку | Пул 10 соединений, B1 |
| P12 | Без совместимости: переключаем целиком, старые пути удаляем в той же фазе | Продакшена нет |

## 2. Целевая схема

### 2.1 Модули и владение

| Модуль | Владеет (пишет) | Синхронно вызывает | Подписан на |
|---|---|---|---|
| `bookings` | `Booking`, `BookingItem`, блоки календаря визита | `orders.syncForBooking` (продажа визита), `payments` (оплата визита), `calendar`, вето: `PayrollFacade.assertVisitPayUnchanged`, `LoyaltyFacade.assertCodeForBooking`, `pricing.holdLimits`, `payments.paidAmount` | `bookings.abonement-release`: `loyalty.abonement-frozen/-refunded/-client-changed/-voided` |
| `orders` | `Order`, `OrderItem`, `OrderReturn`, `OrderOperation` | `inventory` (движение склада), `loyalty` (выпуск сертификата и абонемента, `voidForSale`), `payments`, `pricing` | - |
| `payments` | `Payment`, `PaymentOperation` | `loyalty` ledger (списание с сертификата, позже бонусы) | - |
| `inventory` | остатки, движения, документы | - | - |
| `loyalty` (ядро) | `LoyaltyAccount`, `LoyaltyEntry`, детали типов | - | `ABONEMENT_EVENTS_QUEUE`: все `BOOKING_STATE_EVENTS` (списание визитов) |
| `loyalty-cabinet` (слияние `loyalty-certificates`, `loyalty-abonements`, `loyalty-abonement-notices`) | операции кабинета через `AccountOperationsService` + политики | ядро `loyalty`, `BookingsFacade.previewAbonementRelease` (только чтение) | - |
| `payroll` | `StaffEarning`, периоды, планы | - | - |
| `payroll-sync` (новый) | ничего своего, пишет через `PayrollFacade.syncSource` | фасады bookings, orders, loyalty (чтение) | `payroll.earnings` |
| `clients` | `Client` (включая проекцию `acquisition*`) | - | `clients.acquisition`: `booking.created/updated/deleted` |
| `client-notifications` | SMS, определения клиентских писем, отложенные уведомления | `notifications.enqueue` | booking-события, `loyalty.certificate-redeemed/-expiring`, `loyalty.abonement-expiring` |
| `staff-notifications` | колокольчик и письма сотрудникам | - | как сейчас |
| `pricing` | правила, снимки, лимиты акций | читает Booking и Order (задокументированное исключение) | - |

Граф импорта после рефакторинга: `PayrollSyncModule -> {Payroll, Bookings, Orders, Loyalty}`. `Orders`,
`loyalty-cabinet` больше не импортируют `PayrollModule`. `Bookings` импортирует `Payroll` только для вето.
`OrderAbonementReleaseService` (ModuleRef + dynamic import) удаляется.

### 2.2 Карта событий

Payload у всех событий тонкий. Подписчики состояния читают источник сами. `locationId` события - филиал источника. У
событий лояльности, касающихся зарплаты, это филиал продажи (`soldLocationId`), иначе нельзя проверить
`PAYROLL_SYNC_PENDING`.

| Событие | Кто публикует (пути) | Подписчики (очередь) | Payload |
|---|---|---|---|
| `booking.created` | публичное и ручное создание (любой статус, в том числе `COMPLETED`) | payroll.earnings, ABONEMENT_EVENTS_QUEUE, clients.acquisition, client-notifications, staff-notifications | `{ bookingId, status }` |
| `booking.updated` | **любая** запись визита без смены времени: поля, цены, перерасчёт, скидка, абонемент, коды, перепривязка клиента, снятие с абонемента, товары-черновики | payroll, ABONEMENT, acquisition (если `changed` содержит `client` или `source`), client-notifications | `{ bookingId, before, changed: ('price'\|'staff'\|'services'\|'client'\|'source'\|'abonement'\|'codes'\|'details'\|'products')[], abonementRelease? }` |
| `booking.rescheduled` | перенос, смена мастера со временем, перенос клиентом | payroll, ABONEMENT, client-notifications (отложенное уведомление), staff-notifications | `{ bookingId, before, previousServicesTotal }` |
| `booking.confirmed` / `.completed` / `.restored` / `.status-changed` | смена статуса, оплата, автозавершение | payroll, ABONEMENT, client-notifications (отмена ожидающих писем), staff-notifications | `{ bookingId, from, to }` (у `restored`/`confirmed` ещё `before`) |
| `booking.cancelled` | отмена | payroll, ABONEMENT, client-notifications | `{ bookingId, before, reason }` |
| `booking.deleted` | удаление | payroll, ABONEMENT, acquisition, client-notifications | `{ bookingId, before }` |
| `booking.paid` | оплата визита | staff-notifications | как сейчас |
| `booking.review-request-due` | крон (пачками) | client-notifications | как сейчас |
| ~~`booking.client-notice-due`~~ | удаляется в Ф4 | - | - |
| `order.items-confirmed` | подтверждение товаров, **мгновенная продажа** (сейчас только `order.created`), товары визита (внутри `confirmBookingProducts`, без отдельного шага вызывающего) | payroll, (этап 2) loyalty.purchases | `{ orderId, orderItemIds }` |
| `order.items-returned` | возврат (одно событие вместо `order.updated` + `order.items-returned`) | payroll, (этап 2) loyalty.purchases | `{ orderId, orderReturnId }` |
| `order.voided` | аннулирование продажи | payroll, (этап 2) loyalty.purchases | `{ orderId }` |
| `order.created` / `.updated` / `.deleted` | черновики | аудит | `{ orderId }` |
| `payment.recorded/replaced/voided/refunded` | журнал оплат | (этап 2) payroll (бонусная доля), loyalty.purchases | `{ orderId, operationId }` |
| `loyalty.certificate-redeemed` | **ledger** (сейчас `payments.facade.ts:196` от имени loyalty) | client-notifications | `{ accountId, amount, paymentOperationId }` |
| `loyalty.certificate-voided` | возврат денег, аннулирование продажи | payroll | `{ accountId, orderId, orderItemId }` |
| `loyalty.abonement-refunded` | возврат абонемента | payroll, bookings.abonement-release | `{ accountId, refundAmount }` |
| `loyalty.abonement-frozen` / `-client-changed` | заморозка, смена клиента | bookings.abonement-release | `{ accountId }` |
| `loyalty.abonement-voided` (**новое**) | `voidForSale` | bookings.abonement-release | `{ accountId, orderId }` |
| `loyalty.certificate-expiring` (**новое**, на счёт) | крон истечения, с отметкой `expiringNoticeFor` | client-notifications | `{ accountId, balance, validUntil }` |
| `loyalty.certificates-expiring` / `abonements-expiring` | сводка | staff-notifications | как сейчас |
| `loyalty.abonement-expiring` | крон | client-notifications | как сейчас, дедуп по колонке |
| `staff-earning.added` | только ручные начисления и корректировки периода | аудит | `staff-earning.reversed` удаляется |
| этап 2: `loyalty.bonuses-earned` и др. | по `loyalty-stage2-api.md` | client-notifications | без изменений |

`BOOKING_STATE_EVENTS` - экспортируемый список всех booking-событий, меняющих визит (`created`, `updated`,
`rescheduled`, `confirmed`, `completed`, `restored`, `status-changed`, `cancelled`, `deleted`). Его используют
подписчики состояния: payroll, абонементы, покупки.

### 2.3 Основные потоки

```
ЗАВЕРШЕНИЕ ВИЗИТА (ручное, оплатой, кроном, создание COMPLETED)
 bookings tx ─┬─ lock booking, slot re-check (если нужно)
              ├─ update Booking/BookingItem
              ├─ orders.syncForBooking(tx, booking)  ── service lines заказа визита (sync)
              ├─ payments.applyLocked (если оплата в запросе)
              └─ publish booking.completed ──► DomainEvent (+ NOTIFY on commit)
 relay ──► pg-boss ─┬─► payroll.earnings      : syncSource(visit + её заказ) -> дельты StaffEarning
                    ├─► ABONEMENT_EVENTS_QUEUE: syncBookingVisits -> LoyaltyEntry VISIT
                    ├─► client-notifications  : отмена ожидающих писем, отзыв позже
                    └─► (этап 2) loyalty.purchases: LoyaltyPurchase -> бонусы, уровни

ПРОДАЖА ТОВАРА / ВОЗВРАТ
 orders tx ─┬─ IdempotentOperation.run(scope, key, hash)
            ├─ lock pricing limits, lock order
            ├─ reprice, inventory.postSale (склад: sync, вето INSUFFICIENT_STOCK или минус - вопрос 3)
            ├─ lines CONFIRMED, totals
            └─ publish order.items-confirmed           (возврат: inventory.reverse(lines), order.items-returned,
 relay ──► payroll.earnings: target = rate * base * (q - returned)/q   payments.refund при возврате денег)
           дата: исходная, если период открыт, иначе сегодня + correctsEarnedOn

СЕРТИФИКАТ / АБОНЕМЕНТ: продажа, погашение, возврат
 продажа  : orders tx -> FixedPriceLineSale<policy> -> loyalty.issue(...)  -> order.items-confirmed -> payroll (LOYALTY_SALE)
 погашение: payments tx -> loyalty ledger.redeem (баланс: sync) -> payment.recorded + loyalty.certificate-redeemed
            -> client-notifications (SMS/email «оплачено сертификатом»)
 визит по абонементу: booking.* -> ABONEMENT_EVENTS_QUEUE (списание, уже асинхронно)
 возврат денег / аннулирование: loyalty tx -> AccountOperations.voidWithRefund(policy) -> loyalty.certificate-voided |
            loyalty.abonement-refunded -> payroll (коррекция) + bookings.abonement-release (снять будущие визиты)
 аннулирование продажи: orders tx -> loyalty.voidForSale (вето: уже использован) -> order.voided + loyalty.abonement-voided

СИНХРОНИЗАЦИЯ ЗАРПЛАТЫ (подписчик payroll.earnings)
 event ─► loader: lines = CommissionSourceLine[] из BookingsFacade/OrdersFacade/LoyaltyFacade (вкл. удалённые визиты)
       ─► tx: pg_advisory_xact_lock(visit|order) ; SELECT periods ... FOR SHARE
       ─► для (lineKey, staffId, type): target(line, planOfLine) - SUM(current) = delta
       ─► delta != 0: place(originalOn, event.occurredAt) -> { earnedOn, correctsEarnedOn }
       ─► insert key = sync:<lineKey>:<staffId>:<eventId> (повтор события = no-op)
 calculate/approve периода: есть не отправленные события или задачи payroll.earnings филиала -> 409 PAYROLL_SYNC_PENDING

УВЕДОМЛЕНИЯ
 booking.created/rescheduled/cancelled (сотрудником, notifyClient) ─► client-notifications: job startAfter = +окно отмены,
       singletonKey = bookingId; при срабатывании читает визит и решает, что слать («было/стало» из payload задачи)
 booking.status-changed/cancelled/deleted/rescheduled ─► client-notifications: отменить ожидающие письма визита
 loyalty.certificate-redeemed/-expiring, abonement-expiring ─► client-notifications (определения писем и SMS здесь)
 внутренние письма (auth, reset, feedback, support, phone alert) ─► notifications.enqueue напрямую (без EventEmitter2)
```

### 2.4 Синхронные запреты (полный список)

| Запрет | Где проверяется | Владелец правила | Ошибка |
|---|---|---|---|
| Слот занят | bookings | calendar | как сейчас |
| У визита есть оплаты (удаление) | bookings | payments (`paidAmount`) | `BOOKING_HAS_PAYMENTS` |
| Лимит акции | bookings, orders | pricing (`holdLimits` под локом) | как сейчас |
| Код сертификата или промокод недействителен | bookings | loyalty, pricing | как сейчас |
| Ничего не оплачено (аннулирование продажи) | orders | payments | как сейчас |
| Сертификат или абонемент уже использован (аннулирование продажи) | orders | loyalty (`voidForSale`) | как сейчас |
| Баланс сертификата (погашение) | payments | loyalty ledger | как сейчас |
| Остаток склада | orders | inventory | `INVENTORY_INSUFFICIENT_STOCK`; остаток никогда не меньше 0, исправление через «Оприходовать и продать» (вопрос 3) |
| Статус до начала визита (`COMPLETED`/`NO_SHOW`) | bookings: create **и PATCH status** | bookings | `BOOKING_STATUS_BEFORE_START` (вопрос 6) |
| Ручное начисление в закрытом периоде | payroll, **внутри своей tx** | payroll | `STAFF_EARNING_DATE_LOCKED` |
| Расчёт или утверждение периода при несинхронизированных событиях | payroll | payroll | 409 `PAYROLL_SYNC_PENDING` |

Никогда не блокируются: возврат товара, возврат денег и аннулирование сертификата или абонемента, коррекция бонусной
доли, продажа задним числом. Их коррекция зарплаты ставится политикой размещения.

## 3. Ключевые решения

### D1. Зарплата - один синхронизирующий подписчик

| Вариант | Минусы |
|---|---|
| a) Как сейчас, синхронно, только ослабить проверки | Нарушает P3; 18 вызовов в 10 файлах; цикл модулей; запрет живёт внутри записи |
| b) Подписчик пишет дельты из payload события («было/стало») | Не сходится при потере, повторе или перестановке; нужен inbox; рост payload |
| **c) Подписчик пересчитывает строку источника из текущего состояния и пишет разницу** | Задержка 0,1-1 с в UI зарплаты (закрывается `PAYROLL_SYNC_PENDING`) |

Выбрано c. Состав:

- `CommissionSourceLine` (`payroll/earnings/interfaces/`): `{ lineKey: 'booking-item:<id>' | 'order-item:<id>', type:
  SERVICE_COMMISSION | PRODUCT_COMMISSION | LOYALTY_SALE_COMMISSION, staffId, active, originalOn, serviceId?, customPrice?,
  chargedPrice?, listPrice?, abonementVisitPrice?, lineTotal?, listLineTotal?, quantity?, returnedQuantity?, price?,
  refundedAmount?, bonusPart?, description, refs }`. `bonusPart` - этап 2, сейчас всегда `undefined`.
- `CommissionTargetCalculator` (чистый): `target(line, plan) -> { staffId, amount, base, ratePercent, planId } | null`.
  Возврат: доля `base * (q - returned) / q`, считается накопительно, поэтому копейки не плывут. Возврат денег за
  сертификат или абонемент: `commission * (price - refunded) / price`. Аннулирование без возврата денег оставляет
  комиссию. Отменённый, удалённый, раззавершённый визит или аннулированная строка дают 0.
- План строки фиксируется `compensationPlanId` первой строки начисления. Новый мастер на строке получает свой план
  на исходную дату. Смена плана задним числом прошлые строки не переписывает: это закрывает B12 и совпадает с
  `loyalty-stage2-api.md` §13 («смена правила прошлые начисления не меняет»).
- `StaffEarningSyncService.syncSource(tx, { locationId, currency, lines }, trigger { eventId, occurredAt, actor })`.
  Advisory lock на визит или заказ, `FOR SHARE` на периоды филиала. Для каждой `(lineKey, staffId, type)` пишется
  `target - SUM(current)`, если разница не 0.
- `PayrollSyncModule` (`payroll-sync/`): подписчик `@DomainEventSubscriber('payroll.earnings')`, загрузчики строк
  через фасады. Визит и его заказ синхронизируются в одной tx. Inbox не нужен: ключ строки содержит `eventId`,
  результат сходится.
- `PAYROLL_SYNC_PENDING`: `calculate` и `approve` проверяют, нет ли в филиале неотправленных `DomainEvent`
  (`dispatchedAt IS NULL`, частичный индекс) и задач `payroll.earnings` в состояниях `created/retry/active`. Если
  есть, ответ 409, фронт показывает «Зарплата ещё пересчитывается. Повторите через пару секунд.». Читается через
  `DomainEventsFacade.pending(queue, locationId)`, payroll не трогает `pgboss.job` (2026-12-06). Задачи, сдавшиеся
  после всех повторов (`<queue>.dead-letter`), не блокируют: `DomainEventsFacade.failed` и плашка на странице периода.
- Ручные начисления, корректировки периода, почасовая оплата и оклад остаются синхронными: это собственные операции
  payroll.

### D2. Политика размещения `EarningPlacementPolicy`

`place(tx, locationId, originalOn, changedAt) -> { earnedOn, correctsEarnedOn }`. Если период `originalOn` открыт,
результат `{ originalOn, null }`. Иначе берётся первый открытый день не раньше локального дня `changedAt`, закрытый
период на сегодня пропускается, как в `payroll-period.service.ts:341-349`. Результат `{ thatDay, originalOn }`.
`changedAt = event.occurredAt`, поэтому повтор даёт ту же дату. Закрытый период - `APPROVED | PAID`
(`LOCKED_PAYROLL_STATUSES`). Approve берёт `FOR UPDATE` на свой период, policy - `FOR SHARE` на пересекающиеся: гонка
B8 закрыта.

Альтернативы: «всегда сегодня» ломает обычную картину открытого месяца. «Всегда исходная дата + переоткрыть период»
меняет утверждённую выплату задним числом.

### D3. Закрытый период: предупреждение вместо запрета (решено 2026-12-05)

Владелец решил: закрытый период не запрещает ни одной правки визита, включая цену, мастера, услуги, статус,
удаление и дату. Причины:

- одно правило с В1: если завершение старого визита даёт начисление сегодня, то отмена, удаление или правка
  дают сегодня поправку;
- запрет правки цены при разрешённом удалении обходился бы удалением и созданием заново;
- ошибки в визитах реальны (отметили «Пришёл» вместо «Не пришёл»), запрет толкал бы к обходам.

Как работает:

- `VisitPayGuard` и `VISIT_PAYROLL_PERIOD_CLOSED` не создаются. Подписчик payroll пишет дельту через
  `EarningPlacementPolicy`, для него любая правка - один случай.
- Строки утверждённого периода не меняются никогда. Поправка - отдельная строка с `changeReason`, `correctsEarnedOn`,
  ссылкой на визит и необязательным `changeNote`.
- Предупреждение: фронт читает `PayrollFacade.closedRangesFor(locationId, days)` (read-only, на основе
  `listLockedRanges`, `payroll-period.service.ts:156`) и перед сохранением показывает «Ноябрь уже закрыт. Мастеру
  Анне −15,00 BYN попадёт в декабрь» с полем «Комментарий для мастера» (необязательное). Сумма показывается
  (решено 2026-12-05): read-only `POST locations/:locationId/payroll/correction-preview` строит `CommissionSourceLine` из
  черновика визита тем же построителем и калькулятором, что подписчик, вычитает начисленное и отдаёт поправку по
  мастерам и период, куда она ляжет. Делается сразу после Ф2 вместе с фронтом Ф2.
- `changeNote` идёт в payload события визита (`payrollNote`), подписчик кладёт его в строку поправки. Причина для
  мастера собирается из `changeReason` и визита: «Поправка за визит 28.11, Ольга К.: изменена цена».

Ниже исходный вариант аудита, он отклонён.

#### (отклонено) `VisitPayGuard`: проверка по полям, а не по пересчитанной комиссии

Аудит payroll предлагал сравнивать ожидаемую комиссию до и после. Выбрано правило по полям: запрет срабатывает,
если визит был `COMPLETED`, старая или новая дата в закрытом периоде и меняется хоть одно из: цена позиции
(`customPrice ?? chargedPrice`), мастер, набор услуг, статус уходит из `COMPLETED`, удаление, дата. Почему:

- предсказуемо: правило совпадает с текстом ошибки («цену, мастера и услуги изменить нельзя»). Сравнение комиссий
  пропускало бы смену цены у мастера с фиксированной ставкой и запрещало бы у мастера с процентом;
- не читает строки начислений, поэтому не зависит от задержки подписчика;
- дешевле: не нужно поднимать план и калькулятор в пути записи визита.

Комментарий, заметки, клиент, источник и оплата остаются доступны. Чтение - `PayrollFacade.closedRangesFor(locationId,
days)` (на основе `listLockedRanges`, `payroll-period.service.ts:156`). Фронт заранее блокирует поля по тем же
диапазонам.

### D4. Ключи и строки начислений

- Дельта-строки сохраняют тип комиссии и получают `changeReason` и `correctsEarnedOn`. `CORRECTION` остаётся
  только для ручных корректировок периода. `floorBase` - простая сумма `FLOOR_TYPES` без фильтра по
  `reversesEarningId` (закрывает B10).
- 12 видов ключей сокращаются до 5: `manual:<uuid>`, `shift:*`, `salary*`, `correction:<resultId>:<uuid>`,
  `sync:<lineKey>:<staffId>:<eventId>`. Ключи `bookingAdjustment` со случайным UUID ни от чего не защищали
  (`staff-earning-writer.service.ts:65`) **[V]**.

### D5. `PricingSession` / `QuoteSubject`

`PricingFacade.open(locationId, mode: 'PREVIEW' | 'STORE', subject: QuoteSubject, tx?) -> PricingSession { quoteServices,
quoteProducts, holdLimits }`.
`QuoteSubject = { kind: 'VISIT'; bookingId?; clientId? | phone?; channel; visitStartAt; promoCode?; choices? } |
{ kind: 'SALE'; orderId; clientId?; at }`.

- `STORE` берёт свежий снимок, переданную tx и блокирует лимиты. `PREVIEW` берёт кешированный снимок и usage акций из
  30-секундного кеша. Это заменяет пару `ReadConsistency` + `tx` + `lockLimits` и 13 необязательных полей
  `pricing-context-request.interface.ts` **[V]**.
- Одна сессия на запрос: окно записи сейчас строит два контекста и две книги (`booking-selection.service.ts:102,250`
  плюс товары через `orders.priceVisitProducts`) **[V]**.
- Скомпилированная `PriceBook` мемоизируется в сессии. Межзапросный LRU по `(locationId, snapshot.version, today)`
  делаем только после замера: компиляция правил на запрос подтверждена (`price-book.ts:117-122`) **[V]**, но её
  стоимость не измерена.
- Хук скидки уровня (этап 2) - одна точка `quoteClient` внутри сессии.

Альтернатива «оставить фасад и спрятать сборку в хелпер» не убирает флаги режима и двойную работу.

### D6. `AccountTypePolicy` для лояльности

```ts
interface AccountTypePolicy {
  type: LoyaltyAccountType;            // CERTIFICATE | ABONEMENT | (этап 2) BONUS
  notFound: ErrorCodeEntry; alreadyUsed: ErrorCodeEntry;
  events: { clientChanged; extended; voided; expired; expiring };
  audit: { ... };
  canRedeem?(account, ctx): boolean;   // BONUS: лимит % и программа включена
  payrollRefundShare?(account, refunded): Decimal;
}
```

- `AccountOperationsService` (`changeClient`, `extend`, `voidWithRefund`, `lockOwned`) - одна реализация вместо
  копий: `certificate-operations.service.ts` (322 строки) и `abonement-operations.service.ts` (632) **[V]**. В копии
  сертификата `lockOwned` не проверяет тип счёта **[R]**.
- Одна джоба истечения с обработчиками по типу, один подписчик уведомлений.
- Ledger: `redeem(type, policy)` вместо `RedeemCertificateInput`. Ошибка `404 CERTIFICATE_NOT_FOUND` для обоих типов
  (`loyalty-ledger.service.ts:112`) уходит в `policy.notFound`.
- Альтернатива - отдельные модули на тип с общей базой наследованием. Отклонено: наследование сервисов Nest хуже
  читается и тестируется, чем политика-данные.

### D7. Outbox relay: `NOTIFY` триггером + `LISTEN`

| Вариант | Задержка | Минусы |
|---|---|---|
| Как сейчас: опрос раз в 1 с (`domain-event-relay.service.ts:44`, `DOMAIN_EVENT_RELAY_INTERVAL_MS = 1_000`) **[V]** | 1-3 с вместе с опросом pg-boss | 86 400 пустых запросов в сутки на воркер, задержка видна в зарплате |
| `pg_notify` из кода `DomainEventPublisher` | ~50 мс | путь вставки мимо publisher не будит relay |
| **Триггер `AFTER INSERT ON "DomainEvent" FOR EACH STATEMENT EXECUTE pg_notify('domain_event','')` + выделенное `pg`-соединение с `LISTEN`, debounce 20 мс, резервный опрос раз в 10 с** | ~50 мс + опрос pg-boss | одно долгоживущее соединение на воркер |
| Публиковать в pg-boss прямо в бизнес-tx (`fromPrisma(tx)` уже есть), outbox только журнал | минимальная | N вставок в `pgboss.job` в каждой бизнес-tx, бизнес-операции падают, пока pg-boss не готов; связывает схему pg-boss с каждой записью |

Выбран триггер. NOTIFY доставляется при commit и сворачивается внутри tx. Резервный опрос закрывает обрыв
соединения. Опрос воркеров pg-boss для очередей доменных событий снижаем до минимального интервала (0,5 с,
параметр опроса воркера в pg-boss 12). Ожидаемая задержка до подписчика - до ~0,6 с.

Вместе с этим:
- `DomainEvent.deliverAt` для отложенных событий: relay передаёт `startAfter` в pg-boss;
- dead-letter очередь на подписчика и метрика её размера;
- CLI `replay(eventId, queue)` через `toMessage(row)`;
- `withSubjectLock(tx, subject)` как стандарт для подписчиков, которым важен порядок (staff-notifications уже так
  делает).

### D8. Колонки идемпотентности и дедупликации вместо JSON `DomainEvent`

| Сейчас | Становится |
|---|---|
| Списание с абонемента ищет ключ в `DomainEvent.data->idempotencyKey` (`abonement-operations.service.ts:531-545`) **[V]**. Без индекса, через 30 дней пропадает | `LoyaltyEntry.idempotencyKey` + `@@unique([accountId, idempotencyKey])` |
| Напоминание об абонементе: дедуп разбором `DomainEvent.data.validUntil` (`abonement-expiry.service.ts:223-244`) **[V]** | `LoyaltyAccount.expiringNoticeFor Date?` (то же поле уже заложено для бонусов в `loyalty-stage2-api.md`) |
| Сертификат: дедуп «есть ли SMS или письмо в журнале» (`certificate-notices.service.ts:168-190`) **[V]** | тот же `expiringNoticeFor` |
| Заказы и оплаты: 4 механизма, два ловят любой P2002 | `IdempotentOperation.run(tx, { scope, key, hash }, fn)`: `AdvisoryLock.xact(tx, scope, locationId, key)`, затем поиск `OrderOperation` по `(locationId, idempotencyKey)`. Найдено и хеш совпал - повтор с сохранённым результатом (включая `payment`/`refund`). Хеш не совпал - 409. Не найдено - `fn` + вставка операции. Исключения не разбираются |
| 12 файлов вручную пишут `pg_advisory_xact_lock` **[V]** | `AdvisoryLock.xact(tx, ...parts)` в `shared/database/transactions` |
| `StaffEarning`: ключи со случайным UUID | `sync:<lineKey>:<staffId>:<eventId>` + `sourceEventId` для поиска |

### D9. Источник клиента (`acquisition`) - проекция

`clients.acquisition` подписан на `booking.created`, `booking.updated` (если `changed` содержит `client` или `source`)
и `booking.deleted`. Для каждого затронутого клиента (`before.clientId` и текущий) вызывается
`recomputeAcquisition(tx, clientId)`: первый неудалённый визит по `createdAt`, импортированные клиенты пропускаются.
Источник визита копируется, только если `acquisitionSourceFromBooking = true`. Источник, заданный сотрудником в
профиле, не трогаем (нужна новая колонка, сейчас это неразличимо).

- Закрывает B4: удаление и перепривязка клиента сейчас оставляют неверный «первый визит».
- Синхронные вызовы `recordAcquisition`, `clearAcquisitionBooking`, `syncAcquisitionSource` из bookings удаляются
  (`booking-reservation.service.ts:248`, `booking-client-link.service.ts:86-119`) **[V]**.
- Альтернатива: оставить синхронно и дописать удаление. Отклонено: это аналитическая проекция (P3), а логика
  «первого визита» должна жить в clients.
- Поведение не меняется: отменённый визит остаётся визитом привлечения, как сейчас.

### D10. Снятие визитов с абонемента - через события

Сейчас снятие идёт в tx loyalty (заморозка, возврат, смена клиента) через `BookingsFacade` и в tx orders при
аннулировании через ModuleRef-хак (`order-abonement-release.service.ts:22-35`) **[V]**. Цель: `bookings` подписан на
`loyalty.abonement-frozen/-refunded/-client-changed/-voided`. Подписчик синхронизирует: снимает абонемент с будущих
позиций, которые он больше не покрывает, переоценивает их и публикует `booking.updated` с `abonementRelease`. Диалог
loyalty показывает список из `previewAbonementRelease` (read-only), посчитанный в той же tx.

Окно в доли секунды, когда будущий визит ещё ссылается на замороженный абонемент, безопасно. Списание идёт только у
`COMPLETED`, а покрытие (`abonement-coverage.service.ts`) учитывает только `ACTIVE` счета. Альтернатива
«синхронно, но через порт, который регистрирует bookings» оставляет запись в чужом модуле внутри операции loyalty.

### D11. Уведомления

- `cancelPendingForBooking` (4 вызова в bookings **[V]**) переходит в подписчик `client-notifications` на
  `status-changed/cancelled/deleted/rescheduled`. Письма ставит этот же модуль, значит он и снимает. Окно
  задержки ~0,6 с соответствует сегодняшнему случаю «письмо уже ушло». Проверка при отправке отклонена: она требует
  зависимости `notifications -> bookings`.
- Окно отмены уведомления клиенту: отложенная задача pg-boss (`startAfter`, `singletonKey = bookingId`). При
  срабатывании задача читает визит и решает, что слать. Удаляются `clientNotice*`, `booking-client-notice.rules`,
  чтения `emailSettings` в create/cancel/reschedule, `sendClientNotices` с хаком `updatedAt`.
- Уведомления по сертификатам и абонементам (определения SMS и писем) переезжают в `client-notifications`. Loyalty
  публикует события.
- `NOTIFICATION_EVENT` через EventEmitter2 (6 файлов **[V]**) заменяется прямым `notifications.enqueue`,
  `EventEmitterModule` удаляется.
- Запросы отзыва остаются кроном, но пачками (`reviewRequestSentAt` остаётся).

### D12. События bookings: имена сохраняем, публикуем всегда

Аудит bookings предлагал свести статусы в `status-changed`. Отклонено: это ломает подписчиков staff и client
notifications без выгоды. Вместо этого вводится `BOOKING_STATE_EVENTS`. `edited()` публикует `booking.updated` при
любой записи и передаёт `changed[]`, а аудит пишет, только если есть видимые поля (P7). Отдельное событие
`order.visit-synced` (предложение аудита orders) отклонено. Строки услуг заказа визита производны от визита, их
триггер - booking-события. Одно событие на один факт.

### D13. Продажа визита и склад остаются синхронными

`orders.syncForBooking(tx, booking)` - одна точка вместо `syncCompletedBooking` / `reverseCompletedBookingServices` /
`removeDraftProductsForBooking` в 9 местах lifecycle/mutation/reschedule/reservation. Это сама продажа визита (P1).
Склад - инвариант (P1), минус - вопрос 3.

### D14. Готовность к бонусам (этап 2)

- `LoyaltyAccount`: поля продажи сейчас `NOT NULL` (`name`, `initialAmount`, `timezone`, `soldLocationId`, `orderId`,
  `orderItemId`, `issuedAt`, `schema.prisma:1458-1478`) **[V]**. Делаем их nullable с CHECK по типу в Ф6, а не на
  этапе 2.
- Ledger типо-независимый (`redeem(type, policy)`).
- Бонусная доля - вход `CommissionSourceLine.bonusPart`, а не отдельный подписчик `payroll.bonus-part`. Подписчик
  `payroll.earnings` на этапе 2 добавляет `payment.*` по заказам с оплатой `BONUS`. `loyalty-stage2-api.md` §13
  правится в Ф2. Бонусная оплата - это списание со счёта, а не отметка нал/карта, поэтому P9 не нарушается.
- Подписчик `loyalty.purchases` на `BOOKING_STATE_EVENTS`, `order.*`, `payment.*` читает источники через фасады
  bookings/orders/payments, а не таблицы.

## 4. Изменения модели данных

| Миграция | Фаза | Изменения | Данные / backfill |
|---|---|---|---|
| M0 `indexes_and_crons` | Ф0 | `CalendarEvent`: частичный `(locationId, endDateTime) WHERE "repeatType"='NONE'` и `(locationId, staffId, endDateTime) WHERE "repeatType"='NONE'`. `Booking`: удалить `@@index([status])`, добавить частичный `(endAt) WHERE status='CONFIRMED' AND "deletedAt" IS NULL`, `(endAt) WHERE status='COMPLETED' AND "reviewRequestSentAt" IS NULL AND "deletedAt" IS NULL`. `LoyaltyEntry(bookingId)`. `LoyaltyAccount(type, status, validUntil)`. `AuditLog`: удалить `[brandId, entityType, entityId]` и `[locationId, entityType, entityId]` (префиксы 4-колоночных). `DomainEvent`: `[dispatchedAt, occurredAt]` заменить частичным `(occurredAt, id) WHERE "dispatchedAt" IS NULL` | нет. Частичные индексы - сырым SQL, как в `20261201150000_phone_verification`, с комментарием в `schema.prisma` |
| M1 `domain_event_bus` | Ф1 | `DomainEvent.deliverAt timestamptz NULL`. Триггер `domain_event_notify` (statement-level) | нет |
| M1b `order_idempotency` | Ф1 | `OrderOperation`: нужные `operationType` для return/sale/payment, `resultRef jsonb` (id созданных сущностей для повтора) | старые `OrderReturn.idempotencyKey` остаются уникальными, новые операции идут через `OrderOperation` |
| M2 `payroll_sync` | Ф2 | `StaffEarning` += `lineKey text`, `correctsEarnedOn date`, `changeReason "EarningChangeReason"` (`VISIT_EDITED, VISIT_CANCELLED, VISIT_REOPENED, VISIT_DELETED, PRODUCT_RETURNED, SALE_VOIDED, LOYALTY_REFUNDED, BONUS_PART_CHANGED`), `sourceEventId text`, `changeNote text` (комментарий менеджера для мастера, необязательный); индекс `(locationId, lineKey, staffId)`; CHECK `lineKey IS NOT NULL` при `source IN ('BOOKING','PRODUCT_SALE','LOYALTY_SALE')`. Удалить `reversesEarningId` (unique + relation `EarningReversal`), `orderReturnItemId` (+индекс), `externalId` (если вопрос 4 = a). ErrorCode += `PAYROLL_SYNC_PENDING` | `lineKey` из `bookingItemId` / `orderItemId`. `CORRECTION` с источником BOOKING/PRODUCT_SALE/LOYALTY_SALE становится типом комиссии строки. `changeReason` по виду ключа: `:reversal` + BOOKING -> `VISIT_CANCELLED`, `:adjustment:` -> `VISIT_EDITED`, PRODUCT_SALE + `orderReturnItemId` -> `PRODUCT_RETURNED`, иначе `SALE_VOIDED`, `:refund` -> `LOYALTY_REFUNDED`. После миграции скрипт сходимости прогоняет `syncSource` в dry-run по всем строкам stage и логирует расхождения target и SUM |
| M3 `loyalty_dedupe` | Ф3a | `LoyaltyEntry.idempotencyKey text` + `@@unique([accountId, idempotencyKey])`. `LoyaltyAccount.expiringNoticeFor date` | `expiringNoticeFor` = `validUntil` для счетов, у которых есть SMS/письмо `*_EXPIRING` или событие `AbonementExpiring` за этот `validUntil` |
| M3b `client_acquisition_projection` | Ф3b | `Client.acquisitionSourceFromBooking boolean NOT NULL DEFAULT false` | `true`, где источник клиента равен источнику его визита привлечения. Потом `recomputeAcquisition` по всем клиентам с визитами (исправляет данные после B4) |
| M4 `drop_client_notice` | Ф4 | `Booking`: удалить `clientNoticeAt`, `clientNoticeType`, `clientNoticeFromStartAt`, `clientNoticeFromTotal`, `@@index([clientNoticeAt])`, enum `ClientNoticeType` | Ожидающие уведомления (`clientNoticeAt > now()`) переводятся в отложенные задачи скриптом миграции, иначе на stage просто теряются (допустимо) |
| M6 `loyalty_account_neutral` | Ф6 | `LoyaltyAccount`: `name`, `initialAmount`, `timezone`, `soldLocationId`, `orderId`, `orderItemId`, `issuedAt` -> nullable. CHECK `type IN ('CERTIFICATE','ABONEMENT') => все заданы` | нет: данные уже удовлетворяют |
| M7 | Ф7 | `InventoryBalance`: `CHECK quantityOnHand >= 0` и `stockValue >= 0` (вопрос 3: остаток никогда не меньше 0) | миграция падает, если есть минус |

## 5. Найденные баги (проверены по коду)

| # | Баг | Где | Серьёзность | Исправление | Фаза |
|---|---|---|---|---|---|
| B1 | Автозавершение без обработки ошибок по визиту и без лимита. Один визит в закрытом периоде (`STAFF_EARNING_DATE_LOCKED`, `staff-earnings.service.ts:915`) или любая ошибка прерывает весь прогон каждые 10 минут, следующие визиты не завершаются. Выборка без `take` и `orderBy`, с полным include | `bookings/services/write/booking-lifecycle.service.ts:183-249` **[V]** | High | Пачка `take 200 orderBy endAt`, try/catch + лог на визит, как в `booking-cron.service.ts:167-186`. После Ф2 payroll уходит из пути | Ф0 |
| B2 | Визит, созданный сразу `COMPLETED` с абонементом, не списывает визит. Публикуется только `booking.created`, подписчик абонементов его не слушает. `booking.rescheduled` он тоже не слушает | `bookings/services/booking-reservation.service.ts:235,269-281`; `loyalty-abonements/subscribers/abonement-booking-events.subscriber.ts:28-35` **[V]** | High | Подписка на `BOOKING_STATE_EVENTS` | Ф0 |
| B3 | `edited()` ничего не публикует, если не изменились поля `BOOKING_AUDIT_FIELDS`, `staffName` или `customPrice`. Перерасчёт (`chargedPrice`), выбор скидки, смена абонемента у позиции, промокод или код сертификата, перепривязка клиента с тем же снимком - без события. У `COMPLETED` визита смена абонемента не доходит до списания | `bookings/services/booking-events.service.ts:96-116`; `audit/fields/booking.fields.ts` **[V]** | High | Публиковать всегда с `changed[]`, аудит отдельно (P7) | Ф0 |
| B4 | Удаление визита не снимает источник клиента. Удалённый визит остаётся «первым». При перепривязке клиент остаётся без источника до следующего нового визита, а не получает самый ранний из существующих | `booking-lifecycle.service.ts:283-321`; `clients/services/clients.service.ts:373-434` **[V]** | Medium | Ф0: `recomputeAcquisition` из delete. Ф3b: проекция (D9) + пересчёт данных | Ф0, Ф3b |
| B5 | Любой P2002 внутри tx подтверждения или возврата считается повтором. `isReturnIdempotencyError` возвращает `true`, если `meta.target` нет (с driver adapters это частый случай). Итог - ложный 409 `ORDER_IDEMPOTENCY_CONFLICT` вместо настоящей ошибки. При настоящем повторе `payment`/`refund` = `null` | `orders/services/order-product-transition.service.ts:135-149,487-513`; `order-return.service.ts:202-214,458-470` **[V]** | Medium | `IdempotentOperation` (D8), исключения не разбираются | Ф1b |
| B6 | Возврат без `idempotencyKey` отвечает `ORDER_VOID_REASON_REQUIRED` | `order-return.service.ts:66-75` **[V]** | Low | Обязательное поле в DTO (`@IsNotEmpty`) | Ф0 |
| B7 | Публичный остаток визитов абонемента считается иначе, чем покрытие. Все `NO_SHOW` считаются освобождёнными, а позиция с любой строкой `VISIT` - списанной, даже после `VISIT_REVERSAL`. Правила считают `NO_SHOW` занятым, пока нет `writesOff=false`, и смотрят на нетто. Виджет может показать больше свободных визитов, чем даст покрытие при записи | `loyalty/services/abonement-public-reads.service.ts:17-20,61-75` vs `loyalty-abonements/rules/abonement-reserve.rules.ts:34-45` и SQL `loyalty/services/abonement-coverage.service.ts:61-78` **[V]** | Medium | Один запрос резерва (`abonement-reserve.query.ts`), три реализации удаляются | Ф0 |
| B8 | Гонка начисления с утверждением периода: `assertDateUnlocked` читает без блокировки, `approve` блокирует только строку периода. `createManual` проверяет вне своей tx | `payroll/earnings/services/staff-earning-writer.service.ts:31-46`; `payroll/periods/services/payroll-period.service.ts:237+`; `staff-earnings.service.ts:195` **[V]** | Medium | D2: `FOR SHARE`/`FOR UPDATE`; проверка ручного начисления внутри tx (Ф0) | Ф0, Ф2 |
| B9 | Зарплата блокирует денежные операции клиента в закрытом периоде: возврат товара, возврат за сертификат или абонемент, аннулирование, продажа задним числом | `staff-earnings.service.ts:326,442,497,548`; `product-sale-earning-reversal.service.ts:89` **[V]** | High (противоречит принятому правилу) | Ф2 | Ф2 |
| B10 | `floorBase` (гарантированный минимум) не учитывает `CORRECTION`: снижение цены и частичные возвраты не уменьшают базу, повышение цены её не увеличивает. Доплата до минимума ошибается в обе стороны | `payroll/periods/calculators/payroll.calculator.ts:16-20,68-79` **[V]** | Medium | D4 | Ф2 |
| B11 | Копейки плывут при частичных возвратах: база накопительная, но сумма каждой обратной строки округляется отдельно | `product-sale-earning-reversal.service.ts:58-104` **[V]** | Low | Накопительная цель (D1) | Ф2 |
| B12 | Правка цены старого визита заново выбирает план на дату (`resolveForDate`). План, начатый задним числом, переписывает ставку | `staff-earnings.service.ts:114` **[V]** | Low-Medium | План строки фиксирован (D1) | Ф2 |
| B13 | Перенос завершённого визита в закрытый период или из него проходит, комиссия остаётся на старой дате | `booking-reschedule.service.ts:212` **[R]** | Medium | Placement: поправка в открытый период (D3) | Ф2 |
| B14 | `PATCH status` даёт завершить или отметить неявку у ещё не начавшегося визита, хотя создание это запрещает. `CANCELLED -> COMPLETED/NO_SHOW` не восстанавливает блоки календаря. PATCH с тем же статусом пишет и публикует `StatusChanged X->X` | `booking-lifecycle.service.ts:83-150` (нет `canHaveStatus`, восстановление только для `ACTIVE_BOOKING_STATUSES`) **[V]** | Low-Medium | `canHaveStatus` (вопрос 6), no-op при том же статусе; рассинхрон блоков календаря уходит в Ф8 вместе с копиями (вопрос 5) | Ф0 |
| B15 | Кроны отзывов и уведомлений: `findMany` без лимита и `Promise.all` по N транзакций при пуле 10. Interactive tx других запросов ждут дольше `maxWait` (2 с) и падают с P2028 | `bookings/services/booking-cron.service.ts:45-82,96-136` **[V]** | Medium | `take` + последовательно (или лимит 3) | Ф0 |
| B16 | Дашборд запускает до 18 запросов параллельно при пуле 10 (`DEFAULT_POOL_SIZE = 10`). Один открытый дашборд занимает весь пул | `dashboard/services/dashboard-context.service.ts:93-182`; `config/database.config.ts:1` **[V]** | Medium | Ограничитель параллельности 4 (свой `mapLimit` в `shared/async`, без нового пакета) | Ф0 |
| B17 | `pageSize` без `@Max`, `isExport` отдаёт все строки | `shared/dto/pagination-request.dto.ts:21-25` **[V]** | Low-Medium | `@Max(100)`; экспорт - отдельный потоковый путь (Ф9) | Ф0 |
| B18 | Ручное создание визита создаёт клиента вне tx: упавшее создание оставляет клиента без визитов | `bookings/booking-create.facade.ts:370-376` **[V]** | Low | Ф8: подготовка без записи, клиент создаётся в tx | Ф8 |
| B19 | Идемпотентность списания с абонемента живёт в `DomainEvent.data` и пропадает через 30 дней | `abonement-operations.service.ts:531-545`; `domain-events/jobs/domain-events.cron.ts:16` **[V]** | Low | D8 | Ф3a |
| B20 | `removeDraftProductsForBooking` меняет заказ без `lockOrder`. Двойного эффекта нет (`deleteMany` фильтрует `DRAFT`), но возвращённый список для события может включать только что подтверждённые строки | `orders/services/order-booking-sync.service.ts:48-75` **[V]** | Low | Внутри `syncForBooking` под локом заказа | Ф2 |
| B21 | Ручная продажа товара в зарплату (`POST locations/:locationId/payroll/product-sales`) не проверяет закрытый период | `payroll/earnings/controllers/staff-earnings.controller.ts:128`, `staff-earnings.service.ts:234-301` **[V]** | Low (вызовов нет) | Вопрос 4 | Ф0 |
| B22 | Документация расходится с кодом: `staff-notifications-events-plan.md:84` описывает `LISTEN`. `CLAUDE.md` называет несуществующие `CalendarService`, `CalendarComputeService`, `BookingCreateService` | **[V]** | Low | Ф1 (LISTEN появится), Ф9 (CLAUDE.md) | Ф1, Ф9 |

## 6. Упрощения и удаление лишнего

Ранжировано по снятой сложности; строки - оценка (удалено, без учёта нового кода).

| # | Что | Строк | Фаза |
|---|---|---|---|
| 1 | 9 путей комиссий -> калькулятор + sync + placement. Удаляются `ProductSaleEarningReversalService`, `record*/sync*/reverse*`, 4 интерфейса, `reversesEarningId`-механика, 7 разбросанных проверок с флагами `dateChecked`, 18 вызовов в 10 файлах. Новых ~300 | ~1100 | Ф2 |
| 2 | Копии операций сертификатов и абонементов (`changeClient`, `extend`, `voidWithRefund`, `lockOwned`, events-сервисы, две джобы истечения) -> `AccountOperationsService` + политики | ~600 | Ф6 |
| 3 | Машинерия уведомлений в Booking: `clientNotice*`, правила, чтения `emailSettings`, минутный крон, состояние уведомления из `lockUnchangedBooking` | ~400 | Ф4 |
| 4 | Флаги контекста цен -> `QuoteSubject` + режим; ~45 мест сборки `priceBook + build` | ~300 | Ф5 |
| 5 | Экспорт: 5 сервисов + `isExport` в 83 файлах **[V]** -> `ExportService.table(pageFn, columns, mapRow)` с keyset и потоковой записью | ~300 | Ф9 |
| 6 | Прокси-слои: `LoyaltyFacade` (~25 методов-прокси), `BookingsFacade -> BookingMutationService -> BookingLifecycleService`, `OrdersFacade` (25 обёрток), `OrderPaymentsFacade` | ~650 | Ф6, Ф7, Ф8 |
| 7 | 4 механизма идемпотентности -> `IdempotentOperation`; 12 ручных advisory lock -> `AdvisoryLock.xact` | ~200 | Ф1b |
| 8 | Дубли слот-движка (`collectSlotsForDate/collectSlotStartsForDate/collectMultiServiceSlots*`, 4 разных чтения смен и событий) -> `AvailabilityLoader.load` + `SlotEngine.starts` | ~200 | Ф8 |
| 9 | Три job-outbox (email, sms, staff) -> `shared/queue/job-outbox` + один крон | ~150 | Ф9 |
| 10 | `FixedPriceLineSale<Policy>` вместо почти одинаковых `order-certificate-sale` (168) и `order-abonement-sale` (191) **[V]** | ~140 | Ф7 |
| 11 | Три реализации резерва абонемента -> один запрос | ~120 | Ф0 |
| 12 | Копии завершения и отката визита (4 + 3) -> `orders.syncForBooking` | ~80 | Ф2 |
| 13 | Хелперы событий заказов (`publishOrderEvent`, `publishUpdated`, 9 позиционных параметров `OrderAuditService.record`) -> `OrderEvents.publish`; два события возврата -> одно | ~80 | Ф7 |
| 14 | Создание заказа визита в трёх местах -> `upsertVisitOrder`; сравнение 14 полей -> `orderItemSnapshot` | ~115 | Ф7 |
| 15 | API отката склада (`reverseSale/reverseSaleItem/reverseSaleItemQuantity` + Map на одну запись) -> `reverse(tx, orderId, lines?)` | ~60 | Ф7 |
| 16 | Ручная продажа в зарплату (эндпоинт, DTO, `externalId`, вид ключа) | ~110 | Ф0 (вопрос 4) |
| 17 | `OrderAbonementReleaseService` (ModuleRef-хак) | ~35 | Ф3b |
| 18 | EventEmitter2 + `NOTIFICATION_EVENT` | ~60 | Ф3b |
| 19 | Мёртвый код **[R]**: `InventoryFacade.reverseSaleItem`, `StaffEarningsService.reverseForProductOrderItem` (подтверждён: вызовов нет), `OrdersFacade.addDraftProductToBookingOrder`, `allowAlreadyConfirmed`, `BookingSchedulingService.resolveForBooking`, `POST bookings/:id/products`, ветки «сохранить старый хеш» | ~150 | Ф7, Ф8 |
| 20 | Аудит: ~45 payload-интерфейсов и списков полей - к владельцам событий; обёртки `review-audit`, `order-audit` | перенос | Ф9 |

Итого около 4,5-5 тыс. строк удалено при ~1,2 тыс. новых.

## 7. Производительность

| # | Причина | Исправление | Эффект |
|---|---|---|---|
| F1 | Пересечение событий календаря `startDateTime < end AND endDateTime > start`. Индекс `(locationId, repeatType, startDateTime)` сканирует все прошлые события филиала (`calendar/rules/blocking-events-where.ts`, `schema.prisma:2179-2181`) **[V]** | Частичные индексы по `endDateTime` (M0) | Каждый запрос слотов, создание и перепроверка: O(будущие) вместо O(вся история). Растёт с возрастом филиала |
| F2 | Relay раз в 1 с + опрос pg-boss | D7 | Задержка реакции 1-3 с -> ~0,6 с, пустые запросы уходят |
| F3 | Неограниченные кроны (B1, B15) и 18 параллельных запросов дашборда (B16) | Пачки, лимит параллельности; `DATABASE_POOL_SIZE` на stage 20 | Нет P2028 у пользователей во время кронов и дашборда |
| F4 | Публичное создание держит tx 30 с на всю подготовку (`booking-create.facade.ts:112-145`) **[R]** | Подготовка вне tx, затем lock + перепроверка + запись (Ф8). Ключ идемпотентности проверяется до подготовки и под advisory lock | Короче удержание соединения и блокировок филиала |
| F5 | Подтверждение товаров 5-6 раз читает полный `orderInclude` (`findInTransaction`, `repriceDrafts`, `priceForConfirmation`, `refreshTotals`) **[V]**; обновления по строке в цикле | Одно тяжёлое чтение на операцию, суммы из памяти, пакетные `UPDATE ... FROM (VALUES ...)` | Меньше запросов на подтверждение; спек-счётчик запросов |
| F6 | Окно записи: два контекста цен и две книги на запрос **[V]**; usage CTE на каждый build | `PricingSession` (D5), usage из 30-секундного кеша в `PREVIEW` | Примерно вдвое меньше работы цен на запрос окна |
| F7 | Сертификаты, истекающие в 14 дней: каждый час 2 запроса к журналам, lock и `findUniqueOrThrow` на строку **[V]** | `expiringNoticeFor` в `WHERE` | Повторный проход по уже уведомлённым уходит |
| F8 | `LoyaltyEntry` по `bookingId` без индекса, в `OR` с `bookingItemId` (`abonement-visits.service.ts:132-138`) **[V]** | Индекс (M0) | Синхронизация визитов абонемента без seq scan |
| F9 | Запросы в циклах **[R]**: `booking-slot-lock` (2 на позицию), `resolveStaffForService` + `filterAvailableStaff` на услугу, `staffService.findById` вместо `namesByIds`, `findAccount` в цикле синхронизации абонемента, upsert остатка на товар, цепочка сертификатов 2 запроса на шаг | Пакетные чтения | Линейные N запросов -> константа |
| F10 | `AuditLog`: два избыточных индекса **[V]** | Удалить (M0) | Дешевле каждая публикация с аудитом |
| F11 | Публикатор ищет бренд отдельным запросом на каждую публикацию, staff-notifications повторяет поиск **[R]** | Передавать `brandId` от вызывающего | -1 запрос на событие |
| F12 | `XlsxUtils.write` собирает все строки в памяти **[R]** | Потоковая запись (Ф9) | Память экспорта O(1) |
| F13 | Карточка клиента: ~11 чтений по доменам, вся история в памяти **[R]** | Этап 2: `LoyaltyPurchase` даёт суммы | Карточка без полной истории |

## 8. Фазы работ

Каждая фаза мержится и деплоится на stage отдельно. Внутри фазы потоки на непересекающихся файлах идут параллельно.

| Фаза | Содержание | Размер | Зависит от | Параллельно с |
|---|---|---|---|---|
| **Ф0** Дешёвые фиксы | 0.1 B1, B15 кроны (`booking-lifecycle`, `booking-cron`). 0.2 B2, B3 события (`booking-events.service.ts`, подписчик абонементов). 0.3 M0 индексы. 0.4 B14 правила статусов. 0.5 B4 `recomputeAcquisition` из delete. 0.6 B6 DTO возврата. 0.7 B7 единый резерв абонемента. 0.8 B16, B17 дашборд, `pageSize`. 0.9 `createManual` в tx, удаление ручной продажи (вопрос 4) | S каждый | - | все подпункты между собой (0.1 и 0.4 трогают `booking-lifecycle.service.ts`: один исполнитель) |
| **Ф1a** Шина | M1, `NOTIFY` + `LISTEN`, опрос pg-boss, `deliverAt`, dead-letter, replay CLI, `RecordingPublisher` + `expectPublished`, `DomainEventTestBus.drain()`, `withSubjectLock` | M | - | Ф1b, Ф0 |
| **Ф1b** Идемпотентность | `AdvisoryLock.xact`, `IdempotentOperation`, M1b, перевод create/confirm/return/payment, B5 | M | - | Ф1a |
| **Ф2** Зарплата-подписчик | M2, placement, калькулятор, sync, `closedRangesFor` и `changeNote`, `PayrollFacade`, `PayrollSyncModule`, снятие 18 вызовов, `orders.syncForBooking`, удаление старых путей, `PAYROLL_SYNC_PENDING`; фронт: payslip (`correctsEarnedOn`, `changeReason`), коды ошибок, предупреждение о закрытом периоде с полем «Комментарий для мастера»; правка `loyalty-stage2-api.md` §13 | L | Ф0.2, Ф1a | Ф3a |
| **Ф3a** Лояльность: события и дедуп | M3, `loyalty.certificate-expiring` + `expiringNoticeFor`, ledger публикует `certificate-redeemed`, `LoyaltyEntry.idempotencyKey`, уведомления лояльности переезжают в `client-notifications` | M | Ф1a | Ф2 |
| **Ф3b** Реакции из bookings | M3b, подписчик acquisition, отмена писем в `client-notifications`, снятие с абонемента через события (+ `loyalty.abonement-voided`), удаление ModuleRef-хака, EventEmitter2 -> `enqueue` | M | Ф2 (те же файлы bookings) | Ф6 (кроме `abonement-operations`) |
| **Ф4** Уведомление клиенту через отложенную задачу | M4, задача в `client-notifications`, удаление `clientNotice*` и минутного крона | L | Ф1a (`deliverAt`), Ф3b | Ф6 |
| **Ф5** `PricingSession` | `open()`, `QuoteSubject`, перевод ~45 мест, одна сессия на окно записи, мемо книги | L | Ф4 (общие файлы bookings create/selection) | Ф6 |
| **Ф6** Лояльность: политики и готовность к бонусам | `AccountTypePolicy`, `AccountOperationsService`, одна джоба истечения, M6, типо-независимый `redeem`, разбиение `loyalty-ledger.service.ts` (1332) и `LoyaltyFacade`, слияние в `loyalty-cabinet` | L | Ф3a, Ф3b | Ф4, Ф5 |
| **Ф7** Структура заказов | `FixedPriceLineSale`, API отката склада, `upsertVisitOrder`, `OrderEvents.publish`, одно событие возврата, одно тяжёлое чтение, пакетные записи, прокси-фасады, разбиение `products.service.ts` (1195); «Оприходовать и продать» и запрет отмены прихода в минус (вопрос 3) | M | Ф2, Ф6 (issue API) | Ф8 |
| **Ф8** Структура bookings | Подготовка публичного создания вне tx, `BookingCommands`/`BookingStore`/`VisitGuards`, прокси-слои, `AvailabilityLoader` + `SlotEngine`, пакетные чтения, `AppException` вместо английских строк, мёртвый код, B18; удаление копий визитов в `CalendarEvent` и `BookingOccupancyModule` (вопрос 5 = b) | L | Ф4, Ф5 | Ф7, Ф9 |
| **Ф9** Инфраструктура | проверка `version` события в маршрутизации подписчиков (несовпадение -> dead-letter с понятным логом, решено 2026-12-05), job-outbox, `ExportService`, аудит к владельцам, доменный код из `shared/` (`traffic`, `scheduling`, `booking-client-token`), разбиение крупных файлов, `CLAUDE.md` | M | Ф3b | Ф7, Ф8 |

Критический путь: Ф0 -> Ф1a -> Ф2 -> Ф3b -> Ф4 -> Ф5 -> Ф8. Ф3a, Ф6, Ф7, Ф9 идут рядом.

**Ф4 сделано (2026-12-05).** Bookings только публикуют события. Ожидающее уведомление - строка
`BookingClientNotice` модуля `client-notifications` (одна на запись): `BookingNoticeScheduler` ведёт её по
booking-событиям, каждый новый `sendAt` публикует отложенное `client-notifications.booking-notice-due` через
`publish(..., { deliverAt })`, `BookingNoticeSender` шлёт только событие с текущим `sendAt`. Таблица, а не
`singletonKey`: `clientNotice` в ответах API (карточка, создание, PUT) читает её, а ответ записи - прогноз
`expectedNotice*` по тем же правилам. M4 = `20261206100000_drop_client_notice`, ожидающие уведомления stage
отброшены.

**Ф7 сделано (2026-12-05).** Продажа сертификатов и абонементов - `FixedPriceLineSale` с политиками, откат склада -
`InventoryFacade.reverse(tx, orderId, lines?)`, заказ визита - `upsertVisitOrder`, сравнение строк - `serviceLineState`,
события и история заказа - `OrderEvents.publish`, возврат - одно `order.items-returned` (без `order.updated`).
Подтверждение: одно чтение заказа, пакетные записи. `products.service.ts` разбит. «Оприходовать и продать»:
`adjustMissingStock` в `POST orders` и `POST orders/:id/items/confirm` при праве на склад, недостача приходуется
документом `ADJUSTMENT` «Найден при продаже» в той же транзакции. Отмена прихода в минус - `INVENTORY_VOID_STOCK_BELOW_ZERO`.
M7 = `20261206110000_inventory_balance_non_negative` (CHECK >= 0). Оплата визита тоже принимает `adjustMissingStock`
(`PUT bookings/:id/payment` -> `orders.confirmBookingProducts(..., stock)`), окно оплаты показывает кнопку.

**Ф5 сделано (2026-12-06).** Цены запроса - одна `PricingSession` из `PricingFacade.open(locationId, mode, subject?, tx?)`:
`book()`/`snapshot()` (книга компилируется один раз на сессию), `context()`, `quoteServices`, `quoteProducts`, `holdLimits`;
`forSubject` - другой субъект с той же книгой. `QuoteSubject` = визит (`channel`, `visitStartAt`, `bookingId`, `clientId` или
`phone`, `promoCode`, выборы, абонементы, `bookedAt`, `now`) или продажа (`orderId`, `clientId`, `promoCode`, `at`).
`PREVIEW` - снимок из кэша, лимитные акции из снимка, использования из кэша на 30 секунд (`pricing.promotion-usage`,
сброс вместе со снимком); `STORE` - свежий снимок, с `tx` правила с лимитами блокируются и считаются в ней.
`ReadConsistency` в API цен, `PricingContextRequest`, `priceBook`, `quoteServices`/`quoteProducts` фасада и
`localPricingContext` удалены; `PricingContextService` читает только факты субъекта и не экспортируется. Скидка уровня
клиента подключается в одной точке `PricingSession.quoteClient`. Окно записи: одна сессия на услуги и товары, 78 -> 49
запросов. Ограждение: `test/pricing-quotes.e2e-spec.ts` (снимок строк, итогов и промокодов в PREVIEW и STORE
побайтно равен снятому до изменений, и число запросов окна). Предпросмотры правил и карта недели строят книгу из
изменённого снимка сами.

**Ф9 сделано (2026-12-06).** Подписчик обрабатывает версию события из `@OnDomainEvent(Type)`; событие другой версии
не доходит до обработчика, уходит в `<queue>.dead-letter` с логом `domain event version mismatch` (в
`DomainEventTestBus` - в `bus.deadLetters`). Три job-outbox -> `@JobOutbox()` + `JobOutboxKind` в
`shared/queue/job-outbox`, один минутный крон передачи и один ночной очистки. Экспорт -> `ExportService.table/sheet`
(`shared/export`) с keyset-страницами (`exportPage`, `keysetWhere`, `enumOrder`) и потоковой записью; `isExport`
убран из базовых DTO, остался только у пикеров фронта (сотрудники, каталог услуг, участники доступа). Ширина колонок
подгоняется по заголовку и первой странице. F11: подписчик уведомлений сотрудников берёт `event.brandId`, без
повторного поиска. Payload-интерфейсы и списки полей аудита - у модулей-владельцев (кроме цен, ждут Ф5),
`ReviewAuditService` удалён. `shared/traffic` -> `booking-traffic`, `shared/scheduling` -> `calendar`
(+ `services/constants`), `shared/booking-client-token` -> `bookings`. `CLAUDE.md` обновлён. Разбиение крупных файлов
не делалось.

### Тесты-ограждения по фазам

| Фаза | Тесты |
|---|---|
| Ф0 | Спек крона: ошибка одного визита не останавливает остальные, `take` соблюдён. Табличный спек «каждый путь bookings публикует событие» (create любого статуса, update по каждому виду `changed`, reschedule, status, cancel, delete, pay, abonement release). E2E на реальной БД: резерв абонемента (no-show с `writesOff` true/false/null, VISIT + VISIT_REVERSAL, исключённый визит) - одинаковый результат для покрытия, кабинета и публичного чтения. `EXPLAIN` на индексах M0 в e2e (индекс используется) |
| Ф1a | E2E: insert события -> relay получает NOTIFY и отправляет < 200 мс; обрыв LISTEN -> резервный опрос. `deliverAt` -> задача не раньше срока. Dead-letter после `retryLimit`. Replay одного события |
| Ф1b | E2E на реальной БД: параллельные повторы одного ключа (подтверждение, возврат, оплата) дают один эффект и одинаковый ответ, включая `payment`/`refund`. Чужой unique-конфликт внутри операции даёт исходную ошибку, а не 409 идемпотентности |
| Ф2 | Калькулятор по типам источников, накопительные частичные возвраты (сумма = исходная комиссия до копейки), доля возврата денег, фиксированный план строки. Placement: открыт, закрыт, закрыт период на сегодня. Sync по каждому пути в открытом и закрытом периоде (включая продажу задним числом): `earnedOn` + `correctsEarnedOn`, повтор и обратный порядок событий -> тот же итог. Закрытый период: правка цены, мастера, услуг, статуса, удаление и перенос проходят, строки периода не меняются, поправка с `changeReason` и `changeNote` в открытом периоде. `PAYROLL_SYNC_PENDING`. «Каждый путь публикует событие, которое слушает payroll» (`RecordingPublisher` + список событий подписчика). Скрипт сходимости M2 на дампе stage: 0 расхождений |
| Ф3a/3b | Проекция acquisition: create, delete первого визита, перепривязка, импортированный клиент, ручной источник. Снятие с абонемента на 4 события, повтор - no-op. Отмена писем при смене статуса. Дедуп истечения по `expiringNoticeFor` |
| Ф4 | E2E: create -> перенос -> отмена в окне - одно итоговое уведомление с правильными «было/стало»; удаление в окне - ничего |
| Ф5 | Снимки котировок до и после: набор фикстур (акции с лимитом, промокод, абонемент, уровни цен, мастер «любой», товары визита), `PREVIEW` и `STORE`, побайтно одинаковые `lines/total/promoCode`. Счётчик запросов окна записи |
| Ф6 | Существующие спеки операций сертификатов и абонементов как контракт через политики. Миграция CHECK на дампе stage. E2E SQL лояльной аналитики и покрытия на реальной БД (сейчас только мок `$queryRaw`) |
| Ф7 | Спек-счётчик запросов подтверждения. Возврат, аннулирование, продажа сертификата (сейчас спеков нет **[R]**) - e2e |
| Ф8 | Снимки слотов до и после (паритет `SlotEngine`). E2E: параллельное публичное создание в один слот - одна запись. Повтор ключа идемпотентности |

## 9. Риски и как их закрываем

| Риск | Мера |
|---|---|
| Подписчик зарплаты пишет не то, и это видно только в ведомости | Скрипт сходимости в dry-run на дампе stage до и после переключения. `PAYROLL_SYNC_PENDING` не даёт утвердить период с хвостом. Dead-letter + алерт |
| Потерянное событие (новый путь без публикации) | P6 + табличные тесты «каждый путь публикует». `RecordingPublisher` в общих фикстурах. Подписчики синхронизируют состояние, поэтому следующее событие по тому же визиту чинит итог |
| Мега-спеки на моках (`orders.facade.spec` 3129, `booking-create.facade.spec` 2943, `bookings.facade.spec` 2707 строк **[R]**) ломаются при каждом переносе | Не чинить построчно. Заменять e2e на реальной БД по пути и удалять устаревшие блоки в той же фазе |
| Задержка: пользователь не видит комиссию сразу после правки | ~0,6 с (D7). UI зарплаты перечитывает данные при открытии. 409 при расчёте с понятным текстом |
| Отложенные задачи уведомлений теряются при переключении Ф4 | Скрипт миграции переносит ожидающие `clientNoticeAt > now()` в задачи. На stage потеря допустима |
| Подписчики не упорядочены (3 параллельные задачи на очередь) | Синхронизация от состояния + `withSubjectLock` (advisory lock на визит или заказ) |
| Публичное создание вне tx (Ф8): гонка лимитов акций и идемпотентности | Ключ ищется до подготовки и перепроверяется под advisory lock. Лимиты держит `holdLimits` в tx. E2E параллельного создания |
| Миграция CHECK в M6 упадёт на кривых данных stage | Сначала `SELECT` нарушителей в миграции с понятной ошибкой. Данные stage чинятся скриптом |
| Параллельные потоки конфликтуют в одних файлах | Таблица «параллельно с» в разделе 8 составлена по файлам. `booking-lifecycle.service.ts` в каждой фазе у одного исполнителя |
| Пул соединений: `LISTEN`-соединение и воркеры pg-boss | `LISTEN` на отдельном `pg.Client` вне пула Prisma. `DATABASE_POOL_SIZE` на stage 20 |

## 10. Вопросы владельцу

**Решено 2026-12-05:**
- В1: a.
- В2: b, и на цену, мастера и услуги тоже (D3). Поправка с причиной и необязательным комментарием для мастера.
- В3: остаток никогда не меньше 0. Если товара в учёте не хватает, в окне продажи кнопка «Оприходовать N шт. и
  продать»: корректировка остатка с причиной «найден при продаже» по текущей средней себестоимости и продажа в одной
  tx (флаг `adjustMissingStock` в запросе продажи, только для ролей с правом корректировать склад; остальным
  «Нет на складе. Попросите управляющего добавить товар»). Отмена прихода, после которой остаток стал бы меньше 0,
  запрещена. Размер S-M, фаза Ф7.
- В4: a. Эндпоинт ручной продажи в зарплату удаляется вместе с `externalId` и видом ключа `product:` (Ф0.9).
- В5: b, копии визитов в `CalendarEvent` убираются в Ф8. Проверено: защита от двойной записи держится на
  advisory-блокировке «мастер + день» (`booking-slot-lock.service.ts`), не на копиях; показ календаря копии уже
  отбрасывает (`linkedEventIds` в `calendar-view-builder.service.ts`). Занятость визитами отдаёт read-only
  `BookingOccupancyModule` (только активные `BookingItem`), его импортирует calendar, bookings импортирует calendar:
  цикла нет. Миграция: удалить `CalendarEvent` с `type = BOOKING`, `BookingItem.calendarEventId`, значение
  `BOOKING` из enum; исключения при переносе - id позиций визита. В Ф0.4 восстановление блоков не чинится, класс
  рассинхронов уходит целиком в Ф8. Тесты: снимки слотов до и после на дампе stage (онлайн-запись, окно записи,
  подбор мастера), e2e параллельной двойной записи, отмена, восстановление и перенос; затем ручная проверка в браузере
  (календарь, окно записи, перетаскивание, отмена и восстановление, онлайн-запись и виджет).
- Кэш публичных слотов (решено 2026-12-05, после замеров в Ф8): у точки `scheduleVersion`, растёт в той же tx при
  любом изменении визита, перерыва, смены, мастера или услуги. Ключ: точка + дата + услуги + версия, TTL только для
  уборки, хранилище то же, что у `PricingSnapshotService`. Только для показа: при создании записи слот как и прежде
  перепроверяется под блокировкой по свежим данным. Включаем, только если публичные слоты медленнее ~150 мс на дампе
  stage.
- В6: a. `COMPLETED`/`NO_SHOW` до начала визита запрещены и при смене статуса (`BOOKING_STATUS_BEFORE_START`, Ф0.4).

Ниже исходные формулировки вопросов.

**В1. Завершение старого визита или продажа задним числом в закрытом периоде.** Визит 28 октября не был отмечен, а
октябрь закрыт 3 ноября. 5 ноября администратор отмечает его выполненным за 3 000 BYN, мастеру 40%.
- a) Разрешить. Комиссия 1 200,00 BYN ляжет на 5 ноября с пометкой «Корректировка за 28 окт.». Так же для продажи
  товара задним числом. **Рекомендую.** Это деньги клиента и факт работы. Правило «зарплата не блокирует операцию»
  уже принято для возвратов, а октябрьская выплата не меняется.
- b) Запретить (409). Тогда визит остаётся «не завершён» навсегда, выручка и абонементы расходятся с реальностью.

**В2. Отмена, удаление, возврат в «Записан» и перенос даты у завершённого визита в закрытом периоде.** Принятое
правило называет цену, мастера и услуги. Отмена обнуляет комиссию так же, как цена 0.
- a) Запретить тем же 409 `VISIT_PAYROLL_PERIOD_CLOSED` («Зарплата за 1-31 окт. закрыта. Цену, мастера и услуги
  визита изменить нельзя, отменить тоже.»). **Рекомендую:** одно понятное правило «закрытый визит не трогаем, кроме
  комментария». Деньги клиента возвращаются возвратом оплаты, и это не запрещено.
- b) Разрешить, коррекция −1 200,00 BYN ляжет на сегодня. Гибче, но тогда непонятно, почему цену менять нельзя, а
  отменить можно.

**В3. Может ли остаток товара уйти в минус.** Шампунь: в системе 0, на полке 1 (приход не провели). Мастер продаёт.
- a) Как сейчас: 409 «Недостаточно товара», продажа и завершение визита с этим товаром не проходят, пока не провели
  приход.
- b) Разрешить. Остаток станет −1, в складе и в ответе продажи будет предупреждение. Себестоимость берётся по текущей
  средней, приход закрывает минус по своей цене. **Рекомендую:** продажа уже случилась у кассы, учёт догоняет полку.
  Блокировка мешает кассе больше, чем помогает. Размер M (правила оценки при минусе).
- c) Настройка филиала «Разрешать продажу в минус». Гибко, но ещё один режим, который надо объяснять.

**В4. Удалить эндпоинт ручной продажи в зарплату** (`POST locations/:locationId/payroll/product-sales`, остаток до
появления заказов, без проверки закрытого периода). В `crm-frontend` и `klendo-widget` вызовов нет.
- a) Удалить вместе с `externalId` и видом ключа `product:`. **Рекомендую**, если нет внешней интеграции, о которой
  код не знает. Продажи товаров идут через заказы.
- b) Оставить. Тогда нужны проверка периода, `lineKey` и место в синхронизации (~+60 строк).

**В5. Зеркало визитов в `CalendarEvent`.** Каждая позиция визита дублируется блоком календаря (`calendarEventId`
меняется в create, cancel, restore, delete, reschedule). Отсюда рассинхроны вроде B14.
- a) Оставить сейчас и починить восстановление блоков (Ф0). Убирать позже отдельной задачей, когда понадобится.
  **Рекомендую:** это L с высоким риском, видимой пользы для продукта нет, а слот-движок и так переписывается в Ф8.
- b) Убрать в Ф8: доступность читает активные `BookingItem` (индекс `[staffId, startAt]` есть), `CalendarEvent`
  только для не-визитов. Минус около 150 строк и класс рассинхронов, но риск регрессии слотов.

**В6. Статус «Пришёл» или «Не пришёл» до начала визита через смену статуса.** Создание это запрещает
(`BOOKING_STATUS_BEFORE_START`), смена статуса разрешает.
- a) Запретить и там, как при создании. **Рекомендую:** одно правило. Если клиент пришёл раньше, администратор
  переносит время, и отчёты по часам остаются честными.
- b) Разрешить везде, включая создание. Пример: запись на 15:00, клиент пришёл в 14:00, визит закрыт в 14:50, а в
  отчётах он остаётся на 15:00.

## 11. Ревью 2026-12-06: что нашлось вне плана

Два ревью (записи и календарь; продажи, склад и зарплата) после Ф0-Ф9. Решения владельца 2026-12-06.

### Фаза И (исправления, до Ф8)

- **Изменения после расчёта периода.** Утверждается то, что рассчитано, без принудительного пересчёта и без выбора
  при утверждении. Страница периода показывает плашку «После расчёта изменились начисления: +15,00 BYN. Пересчитайте,
  чтобы учесть их в этом периоде.» При утверждении строки периода, не вошедшие в расчёт, переносятся в следующий
  открытый период поправками (дата визита в `correctsEarnedOn`, причина сохраняется).
- **Сбойные начисления.** Утверждение не блокируется. Плашка «Не удалось посчитать начисления по N визитам: ... Мы уже
  исправляем. Когда исправим, начисления добавятся сами.» Нам сигнал даёт алерт Grafana «Событие потеряно». Сбойные
  события повторяются автоматически после старта приложения и раз в час (подписчики идемпотентны). Payroll читает
  состояние очередей через фасад domain-events, не `pgboss.job`.
- **Ключ повтора** у ручной премии и поправки зарплаты (`manual:<key>`, `correction:<resultId>:<key>`). У черновых
  товаров заказа ключ не нужен: два нажатия - два товара, двойной клик ловит фронт.
- **Возвраты в аналитике.** Одно определение «продано» (минус возвраты, без товаров удалённых визитов) во всех
  показателях товаров дашборда; тест на каждый показатель с возвратом товара, сертификата и абонемента.
  `OrderItem.locationId` с индексом `(locationId, status, occurredAt)`.
- **Способ возврата не спрашивается.** Сумма вводится (частичная допустима), способ выводится из оплаты продажи:
  часть сертификатом - на сертификат, затем карта до оплаченного картой, остаток наличными. Предел - всего оплачено.
  Для товаров, сертификатов и абонементов одинаково. Учёт оплат выключен - способа нет.
- **Взаимные блокировки.** Счётчики номеров сертификатов и абонементов - в отдельной таблице `BrandCounter`. Один
  порядок блокировок: ключ оплаты -> лимиты акций -> счета абонементов -> запись -> слоты мастера -> телефон -> заказ
  -> склад. Транзакция повторяется до 3 раз при 40P01/40001.
- Отмена прихода остаётся только для последнего документа (решено 2026-12-06): старый приход исправляют обычными
  документами - списанием или корректировкой на минус, новым приходом на плюс. Новых типов документов нет.
- Сделано сразу (9dc12dd): эндпоинты перерывов не находят копию визита в календаре.

**Зарплатная часть Фазы И сделана (2026-12-06).**

- Изменения после расчёта: `GET locations/:locationId/payroll/periods/:id/uncounted-earnings` - строки дней
  рассчитанного (`CALCULATED`) периода в его валюте без `payrollResultId`, по мастерам, с итогом. `approve` в своей tx
  после смены статуса вызывает `StaffEarningsService.moveUncounted`: каждая такая строка получает день из
  `EarningPlacementPolicy.place(originalOn = её день, changedAt = её createdAt)` и `correctsEarnedOn` (уже стоявший
  сохраняется), `changeReason` не меняется. Период держится `FOR UPDATE`, подписчик и ручное начисление читают периоды
  `FOR SHARE` (`assertDateUnlocked` теперь тоже), поэтому строка, записанная между проверкой и утверждением, либо
  видна утверждению и переносится, либо ждёт и сама ложится за закрытый период. Поправка утверждённого результата
  тоже кладётся через `place`: в закрытый период она больше не попадает.
- Сбойные начисления: `DomainEventsFacade` (`domain-events`, read-only): `pending(queue, locationId)` и
  `failed(queue, locationId)` (задачи `<queue>.dead-letter`, по одному сообщению на событие). `GET
  locations/:locationId/payroll/sync-failures` (`payroll-sync`) - визиты и продажи с днём и мастерами, по одному на
  источник. Повтор - `DomainEventDeadLetters.replayAll()`: на старте worker (после создания очередей) и
  `DomainEventsCron.replayDeadLetters` раз в час; для каждой задачи dead-letter - `replayDomainEvent` в её очередь,
  затем задача удаляется. Ошибка отправки - задача остаётся до следующего раза; событие уже удалено из `DomainEvent` -
  лог `domain event lost for good`. Строки `domain event lost` и `version mismatch` содержат `locationId`.
- Ключ повтора: `idempotencyKey` (UUID) обязателен в `POST locations/:locationId/staff/:id/earnings` и
  `POST locations/:locationId/payroll/results/:id/corrections`. Ключ строки `manual:<key>` и
  `correction:<resultId>:<key>`, `StaffEarning.requestHash` (sha256 запроса, миграция
  `20261206130000_staff_earning_request_hash`). Под advisory-блокировкой ключа: тот же запрос - первая строка без
  нового события аудита, другой запрос - 409 `STAFF_EARNING_IDEMPOTENCY_CONFLICT`.
- Тесты: `test/payroll-uncounted-earnings.e2e-spec.ts` (расчёт -> смена цены -> плашка -> утверждение -> перенос
  поправкой; dead-letter -> плашка -> повтор -> начисление поправкой), unit на ключи, перенос, фасад и повтор.

### Добавлено в Ф8

- Напоминания SMS: вместо минутного крона по окну - строка напоминания на запись и отложенная задача, как
  уведомление клиенту в Ф4.
- «Любой мастер»: под блокировкой выбирать мастера заново среди свободных, а не отказывать.
- Чтения таблиц записей из других модулей (уведомления, абонементы, история клиента, оплаты, виджеты) - через модели
  чтения `BookingsFacade`.
- Ключ идемпотентности: обязателен в онлайн-записи, необязателен в ручном создании.
- Пределы: `advanceBookingWindowDays` не больше 365, публичные слоты с `from`/`to`, предел периода календаря.
- `scheduleVersion` для кеша слотов - не в строке `Location`.
- Окно записи вперёд: по умолчанию 90 дней, варианты 7, 15, 30, 60, 90, 180, 365; бэкенд принимает любое число до
  365. Публичные слоты страницей и виджетом одинаково: первые 14 дней, догрузка при листании; лёгкий запрос «дни со
  свободным временем» на всё окно. Замер слотов на 90/180/365 днях, цель первого показа < 150 мс.
- «Оприходовать и продать» в окне создания и правки записи (`adjustMissingStock` в create/update).
- Предел периода календаря 62 дня. Выключенный филиал не шлёт ожидающее уведомление клиенту (решено, как есть).

**Фаза И и Ф8 сделаны (2026-12-06).**

- Возвраты: способ не спрашивается (`refundSplit`: сертификаты, карта, наличные). Продажа без отметок оплаты
  возвращается всегда: предел - сам товар, остаток сертификата или цена абонемента; в журнал оплат идёт только
  отмеченная часть (у возврата товара - только переплата по отметкам), остальное «способ не отмечен».
- Блокировки: `BrandCounter`, один порядок (CLAUDE.md «Lock order»), `withTransactionRetry` на 40P01/40001.
- Копии визитов в `CalendarEvent` удалены (миграция `20261206180000`), занятость читает активные `BookingItem`.
  `AvailabilityLoader` (три пакетных чтения) + чистый `SlotEngine`; паритет слотов на двух самых загруженных
  филиалах совпал. Публичные слоты страницами по 14 дней (до 31), `available-days` без цен. Замер: первая страница
  44-67 мс, дни на окне 365 - 136 мс, кеш `scheduleVersion` не нужен.
- Запись: `BookingCommands` / `BookingCreatePreparation` (подготовка вне tx) / `VisitGuards` / `BookingStore`;
  клиент создаётся в tx и при создании, и при правке; «любой мастер» выбирается заново под блокировкой; одна
  транзакция правки с `applyMove`; одна блокировка филиала `LocationService.lockActive`.
- Напоминания SMS - строка `BookingReminder` и отложенное событие; при неготовом подключении повтор через 15 минут
  до начала визита. Минутный крон удалён.
- Упрощения: outbox задач удалён (задачи pg-boss пишутся в tx вызывающего, pg-boss обязателен при старте), один
  слой идемпотентности оплаты, без пересылок фасадов записей и refund-split, мёртвый код и коды ошибок. Уведомления
  сотрудникам после всех попыток - в dead-letter, общий повтор раз в час и при старте, алерт «Уведомление сотруднику
  не доставлено».

### Позже

- `BookingReminderBackfill` удалён (2026-12-06): строки напоминаний пересоздаёт сохранение настроек напоминаний филиала.
- `@ExclusiveCron` остаётся (решено 2026-12-06): ~320 строк, Redis нужен и так (кеш, лимиты), замена на pg-boss schedule затронула бы 22 крона и алерт «Крон не отработал» ради малой пользы.
- `isExport` остаётся (решено 2026-12-06): это обход пагинации для списков, где нужны все строки, а не экспорт; GET и так кешируется.
- `LoyaltyFacade` остаётся с пересылками (решено 2026-12-06): фасад - граница модуля, за которой скрыты технические сервисы.
- Длинные функции: `price-rule-preview.service.ts` `preview`, `booking-setup.service.ts` `resolveBookingSelection`
  (повторяет проверки `BookingSelectionService`), `booking-scheduling.service.ts` `team`.

- Дневная сводка продаж подписчиком (вместе с бонусами).
- Месячные остатки склада для отчёта о движении.
- Счётчики просмотров страницы записи и виджета через Redis.
