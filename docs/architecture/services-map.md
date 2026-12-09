# Карта компонентов

Актуализировано 2026-10-17. Начинай с публичного API домена, затем переходи к исполнителю конкретной операции. Экспортируемые провайдеры перечислены в соответствующем NestJS-модуле; расположение файла само по себе не делает его публичным.

## Бронирования и календарь

| Компонент | Ответственность |
| --- | --- |
| [BookingsFacade](../../src/modules/bookings/bookings.facade.ts) | Публичные операции чтения, настройки и изменения бронирований. |
| [BookingCreateFacade](../../src/modules/bookings/booking-create.facade.ts) | Публичное и ручное создание: права, выбор услуг, расписание, резервирование и уведомления. |
| BookingSelectionService | Выбор услуг/bundle через публичный API каталога; превью цены через `PricingFacade`. |
| BookingSchedulingService | Интервалы услуг, подбор сотрудников и цена позиций через `PricingFacade` (слои цены в `ResolvedBookingItem`). |
| BookingReservationService | Транзакция создания, блокировки слотов, календарь, заказ и начисления. |
| BookingMutationService | Редактирование клиента, заметок, цен и добавление товаров; перенос и жизненный цикл делегируются отдельным исполнителям. |
| BookingRescheduleService | Перенос интервалов и восстановление календарных событий при повторном открытии брони. |
| BookingClientController / BookingClientService | Просмотр, слоты, отмена и перенос по клиентской ссылке. Стратегия загружает запись один раз; при изменениях проверяется версия записи в транзакции. |
| BookingLifecycleService | Статусы, завершение, отмена и удаление с финансовыми последствиями. |
| BookingStatusStepWriter | Шаг истории статусов в транзакции операции: создание, смена статуса, завершение, отмена. |
| BookingSummaryReadService | Сводка списка записей: счётчики статусов, суммы, выручка по дням, следующий день и загрузка. |
| BookingSlotLockService / BookingWriteLockService | Блокировки сотрудников/дней и защита от устаревших изменений. |
| BookingHistoryReadService | История клиента по бренду и популярные услуги сотрудников для окна ручной записи; названия комплексов через ServiceCatalogFacade. |
| [CalendarFacade](../../src/modules/calendar/calendar.facade.ts) | Публичный API календарных событий и доступности. |
| CalendarAvailabilityService | Загрузка смен/событий и проверка доступности через вычислитель, включая причину недоступности времени (slot-check). |
| BlockIntervalService | Интервалы блокировки для проверки пересечений: повтор разворачивается на 90 дней. |
| CalendarCalculator | Чистая обработка повторений, блокировок и свободных интервалов. Приватен для CalendarModule. |
| CalendarViewFacade | Сборка HTTP-представления календаря с данными бронирований через публичные API. |

Подробности: [booking-write-flows.md](./booking-write-flows.md).

## Заказы, склад и зарплата

