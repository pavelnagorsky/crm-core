# Карта компонентов

Актуализировано 2026-12-20. Начинай с публичного API домена, затем переходи к исполнителю конкретной операции. Экспортируемые провайдеры перечислены в соответствующем NestJS-модуле; расположение файла само по себе не делает его публичным.

## Бронирования и календарь

| Компонент | Ответственность |
| --- | --- |
| [BookingsFacade](../../src/modules/bookings/bookings.facade.ts) | Публичные операции чтения, настройки и изменения бронирований. |
| [BookingCommands](../../src/modules/bookings/booking-commands.ts) | Публичное и ручное создание: поиск повтора по ключу запроса, подготовка и одна транзакция записи. |
| BookingSelectionService | Выбор услуг/bundle через публичный API каталога; превью цены через `PricingFacade`. |
| BookingSchedulingService | Интервалы услуг, подбор сотрудников и цена позиций через `PricingFacade` (слои цены в `ResolvedBookingItem`). |
| BookingCreatePreparation / VisitGuards / BookingStore | Всё для новой записи без транзакции (услуги, мастера, цены, клиент по телефону); проверки под блокировками (лимиты акций, абонементы, слоты, клиент); запись брони с продажей, товарами и оплатой. Порядок блокировок - в CLAUDE.md, «Lock order». |
| BookingMutationService | Редактирование клиента, заметок, цен и добавление товаров; перенос и жизненный цикл делегируются отдельным исполнителям. |
| BookingCompositionService / BookingRepricingService | Состав существующей записи (добавить и убрать услуги) и пересчёт цен позиций. |
| BookingBulkActionsService | Подтверждение и отмена нескольких записей: каждая отдельным шагом, отказ уходит в `skipped`. |
| BookingPaymentService | Оплата визита: завершение начатого визита, проведение товаров и запись оплаты через `PaymentsFacade` в транзакции вызывающего. |
| BookingRescheduleService | Перенос интервалов и восстановление календарных событий при повторном открытии брони. |
| PublicClientBookingController / BookingClientService | Просмотр, слоты, отзыв, отмена и перенос по клиентской ссылке (контроллер в booking-channels). Изменения идут до срока филиала (`clientChangesEnabled`, `clientChangeNoticeMinutes`); при изменениях проверяется версия записи в транзакции. |
| BookingLifecycleService | Статусы, завершение, отмена и удаление с финансовыми последствиями. |
| BookingStatusStepWriter | Шаг истории статусов в транзакции операции: создание, смена статуса, завершение, отмена. |
| BookingSummaryReadService | Сводка списка записей: счётчики статусов, суммы, выручка по дням, следующий день и загрузка. |
| StaffDayLock (calendar) / BookingSlotLockService / BookingWriteLockService | Блокировка «сотрудник + день», перепроверка времени под ней и защита от устаревших изменений. |
| BookingHistoryReadService | История клиента по бренду и популярные услуги сотрудников для окна ручной записи; названия комплексов через ServiceCatalogFacade. |
| [CalendarFacade](../../src/modules/calendar/calendar.facade.ts) | Публичный API календарных событий и доступности. |
| CalendarAvailabilityService | Загрузка смен/событий и проверка доступности через вычислитель, включая причину недоступности времени (slot-check). |
| BlockIntervalService | Интервалы блокировки для проверки пересечений: повтор разворачивается на 90 дней. |
| CalendarCalculator | Чистая обработка повторений, блокировок и свободных интервалов. Приватен для CalendarModule. |
| CalendarViewFacade | Сборка HTTP-представления календаря с данными бронирований через публичные API. |

Подробности: [booking-write-flows.md](./booking-write-flows.md).

## Групповые занятия

`GroupSessionsModule` владеет занятиями, сериями, постоянными участниками и листом ожидания; записи участников - в
bookings. План: [companies-groups-tech](../companies-groups-tech.md), контракт: [group-sessions-api](../group-sessions-api.md).

