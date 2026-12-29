# Бизнес-Сценарии

Диаграммы показывают основные orchestration paths. DTO mapping и guards намеренно скрыты, чтобы было проще увидеть ответственность сервисов.

## Публичное Создание Брони

Порядок блокировок транзакции - раздел «Lock order» в [CLAUDE.md](../../CLAUDE.md); шаги записи - в [booking-write-flows.md](./booking-write-flows.md).

```mermaid
sequenceDiagram
  participant PublicController as PublicBookingCreateController
  participant Attribution as BookingChannelAttributionService
  participant Commands as BookingCommands
  participant Store as BookingStore
  participant Prep as BookingCreatePreparation
  participant Guards as VisitGuards
  participant Selection as BookingSelectionService
  participant Scheduling as BookingSchedulingService
  participant Clients as ClientsService
  participant Slots as StaffDayLock
  participant Calendar as CalendarFacade
  participant Orders as OrdersFacade
  participant DB as DatabaseService

  PublicController->>Attribution: resolve(page/widget)
  PublicController->>Commands: createPublic()
  Commands->>Store: findReplay() по ключу запроса
  Commands->>Prep: prepare() без транзакции
  Prep->>Selection: resolve()
  Prep->>Scheduling: resolveForBooking()
  Prep->>Clients: findByPhoneForBooking()
  Commands->>DB: короткая транзакция с повтором
  Commands->>Guards: holdTeam() - лимиты, абонементы, слоты
  Guards->>Slots: lock staff days
  Guards->>Calendar: findUnavailableSlot()
  Commands->>Guards: resolveClient()
  Commands->>Store: insert()
  Store->>Orders: продажа завершённого визита и черновые товары
```

## Ручное Управление Бронью

```mermaid
flowchart LR
  BookingsController --> BookingsFacade
  BookingsController --> BookingCommands
  BookingsController --> BookingsExportService
  BookingPaymentController --> BookingsFacade

  BookingsFacade --> BookingReadService
  BookingsFacade --> BookingMutationService
  BookingsFacade --> BookingLifecycleService
  BookingsFacade --> BookingPaymentService
  BookingsFacade --> BookingSetupService

  BookingCommands --> BookingCreatePreparation
  BookingCommands --> VisitGuards
  BookingCommands --> BookingStore
  BookingCommands --> BookingPaymentService
  BookingCreatePreparation --> BookingSelectionService
  BookingCreatePreparation --> BookingSchedulingService
  BookingCreatePreparation --> ClientsService
  BookingSelectionService --> ServiceCatalogFacade
  BookingSchedulingService --> StaffService
  BookingSchedulingService --> CalendarFacade

  BookingMutationService --> BookingRescheduleService
  BookingMutationService --> BookingCompositionService
  BookingMutationService --> BookingRepricingService
  BookingMutationService --> BookingClientLinkService
  BookingMutationService --> OrdersFacade
  BookingLifecycleService --> OrdersFacade
  BookingLifecycleService --> BookingStatusStepWriter
  BookingRescheduleService --> StaffDayLock
  BookingRescheduleService --> BookingSlotLockService
  BookingMutationService --> BookingEventsService
```

Начисления зарплаты записывает не бронирование: оно публикует событие, а `PayrollSyncModule`
(`payroll-earnings.subscriber`) приводит начисления к текущему состоянию визита.

## Календарь И Доступность

Визит держит время мастера через позиции записи, а не через календарные события: в `CalendarEvent`
лежат только блокировки и события интеграций.

```mermaid
flowchart TB
  CalendarController --> CalendarViewFacade
  CalendarViewFacade --> CalendarFacade
  CalendarViewFacade --> BookingCalendarReadService

  CalendarFacade --> CalendarEventService
  CalendarFacade --> CalendarAvailabilityService
  CalendarFacade --> CalendarViewBuilderService
  CalendarFacade --> BlockIntervalService

  CalendarAvailabilityService --> StaffService
  CalendarAvailabilityService --> AvailabilityLoader
  CalendarAvailabilityService --> SlotEngine
  AvailabilityLoader --> BookingOccupancyService
  AvailabilityLoader --> CalendarCalculator
  CalendarViewBuilderService --> CalendarCalculator
```

## Заказ С Продажей Товара

Заказ и склад меняются синхронно в одной транзакции. Начисления сотрудникам, бонусы и уведомления
получают событие заказа и делают своё сами ([CLAUDE.md](../../CLAUDE.md), «Operations and reactions»).

```mermaid
sequenceDiagram
  participant Controller as OrdersController
  participant Creation as OrderCreationService
  participant Mutations as OrderDraftMutationService
  participant Transition as OrderProductTransitionService
  participant Inventory as InventoryFacade
  participant Persistence as OrderPersistenceService
  participant Events as OrderEvents
  participant Publisher as DomainEventPublisher

  Controller->>Creation: create / sale
  Controller->>Mutations: update draft
  Controller->>Transition: confirmItems()
  Transition->>Inventory: postSale()
  Transition->>Persistence: refresh totals/state
  Transition->>Events: OrderItemsConfirmed
  Events->>Publisher: publish() в той же транзакции
```

## Возврат По Заказу