| Компонент | Ответственность |
| --- | --- |
| [OrdersFacade](../../src/modules/orders/orders.facade.ts) | Публичные операции заказов и координация исполнителей. |
| OrderCreationService | Создание черновика или атомарное создание и проведение продажи. Повторы сериализуются по ключу запроса. |
| OrderDraftMutationService | Редактирование и удаление черновиков, добавление товаров, аудит после commit. |
| OrderDraftService | Проверка каталога/продавцов/клиентов и подготовка строк заказа. |
| OrderPersistenceService | Поиск, блокировки заказов и запросов, версии и пересчёт итогов. Приватен для OrdersModule. |
| OrderProductTransitionService | Проведение, сторнирование и аннулирование с движениями склада и начислениями. |
| OrderBookingSyncService | Согласование заказа с завершением или отменой бронирования. |
| OrderReturnService | Частичные возвраты товаров и соответствующие складские/зарплатные изменения. |
| OrderPricingCalculator / OrderStateRules | Чистые расчёты и проверки состояния; приватны для OrdersModule. Общая арифметика строк находится в shared/money/line-pricing.ts. |
| OrderAuditService | Публикация событий аудита заказов. События в памяти процесса не являются durable outbox. |
| [InventoryFacade](../../src/modules/inventory/inventory.facade.ts) | Публичные операции склада. |
| InventoryReadService | Поиск документов (по номеру, накладной, поставщику, причине, товару, штрихкоду) и движений с причиной строки (документ, заказ, второй филиал); делегирование чтения остатков. |
| InventoryStockReadService | Страницы, счётчики и бланк остатков через InventoryStockView в БД; расход за 30 дней, прогноз «хватит на», мёртвый остаток (SQL расхода: `utils/inventory-usage.sql.ts`, его же берёт KPI). |
| OrderCaptionsService | Короткие подписи заказов для чужих списков (номер, клиент, визит), только чтение. |
| InventoryDocumentService / InventoryDocumentMovementService | Черновики, проведение/аннулирование документов и формирование движений. Тело проведения одно (`postInTransaction`): его вызывают «Провести» и сохранение с `post: true`; автор проведения и отмены пишется в документ. |
| InventorySalesService / InventorySaleReversalService | Движения продаж и возвратов. |
| InventoryBalanceLockService | Блокировка остатков перед изменением. |
| InventoryValuationCalculator / InventoryDocumentItemCalculator | Чистые расчёты остатков, себестоимости и строк документов. |
| [PayrollPeriodService](../../src/modules/payroll/periods/services/payroll-period.service.ts) | Периоды, расчёт, утверждение, оплата и корректировки. |
| PayrollCalculationService | Подготовка исходных данных, материализация начислений и результатов. |
| PayrollPeriodLockService | Защита пересекающихся периодов и проверка версии после получения блокировки. |
| StaffEarningsService | Доменные операции начислений; публичный API PayrollModule. |
| StaffEarningWriterService | Идемпотентная вставка начислений и проверка закрытых дат. |
| ProductSaleEarningReversalService | Сторнирование комиссий с учётом частичных возвратов. |
| StaffCompensationService | Планы оплаты, ставки и история условий. |
| PayrollCalculator / EarningCalculator | Чистые денежные расчёты, приватные для PayrollModule. |

## Доступ, каталог, аналитика и инфраструктура