| Компонент | Ответственность |
| --- | --- |
| [GroupSessionsFacade](../../src/modules/group-sessions/group-sessions.facade.ts) | Занятие для записи и по id, онлайн-список и список для переноса, данные для зарплаты, блокировка мест (`lockForSeats`, шаг 3a), свободные места, занятия, которые требуют внимания. |
| [GroupSeriesFacade](../../src/modules/group-sessions/group-series.facade.ts) | Серия и её постоянные участники: вступление, выход, удержание участника на время записи, занятия серии (`sessionsFrom`, `sessionIds`), открытие занятий после записи участников, серия для сообщений клиенту. |
| [GroupWaitlistFacade](../../src/modules/group-sessions/group-waitlist.facade.ts) | Лист ожидания: вступление, очередь, закрытие записи листа; отсечка автозаписи (`isOpen`, `openUntil`). |
| GroupSessionOccupancyService | `GroupSessionOccupancyModule`, только чтение: время, которое держат занятия (`listHeld`), занятия для календаря (`listScheduled`), гости в листе (`waiting`), филиалы с будущими занятиями (`locationIdsWithUpcoming`), число будущих занятий филиала. |
| GroupSessionCreateService / GroupSessionUpdateService / GroupSessionCancelService | Создание, правка и отмена занятий («только это» и «это и следующие»), с проверкой занятости тренера и событиями занятия. |
| GroupSeriesGenerator / GroupSessionsCron | Новые занятия серий наперёд и событие `group-series.extended`. |
| GroupParticipantsSubscriber / GroupParticipantsSyncService / GroupParticipantsCron | bookings: приводят активные записи занятия к его состоянию (время, тренер, отмена), записывают постоянных участников на новые занятия (`GroupSeriesFillService`); почасовая сверка - `warn` на каждое исправление. |
| GroupSeatsService / GroupParticipantService / GroupSeriesEnrollmentService | bookings: места под блокировкой занятия, места и перенос участника, постоянная запись и выписка. |
| WaitlistEnrollmentSubscriber / WaitlistEnrollmentService / GroupWaitlistJoinService | bookings: автозапись первого в листе, когда освобождаются места; вступление гостя в лист. |
| GroupSessionWindowService / PublicGroupSessionsService / WaitlistGuestService | bookings: окно занятия в кабинете, публичное расписание по дням, страница гостя листа ожидания. |

## Заказы, склад и зарплата