```mermaid
sequenceDiagram
  participant Controller as OrdersController
  participant Return as OrderReturnService
  participant Inventory as InventoryFacade
  participant Persistence as OrderPersistenceService
  participant Payments as PaymentsFacade
  participant Events as OrderEvents
  participant Publisher as DomainEventPublisher

  Controller->>Return: create()
  Return->>Persistence: load and lock order
  Return->>Inventory: reverseSaleItem()/reverseSaleItemQuantity()
  Return->>Payments: refund
  Return->>Persistence: refresh totals
  Return->>Events: OrderItemsReturned
  Events->>Publisher: publish() в той же транзакции
```

## Расчет Зарплаты

```mermaid
flowchart LR
  PayrollPeriodsController --> PayrollPeriodService
  PayrollPeriodsController --> PayrollReportService
  PayrollPeriodsController --> StaffEarningsService

  PayrollPeriodService --> PayrollCalculationService
  PayrollCalculationService --> StaffEarningsService
  PayrollCalculationService --> StaffCompensationService
  PayrollCalculationService --> PayrollCalculator
  PayrollCalculationService --> StaffService
  PayrollPeriodService --> LocationService

  StaffEarningsService --> EarningCalculator
  StaffEarningsService --> StaffEarningWriterService
  StaffEarningsService --> EarningPlacementPolicy
  PayrollCalculator --> EarningCalculator
```

Начисления за визиты и продажи пишет `PayrollSyncModule`: подписчик событий записи, заказа,
оплаты и счёта лояльности (`PayrollEarningsSubscriber`) вызывает `PayrollSourceSyncService`, а тот
приводит начисления источника к текущему состоянию через `PayrollFacade`. Закрытый период не
отказывает: правка идёт корректировкой в открытый период (`EarningPlacementPolicy`).

## Активность Клиента

```mermaid
flowchart LR
  BookingEvents[booking.* state events] --> ClientActivitySubscriber
  OrderEvents[order.created/updated/deleted/voided/items-*] --> ClientActivitySubscriber
  ClientActivityReconcileCron --> ClientActivityService
  ClientActivitySubscriber --> ClientActivityService
  ClientActivityService --> ClientBookingStatsService
  ClientActivityService --> ClientOrderStatsService
  ClientsController --> ClientListService
  ClientsExportService --> ClientListService
  ClientsAnalyticsService --> ClientListService
```

Подписчик берёт subject lock визита или заказа, затем locks клиентов по возрастанию id и
пересчитывает каждого целиком: клиента до изменения (`clientId` в данных события, в том числе
у удалённого черновика) и клиента сейчас. Повтор события ничего не меняет. Сегменты не
хранятся: `clientSegmentSql` считает их на день `today` из дат `sleepingFrom`, `goneFrom`,
`firstVisitDay` и следующей записи. Ночная сверка (03:00) пересчитывает клиентов, чья
следующая запись уже началась, и всех клиентов брендов, где за сутки удалили или
восстановили филиал. Первое заполнение: `yarn client-activity:backfill`.

## Паттерн Аналитики

```mermaid
flowchart TB
  ReportControllers[Контроллеры отчётов филиала\nGET /locations/:locationId/analytics/*] --> ReportServices[Report-сервисы домена]
  ClientsAnalyticsController[POST /brands/:brandId/clients/analytics] --> ClientsAnalyticsService
  StaffPerformanceController --> StaffPerformanceService

  ReportServices --> DashboardRangeService
  ReportServices --> BookingsAggregatesService
  ReportServices --> OrdersAggregatesService
  ClientsAnalyticsService --> DashboardRangeService
  ClientsAnalyticsService --> OrdersAggregatesService
  StaffPerformanceService --> BookingsAggregatesService
  StaffPerformanceService --> OrdersAggregatesService
```

Отчёты филиала читают `GET /locations/:locationId/analytics/*` с правом `analytics.location:read`
(список в [rbac-permissions-map.md](./rbac-permissions-map.md#analytics-location)). Report-сервисы лежат
у владельца темы: `BookingsReportService` и `SourcesReportService` (bookings/analytics),
`ClientsReportService` (clients/analytics), `ServicesReportService`, `ProductsReportService`,
`StaffReportService` (staff-insights), `AnalyticsOverviewService`, `AnalyticsWeekService`,
`LocationLoyaltyAnalyticsService` (dashboard). Они берут данные из агрегатов `BookingsAggregatesService` и
`OrdersAggregatesService` и из `DashboardRangeService`. Контроллер собирает DTO из фабрик отчёта;
фабрики не обращаются к БД. Пересчёт виджетов по ключам (`POST .../widgets`, `.../analytics`)
удалён 2026-12-10.

Из брендовых аналитик остался `POST /brands/:brandId/clients/analytics` с правом
`analytics.brand:read`. `DashboardRangeService` разрешает весь бренд или выбранные
`locationIds`, проверяет их принадлежность бренду и совместимость валют/часовых
поясов. Агрегаты бронирований и продаж принимают обязательный список `locationIds`;
локальные отчёты передают список из одного элемента. Пустой список в агрегатах
означает отсутствие данных, а не снятие фильтра.

`GET .../analytics/data-since` отдаёт первый день с данными филиала (`AnalyticsDataSinceService`):
каждый отчёт начинается с него и сравнивается только с прошлым периодом, который начинается не раньше.