| Компонент | Ответственность |
| --- | --- |
| AccessManagementFacade | Пользовательские операции доступа, generic invitations и grants. |
| AccessService / AccessAdministrationService | Чтение эффективных прав и изменение политик/участников с проверкой полномочий. |
| PermissionCalculator | Чистый расчёт permissions, overrides и зависимостей. |
| AuthService / PasswordResetService | Сессии/OAuth и отдельный сценарий сброса пароля. |
| SessionGuard | После проверки JWT берёт доступ пользователя из кэша доступа, отклоняет токены удалённого пользователя и выданные до отзыва сессий. |
| UserService | Пользователи и момент отзыва сессий (`sessionsRevokedAt`). |
| BrandService / LocationService | Бренды и филиалы. Изменения членства принадлежат AccessModule. |
| StaffService | Сотрудники, смены, выполняемые услуги и привязка профиля к доступу. |
| StaffStatusImpactService | `staff-insights`: что сделают деактивация, удаление и активация сотрудника. Только чтение; историю каждого домена отдаёт его владелец: `StaffBookingHistoryService` (bookings), `PayrollFacade.staffHasHistory`, `StaffSalesHistoryService` (orders), `LoyaltySellerHistoryService`, `ReviewsFacade.staffHasReviews`. |
| StaffPerformanceService | `staff-insights`: показатели мастера по R9 редизайна - выручка (его услуги в завершённых визитах + товары, где он продавец), визиты, клиенты, повторные клиенты, сравнение с прошлым периодом. Визиты считает `BookingsAggregatesService.staffPerformance`, товары - `OrdersAggregatesService.productSalesByStaff`; без фильтра мастеров отдаёт и выручку «Без мастера», вместе со строками она равна выручке `AnalyticsRevenueService`. Одно определение для карточек сотрудников и аналитики «Мастера». |
| StaffPayrollSummaryService | Зарплата мастера для карточки: начислено за диапазон, последняя выплата, итоги по периодам (`payroll/periods`). |
| StaffAnalyticsService | Метрики сотрудников и покрытия услуг; находится в `staff/analytics`, как аналитика остальных доменов. |
| ClientsService | Клиенты, запреты публичной записи и разрешение клиента для бронирования. |
| ClientListService | Список клиентов одним SQL: поиск, фильтры, вкладки-сегменты, сортировки, keyset-страницы экспорта, счётчики вкладок. Тот же поиск служит lookup в окне записи. |
| ClientActivityService / ClientActivitySubscriber / ClientActivityReconcileCron | Read model `ClientActivity` + `ClientSpend`: пересчёт клиента по событиям визитов и заказов, ночная сверка прошедших «следующих записей» и брендов с удалёнными или восстановленными филиалами. |
| ServiceCatalogReadService / ServiceCatalogItemFactory | Выбор страницы из ServiceCatalogView и построение карточек из данных владельцев. |
| [ServiceCatalogFacade](../../src/modules/services/catalog/service-catalog.facade.ts) | Единый публичный API чтения каталога для других доменов. |
| ServiceReadService / ServiceBundleReadService | Приватное чтение услуг и бандлов в ServiceCatalogModule. |
| ServiceCategoriesService | Чтение и изменение категорий, аудит; используется каталогом. |
| ServiceWriteService / ServiceBundleWriteService | Запись услуг и бандлов, статусы, удаление и аудит; не экспортируются. |
| ServicesAnalyticsService | Виджеты услуг через агрегаты бронирований; дочерний сценарий ServicesModule. |
| ProductsService | Товары, категории и настройки товаров по филиалам. |
| DashboardFacade / DashboardContextService | Координация виджетов и загрузка необходимых агрегатов. |
| OverviewAttentionService | Сводит доступные пункты внимания и состояние настройки филиала через публичные API доменов. |
| DashboardWidgetFactory / DashboardMetricFactory / DashboardSeriesFactory / DashboardBucketFactory | Построение представлений и календарных интервалов без обращений к БД. |
| BookingsAggregatesService / OrdersAggregatesService | Read models аналитики принадлежащих им доменов. |
| AuditService / AuditRenderer | Хранение/чтение аудита и локализованное представление событий. |
| NotificationsService / EmailChannel / EmailRenderer | Обработка событий уведомлений, доставка email и рендеринг шаблонов. |
| FilesService | Метаданные файлов и интеграция с хранилищем. |
| [BillingFacade](../../src/modules/billing/billing.facade.ts) | Публичный API биллинга для доменов CRM: старт подписки бренда, проверка лимита мест и филиалов, доступность онлайн-записи, отмена заявок при удалении бренда. |
| BillingPlanService / BillingSettingsService | Тарифы, версии цен по странам и настройки биллинга с кэшем в Redis. |
| SubscriptionService / SubscriptionEventService / SubscriptionNoticeService | Чтение подписки и блокировка `withLock` (транзакция, `FOR UPDATE`, сброс кэша), журнал событий, отметки отправленных напоминаний. |
| SubscriptionStartService / SubscriptionPeriodService / SubscriptionPlanService / SubscriptionTermsService | Операции над подпиской: старт и бэкфилл, продление периода, смена тарифа, триал, страна, приостановка. |
| SubscriptionPaymentService / PaymentRequestService / PaymentConfirmationService / ManualPaymentService | Чтение платежей; создание и отмена заявок; подтверждение и применение оплаты; ручные оплаты и бесплатные продления админа. |
| SubscriptionAccessService | Вычисляемое состояние подписки, действующие лимиты и каталог цен с кэшем. |
| PaymentProviderRegistry | Платёжные провайдеры (`OFFLINE`, `COMPLIMENTARY`; позже bePaid) за единым интерфейсом `PaymentProvider`. |
| BillingUsageService | Подсчёт сотрудников и филиалов через StaffService и LocationService. |
| BrandSubscriptionQueryService / BrandPaymentRequestService / BrandPlanChangeService / UserSubscriptionStatesService | Раздел «Подписка» владельца: экран и история, заявки на оплату, смена тарифа, состояния брендов пользователя (BillingOwnerModule). |
| AdminSubscriptionsQueryService / AdminSubscriptionLifecycleService / AdminSubscriptionBillingService / AdminSubscriptionPaymentsService / AdminBillingPlansService | Админка платформы: поиск и карточка подписки, жизненный цикл, тариф и оплаты, платежи, тарифы (BillingAdminModule). |
| PaymentMailService / SubscriptionNoticeMailService / BillingLinkService | Письма биллинга о платежах и окончании доступа, ссылки на экран оплаты (BillingMailModule). |
| SubscriptionNoticesCron / SubscriptionPaymentsCron | Напоминания об окончании доступа и истечение заявок (BillingJobsModule). |
| MoneyUtils / UnitCostUtils / QuantityUtils / TimeUtils / XlsxUtils | Статические утилиты, не DI-сервисы. |

Иерархия модулей и восстановление SQL view: [services-catalog.md](./services-catalog.md).