| Компонент | Ответственность |
| --- | --- |
| [OrdersFacade](../../src/modules/orders/orders.facade.ts) | Публичные операции заказов и координация исполнителей. |
| OrderCreationService | Создание черновика или атомарное создание и проведение продажи. Повторы сериализуются по ключу запроса. |
| OrderDraftMutationService | Редактирование и удаление черновиков, добавление товаров, аудит после commit. |
| OrderDraftService | Проверка каталога/продавцов/клиентов и подготовка строк заказа. |
| OrderPersistenceService | Поиск, блокировки заказов и запросов, версии и пересчёт итогов. Приватен для OrdersModule. |
| OrderProductTransitionService | Проведение, сторнирование и аннулирование с движениями склада; начисления делает `payroll-sync` по событию. |
| OrderBookingSyncService | Согласование заказа с завершением или отменой бронирования. |
| OrderReturnService | Частичные возвраты товаров: складские движения и возврат денег. |
| OrderPricingCalculator / OrderStateRules | Чистые расчёты и проверки состояния; приватны для OrdersModule. Общая арифметика строк находится в shared/money/line-pricing.ts. |
| OrderEvents | Публикация доменных событий заказа в транзакции операции вместе с аудитом. |
| [InventoryFacade](../../src/modules/inventory/inventory.facade.ts) | Публичные операции склада. |
| InventoryReadService | Поиск документов (по номеру, накладной, поставщику, причине, товару, штрихкоду) и движений с причиной строки (документ, заказ, второй филиал); делегирование чтения остатков. |
| InventoryStockReadService | Страницы, счётчики и бланк остатков через InventoryStockView в БД; расход за 30 дней, прогноз «хватит на», мёртвый остаток (SQL расхода: `utils/inventory-usage.sql.ts`). |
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
| PayrollSourceSyncService / PayrollEarningsSubscriber | `payroll-sync`: по событиям визита, заказа, оплаты и счёта лояльности приводит начисления источника к его текущему состоянию через `PayrollFacade`; повтор и порядок событий не важны. |
| EarningPlacementPolicy / PayrollCorrectionPreviewService | Закрытый период не меняется: правка идёт корректировкой в открытый день. Предпросмотр корректировок до сохранения изменения (`POST .../payroll/correction-preview`). |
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
| StaffScheduleService | `staff`: действующие смены (`effectiveShifts`, `WorkShift`): своя смена человека или ресурса, у ресурса без смены - часы филиала. Кэш расписания, `previewWorkShifts` для проверки конфликтов часов, `listPeopleShifts` для зарплаты. |
| StaffCreationService | `staff`: создание карточек - человек или несколько ресурсов с номерами («Пул 4», «Пул 5»), услуги нового ресурса по умолчанию, назначение новой услуги ресурсов всем ресурсам филиала (`assignAllResources`). |
| StaffSeatsService | `staff`: места тарифа - активные карточки с услугами, проверка лимита при первой услуге. |
| LocationHoursService | `location/hours`: неделя и особые часы филиала (таблицы `LocationHoursDay`, `LocationHoursOverride`), свой кэш `LOCATION_HOURS`, часы по датам (`byDate`), закрытые даты (`closedDates`), «есть часы с сегодня» (`hasHoursFrom`). |
| LocationOpennessService | `booking-channels`: одно правило «филиал принимает запись» для публикации, списков филиалов сети и экрана запуска. «Филиал работает» - правило `hasWork`: смена исполнителя с сегодня, ресурс с услугой при часах филиала или будущее занятие; экран запуска берёт ответ у `launchFacts`. |
| StaffStatusImpactService | `staff-insights`: что сделают деактивация, удаление и активация сотрудника. Только чтение; историю каждого домена отдаёт его владелец: `StaffBookingHistoryService` (bookings), `PayrollFacade.staffHasHistory`, `StaffSalesHistoryService` (orders), `LoyaltySellerHistoryService`, `ReviewsFacade.staffHasReviews`. |
| StaffPerformanceService | `staff-insights`: показатели мастера по R9 редизайна - выручка (его услуги в завершённых визитах + товары, где он продавец), визиты, клиенты, повторные клиенты, сравнение с прошлым периодом. Визиты считает `BookingsAggregatesService.staffPerformance`, товары - `OrdersAggregatesService.productSalesByStaff`; без фильтра мастеров отдаёт и выручку «Без мастера», вместе со строками она равна выручке `AnalyticsRevenueService`. Одно определение для карточек сотрудников и аналитики «Мастера». |
| ResourceInsightsService | `staff-insights`: загрузка и выручка ресурсов за период (`GET staff-insights/resources`). Загрузку считает `OccupancyReadService` со `scope: RESOURCES`, выручку и визиты - `ResourceAggregatesService` (строки вида RESOURCE, группировка по `bi."staffId"`). Выгрузка - `ResourceExportFactory` по образцу отчётов аналитики (`reportSheetFile`, лист «Отчёт»: период и блок «Ресурсы»), данные - `ResourceInsightsService.report`. |
| StaffPayrollSummaryService | Зарплата мастера для карточки: начислено за диапазон, последняя выплата, итоги по периодам (`payroll/periods`). |
| ClientsService | Клиенты, запреты публичной записи и разрешение клиента для бронирования. |
| ClientListService | Список клиентов одним SQL: поиск, фильтры, вкладки-сегменты, сортировки, keyset-страницы экспорта, счётчики вкладок. Тот же поиск служит lookup в окне записи. |
| ClientActivityService / ClientActivitySubscriber / ClientActivityReconcileCron | Read model `ClientActivity` + `ClientSpend`: пересчёт клиента по событиям визитов и заказов, ночная сверка прошедших «следующих записей» и брендов с удалёнными или восстановленными филиалами. |
| ServiceCatalogReadService / ServiceCatalogItemFactory | Выбор страницы из ServiceCatalogView и построение карточек из данных владельцев. |
| [ServiceCatalogFacade](../../src/modules/services/catalog/service-catalog.facade.ts) | Единый публичный API чтения каталога для других доменов. |
| ServiceReadService / ServiceBundleReadService | Приватное чтение услуг и бандлов в ServiceCatalogModule. |
| ServiceCategoriesService | Чтение и изменение категорий, аудит; используется каталогом. |
| ServiceWriteService / ServiceBundleWriteService | Запись услуг и бандлов, статусы, удаление и аудит; не экспортируются. |
| BookingsReportService / SourcesReportService / ClientsReportService / ServicesReportService / ProductsReportService / StaffReportService | Отчёты филиала (`GET .../analytics/*`) у владельцев тем; данные из агрегатов и `DashboardRangeService`. |
| ProductsService | Товары, категории и настройки товаров по филиалам. |
| AnalyticsOverviewService / AnalyticsWeekService / AnalyticsDataSinceService / AnalyticsRevenueService / FinanceSummaryService / LocationLoyaltyAnalyticsService | `dashboard`: обзор, неделя, первый день с данными, выручка по видам, деньги по способам, сертификаты, абонементы и бонусы филиала. |
| OverviewAttentionService | Сводит доступные пункты внимания через публичные API доменов. |
| LocationSetupService | Экран запуска филиала: шаги до первой записи, страница записи и рекомендации с решениями. Выполненное берётся из данных; «филиал работает» и блокер публикации - у `LocationOpennessService.launchFacts`. |
| DashboardRangeService / DashboardMetricFactory / DashboardBucketFactory | Период и список филиалов отчёта (с первого дня данных), метрики с ростом и календарные интервалы без обращений к БД. |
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
| PaymentCompletionService | Единственный путь сделать платёж `PAID` и выдать купленное: тариф, ИИ или нашу услугу. |
| OnlineProviders / PaymentPageService / SettlementService | Платёжные сервисы за общим интерфейсом `OnlinePaymentProvider` (`payments/online`): открыть страницу оплаты, узнать исход у самого сервиса. Названия сервисов - только в `payments/providers/<code>` и `online-providers.module.ts`. |
| ProviderOperationService / ReceivedMoneyService / MoneyAcceptanceService | Операции у платёжных сервисов; пришедшие деньги, которые сначала записаны, потом засчитаны; правила, когда деньги нельзя засчитать. |
| ProviderWebhookService / PreAuthorizationService / OnlinePaymentCheckService | Уведомления сервисов, ответ на «можно ли списать», проверка оплаты по требованию. Сверка без уведомлений - `PaymentReconcileCron`. |
| BillingUsageService | Подсчёт сотрудников и филиалов через StaffSeatsService и LocationService. |
| BrandSubscriptionQueryService / BrandPaymentRequestService / BrandPlanChangeService / UserSubscriptionStatesService | Раздел «Подписка» владельца: экран и история, заявки на оплату, смена тарифа, состояния брендов пользователя (BillingOwnerModule). |
| AdminSubscriptionsQueryService / AdminSubscriptionLifecycleService / AdminSubscriptionBillingService / AdminSubscriptionPaymentsService / AdminBillingPlansService | Админка платформы: поиск и карточка подписки, жизненный цикл, тариф и оплаты, платежи, тарифы (BillingAdminModule). |
| PaymentMailService / SubscriptionNoticeMailService / BillingLinkService | Письма биллинга о платежах и окончании доступа, ссылки на экран оплаты (BillingMailModule). |
| SubscriptionNoticesCron / SubscriptionPaymentsCron | Напоминания об окончании доступа и истечение заявок (BillingJobsModule). |
| MoneyUtils / UnitCostUtils / QuantityUtils / TimeUtils / XlsxUtils | Статические утилиты, не DI-сервисы. |

## Лояльность

Сертификаты, абонементы и бонусы. Контракты: [этап 1](../loyalty-stage1-api.md), [этап 2](../loyalty-stage2-api.md), [этап 3](../loyalty-stage3-api.md). HTTP кабинета (папки `loyalty-abonements`, `loyalty-certificates`, `loyalty-cabinet`) собирает `LoyaltyCabinetModule`, публичные страницы - `LoyaltyPublicModule`.

| Компонент | Ответственность |
| --- | --- |
| [LoyaltyFacade](../../src/modules/loyalty/loyalty.facade.ts) | Публичный API лояльности для других модулей: продажа счёта, чтение, шаблоны и правила. |
| LoyaltyLedgerFacade | Записи журнала, общие для всех типов счетов: оплаты, сторно продажи, сгорание, продление, смена клиента, аннулирование с возвратом. Работает в транзакции вызывающего и блокирует счета. |
| BonusLedgerFacade | Бонусные счета и строки журнала для `loyalty-bonuses` и уведомлений: блокировки счетов, строки покупок, ручные и сгорания, отметки уведомлений. |
| LoyaltyTemplatesFacade / LoyaltyAudienceFacade | Чтение шаблонов сертификатов и абонементов; факты лояльности для аудитории разовой рассылки (только чтение). |
| ClientBonusView | Бонусы и уровень глазами клиента: форма записи и «Мои записи». |
| BonusProgramFacade | Бонусная программа бренда и её уровни; единственный владелец их таблиц. Модуль без импортов: цены и лояльность читают программу без механики покупок. |
| PurchaseSyncService | Покупка визита или продажи и её бонусы: приводит покупку и строки к текущему состоянию источника (начисление, приветственные и реферальные, повышение и откат уровня). |
| BonusDailyService / BonusLevelRecountService | Ежедневная работа программы (сгорание, пересмотр уровней, уведомления за 14 дней) и пересчёт уровней после сохранения программы. |
| AbonementOperationsService / AbonementVisitsService | Ручные операции над абонементом (заморозка, передача, продление, списание, «Вернуть») и списание визитов по состоянию записи. |
| AccountOperationsService / CertificateOperationsService | Операции кабинета, общие для всех типов счетов (клиент, срок, аннулирование с возвратом), и их сертификатная часть. |
| PublicLoyaltyService | Сертификаты глазами гостя: по ссылке и по подтверждённому телефону. |

## Рассылки

`MailingsModule`. Контракт: [mailings-api](../mailings-api.md).

| Компонент | Ответственность |
| --- | --- |
| MailingOverviewService / MailingStatsService | Экран «Рассылки» и отчёт сценария или разовой рассылки: отправлено, доставлено, пропущено, записи по последнему касанию. |
| MailingScenarioPassService | Ежедневный проход сценариев по филиалу: поводы решаются по одному, каждый в своей короткой транзакции. |
| MailingDispatchService | Одно сообщение в транзакции вызывающего: клиент блокируется (`mailing-client`), затем сообщение ставится в очередь со ссылкой или фиксируется пропуск с причиной. |
| MailingAudienceService / MailingCampaignSenderService | Кому уходит разовая рассылка сейчас и отправка пачками по 500 клиентов. |
| MailingLinksService | Ссылка `/r/<code>` сообщения рассылки. |

## Цены, акции и уведомления

| Компонент | Ответственность |
| --- | --- |
| [PricingFacade](../../src/modules/pricing/pricing.facade.ts) | Единственное место, где считается цена строки продажи: цены, наценки и акции. |
| PricingSnapshotService / PricingContextService | Загрузка данных филиала для движка цен и факты для акций и скидок клиента на сессию. |
| PriceRulesService | Операции кабинета над правилами цен (наценки и акции); таблица принадлежит pricing. |
| PriceChangeApplier / PriceChangeCron | Применение изменений цен по расписанию; движок читает назначенные цены по дате, поэтому сроки крона на цены не влияют. |
| [ClientNotificationsFacade](../../src/modules/client-notifications/client-notifications.facade.ts) | Что другие модули просят у клиентских уведомлений: настройки, ссылки, журнал SMS, SMS сертификата, ожидающее уведомление об изменении мастера. |
| SmsOutboxService / SmsConnectionFacade | SMS ставится в очередь вместе со строкой журнала; подключение SMS-сервиса филиала. |
| StaffNotificationsSubscriber / StaffNotificationService | Уведомления сотрудникам (колокол и письмо) из доменных событий; получатели - по аудитории, доступу и настройкам. Контракт: [staff-notifications-api](../staff-notifications-api.md). |
| GuestPageService | «Мои записи и бонусы» клиента: собирает ответ из модулей записей, лояльности и каналов. Контракт: [guest-page-api](../guest-page-api.md). |
| PhoneVerificationService / VerifiedPhoneService | Подтверждение телефона онлайн-записи по SMS; подтверждённый номер принадлежит платформе, не клиенту. Контракт: [phone-verification-api](../phone-verification-api.md). |
| DomainEventPublisher / DomainEventRelay / DomainEventsFacade | Публикация события в транзакции, передача подписчикам и чтение состояния доставки. Правила - в CLAUDE.md, «Operations and reactions». |

## Номера, карточка клиента и импорт

| Компонент | Ответственность |
| --- | --- |
| BrandCounterService | Номера бренда: по одной строке `BrandCounter` на вид (`BOOKING`, `ORDER`, `INVENTORY_DOCUMENT`, `CERTIFICATE`, `ABONEMENT`), в отдельной строке, чтобы продажа не блокировала `Brand`. `next` и `nextForLocation` берутся в транзакции перед вставкой записи (место в порядке блокировок - CLAUDE.md, «Lock order»). |
| ClientStatsService / ClientHistoryService | `client-card`: статистика и история клиента по всем активным филиалам бренда. Каждый домен читает свои таблицы, эти сервисы только собирают ответ. Контракт: [client-card-api](../client-card-api.md). |
| ProductImportService | Товары из файла Excel: предпросмотр без записи и импорт того, что показал предпросмотр. Контракт: [product-import-api](../product-import-api.md). |

Иерархия модулей и восстановление SQL view: [services-catalog.md](./services-catalog.md).

## Telegram-бот команды

`TelegramModule` не знает, как получаются уведомления, карточки записей и ответы ИИ: владельцы регистрируют сборщик, а он
показывает готовое и остаток запросов к ИИ. Контракт с ботом -
[telegram-bot-api.md](../telegram-bot-api.md).

| Компонент | Ответственность |
| --- | --- |
| [TelegramCardsService](../../src/modules/telegram/services/telegram-cards.service.ts) | Единственный экспорт: живые связи людей, регистрация сборщиков, создание карточек с задачами в одной транзакции, перерисовка карточек записи, своя карточка. |
| TelegramConnectService / TelegramLinksService | Подключение по одноразовой ссылке (блокировки: человек, потом Telegram), замена, отключение, текущий бизнес. Связь мертва после сброса пароля. Администратор платформы выбирает любой бизнес. |
| TelegramSessionService | Всё для одного обновления бота: токен на 10 минут, бизнесы, филиалы и права. Причина закрытия - `BillingFacade.closedReason`. |
| TelegramCardQueueService / TelegramCardSender / TelegramOutboxClient | Очередь `telegram-card` (одна задача на карточку одновременно), решение отправить, исправить или закрыть, вызов бота. |

## ИИ: агенты (MCP) и диалог в Telegram

Модули-каналы поверх доменов: `mcp` -> `assistant-tools`, `oauth-server` (фасад); `assistant-chat` -> `assistant-tools`, `ai-allowance`, `telegram`. Доменные модули их не импортируют,
это проверяет правило `no-restricted-imports` в `.oxlintrc.json`. API - [mcp-api.md](../mcp-api.md).

| Компонент | Ответственность |
| --- | --- |
| OAuthConnectionsFacade | `oauth-server`: единственный экспорт. `resolveActive(cid)` - рабочее подключение из кэша `ai.connection:<id>` или null (отключено, истёк предел жизни, сброс пароля после создания); `verifyAccessToken` - рабочее подключение по токену MCP или null; `resourceMetadataUrl` для 401; `actingUser` - живые права человека, урезанные `narrowClaims` для подключения бренда; `touch` - «Последний запрос» не чаще раза в 10 минут; `countBrandsWithLiveConnection` для статистики админа. |
| OAuthAuthorizeService / OAuthClientService / CimdFetcher | `oauth-server`: начало подключения, программы CIMD (документ по https-адресу `client_id`, скачивание с закреплением проверенного адреса) и DCR (`OAuthClient`). |
| OAuthConsentService / AiConsentAccessService | `oauth-server`: экран согласия. Чтение запрос ни за кем не закрепляет, его закрепляет «Разрешить»; код после него живёт 60 секунд. Бренд и филиалы должны быть активны. Что можно подключить и какие разделы увидит агент и что сможет менять (`actions`) - из прав, урезанных `narrowClaims`. |
| OAuthTokenService / OAuthCodeExchangeService / OAuthRefreshRotationService / McpAccessTokens | `oauth-server`: `OAuthTokenService` выбирает grant. Обмен кода: подключение создаётся здесь, прежнее той же программы того же человека к тому же бренду отключается, повтор кода отключает подключение. Замена refresh-токена: прежний токен в течение минуты - повтор, позже - кража, подключение отключается. `McpAccessTokens` - выпуск и проверка токена MCP (свой секрет, отличный от кабинетного, проверка при старте). |
| AiConnectionService / AiConnectionCleanupService | `oauth-server`: списки бренда и админа, отключение; ночная чистка (`oauth-server.cleanup`, 03:40) - `AiConnectionCleanupService`. |
| McpAuthGuard / McpContextService | `mcp`: токен MCP (свой секрет, `aud` и `iss` = `MCP_PUBLIC_URL`), живые права человека, урезанные по подключению; остановленный бренд (`BillingFacade.isBrandBlocked`). |
| McpProtocolService | `mcp`: протокол на SDK без сессий, `tools/list` и `tools/call` через `ToolExecutor`. |
| ToolExecutor / ToolRateLimiter | `assistant-tools`: видимость, вход, права, лимиты (чтение - в минуту и в сутки; изменения - 100 в сутки на подключение, из них 30 отмен и переносов), журнал. Инструменты-действия (`tools/actions`) пишут через входы доменов с теми же правилами, что кабинет: `BookingCommands.createManualOutcome`, `BookingsFacade` (перенос, статус, отмена), `CalendarFacade`, `ReviewsFacade.saveFirstReply`; читают через `CalendarViewFacade`, `StaffService`, `ClientNotificationsFacade`. [assistant-tools.md](../assistant-tools.md). |
| AssistantAskService / AssistantRequestsService | `assistant-chat`: вопрос (слова, право, расход, задание в очередь одной транзакцией) и его жизнь дальше: взят, отвечен, остановлен, брошен. Конец пишется один раз, вопрос без ответа возвращается в лимит. |
| AssistantWorkerService / AssistantDialogService | `assistant-chat`: очередь вопросов; шаги модели и инструменты с правами человека. Поставщик ИИ - за `AiModel` (`OpenAiChatModel`), телефоны и почта модели не показываются (`hideContacts`). |
| AssistantActionsService | `assistant-chat`: действие, которое ИИ предложил, и нажатия под ним. Выполняется один раз с правами на момент нажатия. |
| AiAllowanceService / AiSettings | `ai-allowance`: вход ко всем функциям ИИ: можно ли, сколько осталось, взять запрос и вернуть. Администратор Klendo не считается. |
| AiSpendingService / AiSpendingReportService | `ai-allowance`: сколько стоил ИИ, пауза функции на дневном потолке (событие `ai.paused`), отчёт для Админки. |
| AiNoticesService | `ai-allowance`: предупреждения владельцу, что запросы к ИИ кончаются, каждое один раз. Событие `ai.notice-due` слушают `staff-notifications` и письма (`AiNoticeMailSubscriber`). |
| AssistantUsageService | `assistant-chat`: расход запросов бизнеса по людям. |
