# Владение Доменами

Этот файл фиксирует, какой сервис считается владельцем каждой области данных. Сервис читает чужой домен только через публичный API владельца, если в коде не описано транзакционное исключение.

## Таблица Владения

| Данные                                                                                | Основной владелец                                            | API для других модулей                                                                     | Заметки                                                                                   |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `User`                                                                                | `UserService`                                                | `UserService`                                                                              | Auth использует это для регистрации и поиска пользователя.                                |
| `RefreshToken`, `PasswordResetCode`                                                   | `AuthService`, `PasswordResetService`                        | `AuthService`                                                                              | Очистка просроченных refresh token вынесена в `AuthCleanupService`.                       |
| `OAuthClient`, `OAuthAuthorizationRequest`, `AiConnection`, `AiConnectionLocation` | `oauth-server` (`OAuthClientService`, `OAuthAuthorizeService`, `OAuthConsentService`, `OAuthCodeExchangeService`, `OAuthRefreshRotationService`, `AiConnectionService`) | `OAuthConnectionsFacade` (только `mcp`) | Klendo как OAuth-сервер для ИИ-агентов, `docs/mcp-api.md`. Ночная чистка - `AiConnectionCleanupService`. Таблицу `RefreshToken` кабинета не трогает. |
| `TelegramLink`, `TelegramLinkToken`, `TelegramCard` | `telegram` (`TelegramConnectService`, `TelegramLinksService`, `TelegramCardsService`, `TelegramCardSender`) | `TelegramCardsService` | Бот команды, `docs/telegram-bot-api.md`. Чистка - `TelegramCleanupCron`: ссылки раз в час, карточки через 14 дней. |
| `AssistantToolCall`, `AiUsageDaily` | `assistant-tools` (`ToolExecutor`, `AiUsageService`) | Нет | Журнал вызовов 90 дней и бессрочные дневные итоги для статистики Админки. |
| `AssistantRequest`, `AssistantAction` | `assistant-chat` (`AssistantAskService`, `AssistantRequestsService`, `AssistantActionsService`) | Нет | Диалог с ИИ в Telegram, `docs/telegram-bot-api.md`. Тексты стираются через 30 дней, брошенные вопросы и действия закрывает `AssistantChatCron`. |
| `AiAllowanceUse` | `ai-allowance` (`AiAllowanceService`) | `AiAllowanceService` | Сколько запросов израсходовал бизнес за период по каждой функции ИИ (`AiFeature`). Доступ и лимит считает `billing` (`BillingFacade.aiAccess`). |
| `AiSpendingDaily` | `ai-allowance` (`AiSpendingService`) | `AiSpendingService` | Сколько ИИ стоил Klendo по дням, функциям и брендам; дневной потолок. Без связи с брендом: удалённый бренд расход не отменяет. |
| `AiNotice` | `ai-allowance` (`AiNoticesService`) | Нет | Что владельцу уже сказали об ИИ: строка не даёт сказать второй раз. |
| `Brand`                                                            | `BrandService`                                               | `BrandService`                                                                             | После изменения доступа сбрасывается кэш доступа.                                         |
| `Location`                                                      | `LocationService` / guards доступа                           | `LocationService`                                                                          | Членство и permissions принадлежат AccessModule.                 |
| `BrandMembership`, `LocationMembership`, permission overrides, `AccessInvitation`, grants | `AccessModule` | `AccessService`, `AccessAdministrationService` через `AccessManagementFacade` | Изменения выполняются с проверкой актуальных прав под блокировкой. |
| `Client`                                                                              | `ClientsService`                                             | `ClientsService`                                                                           | Booking/order flow должны резолвить клиента через `ClientsService`. Привлечение клиента (`acquisition*`) записывается через `recordAcquisition`, `syncAcquisitionSource`, `clearAcquisitionBooking` в транзакции записи. |
| `ClientActivity`, `ClientSpend` | `ClientActivityService` (ClientsModule) | `ClientListService` (список, экспорт, счётчики вкладок) | Read model списка клиентов: визиты, последний визит и мастер, следующая запись, даты «спит» и «ушёл», траты по валютам. Пишет только `ClientActivitySubscriber` (очередь `clients.activity`, события визитов и заказов) и ночная сверка `ClientActivityReconcileCron`; каждый раз клиент пересчитывается целиком из визитов и продаж под его subject lock. `Client.birthMonthDay` (MMDD) пишет `ClientsService` вместе с датой рождения. |
| `ServiceCategory` | `ServiceCategoriesService` | `ServiceCatalogFacade` для каталога бронирования | Категории управляются в ServiceCategoriesModule. |
| `Service` | `ServiceReadService`, `ServiceWriteService` | `ServiceCatalogFacade` | Чтение приватно для каталога; запись приватна для ServiceWriteModule. |
| `ServiceBundle`, `ServiceBundleItem` | `ServiceBundleReadService`, `ServiceBundleWriteService` | `ServiceCatalogFacade` | Чтение приватно для каталога; запись и проверка состава находятся в ServiceBundleWriteModule. |
| `Staff`, `StaffShift`, `StaffService`                              | `StaffService`                                               | `StaffService`                                                                             | Export-помощники остаются внутри Staff module.                                  |
| `CalendarEvent`, `CalendarEventCancelledOccurrence`                                   | `CalendarFacade` facade, реализация в calendar sub-services | `CalendarFacade`                                                                          | `CalendarCalculator` приватный для Calendar и не экспортируется.                      |
| `Booking`, `BookingItem`, `BookingItemPriceAdjustment`, `BookingTrafficTouch`, `BookingStatusStep`                                       | `BookingsFacade` facade, реализация в booking sub-services  | `BookingsFacade`, `BookingCommands`, `BookingCalendarReadService` где экспортированы | Создание, мутации и чтение разделены внутри модуля.                                       |
| `GroupSession`, `GroupSeries`, `GroupSeriesMember`, `GroupWaitlistEntry` | Сервисы `GroupSessionsModule` (`GroupSessionStore`, `GroupSeriesGenerator`, `GroupSessionLocks`) | `GroupSessionsFacade` (занятие, онлайн-список, блокировка мест), `GroupSeriesFacade` (постоянные участники, занятия серии), `GroupWaitlistFacade` (лист ожидания и его отсечка); только чтение - `GroupSessionOccupancyService` (`GroupSessionOccupancyModule`) | Групповые занятия, серии, постоянные участники и лист ожидания ([план](../companies-groups-tech.md), [API](../group-sessions-api.md)). `group-sessions` не импортирует bookings: участников меняют подписчики bookings по событиям занятия. Правила `group-sessions/rules` наружу не выходят. `GroupSessionOccupancyModule` - время и число занятий для календаря, загрузки, открытости филиала (как `BookingOccupancyModule` для визитов). Исключение: поиск расходящихся участников (`GroupParticipantsSyncService.sessionsBehind`) соединяет `Booking` и `GroupSession` одним индексным запросом (план, 8.1). |
| `Review`, `ReviewStaff` | `ReviewsService`, `ReviewModerationService`, `ReviewImportStoreService` | `ReviewsFacade` | Агрегаты рейтингов кэшируются в `ReviewAggregatesService`; booking flow создаёт отзыв через `ReviewsFacade`, не трогая таблицы. Импорт из xlsx (`ReviewImportModule`) пишет пачками через `ReviewsFacade.insertImportedBatch`, мастеров сопоставляет через `StaffService.matchActiveByNames`. |
| `BookingPage`, `BookingWidget`                                                        | `BookingPagesService`, `BookingWidgetsService`               | Booking channel services/controllers                                                       | Проверка публикации живет в `BookingChannelPublishService`.                               |
| `BookingTrafficStat` | `BookingTrafficService` (BookingTrafficModule) | `BookingTrafficService`: `classify`, `recordChannelEvent`, `trafficBySource` | Почасовые просмотры и открытия формы по источнику; классификатор касаний - в `src/shared/traffic`. |
| `ProductCategory`, `Product`, `ProductLocation`                                       | `ProductsService`                                            | `ProductsService`                                                                          | Inventory и Orders резолвят товары через `ProductsService`. Исключение: SQL-отчёты склада (остатки, ведомость, фильтр документов) присоединяют `Product` для метаданных и фильтра назначения; условие фильтра берётся только из `products/utils/product-purpose.filter.ts`. |
| `InventoryBalance`, `InventoryDocument`, `InventoryDocumentItem`, `InventoryMovement` | `InventoryFacade`                                           | `InventoryFacade`                                                                         | Низкоуровневая блокировка остатков изолирована в `InventoryBalanceLockService`. Подписи движений (номер, клиент и визит заказа) склад берёт у `OrderCaptionsService` (`OrderCaptionsModule`, orders): только чтение, модуль зависит лишь от БД, цикла со складом нет.           |
| `Order`, `OrderItem`, `OrderItemPriceAdjustment`, `OrderOperation`, `OrderReturn`, `OrderReturnItem`              | `OrdersFacade` facade, реализация в order sub-services      | `OrdersFacade`               | Product transitions, persistence, booking sync и returns разделены на внутренние сервисы. |
| `PaymentOperation`, `Payment` | `PaymentLedgerService` (запись), `PaymentReadService` (чтение) в PaymentsModule | `PaymentsFacade`, `PaymentsAggregatesService` | Журнал денег заказа. Payments не знает о записях и заказах: `orderId` - непрозрачная ссылка, валюту и сумму к оплате передаёт вызывающий. Запись только под блокировкой заказа, которую держит вызывающий. Сводка встраивает SQL-фрагмент `noActiveRecordsSql`. |
| `StaffCompensationPlan`, `StaffCompensationServiceRate`                               | `StaffCompensationService`                                   | `StaffCompensationService` внутри Payroll module                                           | Наружу из Payroll сейчас не экспортируется.                                               |
| `StaffEarning`                                                                        | `StaffEarningsService`                                       | `StaffEarningsService`                                                                     | Низкоуровневые вставки идут через `StaffEarningWriterService`.                            |
| `PayrollPeriod`, `PayrollResult`                                                      | `PayrollPeriodService`                                             | `PayrollPeriodService` внутри Payroll controllers                                                | `StaffEarningsService` участвует в materialization периода.                               |
| `EmailMessage`, `EmailMessageEvent` | `EmailLogService` (запись и список), `EmailStatsService` (отчёты админки) | `NotificationsService` | Журнал всех писем. Модули ставят письма через `NotificationsService.enqueue` (можно внутри своей транзакции) и отменяют неотправленные письма брони через `cancelPendingForBooking`. Очередь pg-boss хранит только id письма. |
| `AuditLog`                                                                            | `AuditService`                                               | `AuditService` / `AUDIT_EVENT`                                                             | События AUDIT_EVENT обрабатываются AuditService; durable outbox пока отсутствует.                       |
| `File`                                                                                | `FilesService`                                               | `FilesService`                                                                             | Booking pages используют файлы для cover/media.                                           |
| `BillingPlan`, `BillingPlanPrice`, `BillingSettings` | `BillingPlanService`, `BillingSettingsService` (BillingCoreModule) | `SubscriptionAccessService` (каталог), `BillingFacade` | Кэш `billingPlans()` / `billingSettings()`; изменения только из админки платформы. |
| `ProviderOperation`, `ProviderTransaction` | `ProviderOperationService`, `ReceivedMoneyService` (BillingCoreModule) | Только внутри `billing` | Что мы просили у платёжных сервисов и какие деньги двинулись. Строка о деньгах не удаляется, решение о ней принимается под `SubscriptionService.withLock`. [План](../online-payments-tech-plan.md). |
| `Subscription`, `SubscriptionPayment`, `SubscriptionEvent`, `SubscriptionNotice` | `SubscriptionService`, `SubscriptionEventService`, `SubscriptionNoticeService`, `SubscriptionPaymentService` (BillingCoreModule); изменения — через `SubscriptionService.withLock` | `BillingFacade` для доменов CRM | Staff, Location, Brand и Bookings вызывают только `BillingFacade`: старт подписки, проверка лимита, онлайн-запись, отмена заявок при удалении бренда. Админка платформы читает подписки и деньги через `BillingDirectoryService` (BillingDirectoryModule). Использование (сотрудники, филиалы) биллинг читает через `StaffService` и `LocationService` в `BillingUsageService`. |
| `BrandCounter` | `BrandCounterService` (BrandCountersModule) | `BrandCounterService`: `next`, `nextForLocation` | Номера бренда по видам `BOOKING`, `ORDER`, `INVENTORY_DOCUMENT`, `CERTIFICATE`, `ABONEMENT`. Отдельная строка, чтобы продажа не блокировала `Brand`. Номер берётся в транзакции перед вставкой (CLAUDE.md, «Lock order»). |
| `LocationLaunch`, `SetupDismissal` | `LocationSetupService` | HTTP `GET /locations/:id/setup` | Экран запуска филиала и скрытые рекомендации. |
| `Supplier` | `SuppliersService` | `SuppliersService` | Inventory берёт поставщиков через него. |
| `ProductPackaging` | `ProductPackagingService` | `ProductsService` | Упаковки товаров. |
| `CertificateTemplate`, `CertificateTemplateLocation` | `CertificateTemplatesService` (LoyaltyModule) | `LoyaltyFacade`, `LoyaltyTemplatesFacade` | Шаблоны сертификатов. |
| `AbonementTemplate`, `AbonementTemplateLine`, `AbonementTemplateLineService`, `AbonementTemplateLevel` | `AbonementTemplatesService` (LoyaltyModule) | `LoyaltyFacade`, `LoyaltyTemplatesFacade` | Шаблоны абонементов. |
| `LoyaltyAccount`, `LoyaltyAccountLocation`, `AbonementDetails`, `AbonementCounter`, `AbonementFreeze` | Ledger-сервисы по типу счёта: `CertificateLedgerService`, `AbonementLedgerService`, `BonusAccountsService` (LoyaltyModule) | `LoyaltyFacade`, `LoyaltyLedgerFacade`, `BonusLedgerFacade` | Остальные модули не пишут счета. Операции кабинета идут через `AccountOperationsService` (LoyaltyCabinetModule). |
| `LoyaltyEntry` | `LoyaltyJournalService` (LoyaltyModule) | `LoyaltyLedgerFacade`, `BonusLedgerFacade` | Журнал всех типов счетов. |
| `AbonementNoShow` | `AbonementVisitsService` | События записи | Решение по неявке с абонементом. |
| `LoyaltyBonusProgram`, `LoyaltyLevel` | `BonusProgramFacade` (BonusProgramModule) | `BonusProgramFacade` | Единственный владелец таблиц программы. Модуль без импортов, чтобы цены и лояльность читали программу без механики покупок. |
| `LoyaltyPurchase` | `LoyaltyPurchasesService`, `PurchaseSyncService` (LoyaltyBonusesModule) | События визитов и продаж | Покупка и бонусы приводятся к текущему состоянию источника. |
| `LoyaltyExpiryReminderRequest` | `LoyaltyExpiryRemindersService` (LoyaltyCabinetModule) | HTTP | Ручные напоминания о скором сгорании. |
| `PriceRule`, `PriceRuleTarget`, `PriceRuleInterval`, `PriceRuleStaff`, `PriceRuleDate` | `PriceRulesService` (PricingModule) | `PricingFacade`, `PriceRulesService` | Наценки и акции. |
| `PriceChange`, `PriceChangeItem` | `PriceChangeWriter`, `PriceChangeApplier`, `PriceChangeStore` (PricingModule) | HTTP | Изменения цен услуг и товаров, сразу или с даты. |
| `PrivateFile` | `PrivateFilesService` (FilesModule) | HTTP `/private-files` | Приватные файлы с подписанными ссылками. |
| `SmsConnection`, `SmsBalanceSnapshot` | `SmsConnectionService` | `SmsConnectionFacade` | Подключение SMS-сервиса филиала. |
| `SmsMessage`, `LocationClientNotifications`, `LocationSmsReminder` | `SmsMessageService`, `ClientNotificationSettingsService` (ClientNotificationsModule) | `ClientNotificationsFacade` | Журнал SMS и настройки уведомлений клиентов филиала. |
| `BookingClientNotice`, `BookingReminder`, `BookingShortLink` | `BookingNoticeService`, `BookingReminderService`, `BookingShortLinkService` (ClientNotificationsModule) | События записи | Что клиент знает о записи, напоминания и короткие ссылки. Записи не знают о них. |
| `StaffNotification`, `StaffNotificationSettings` | `StaffNotificationService`, `StaffNotificationSettingsService` (StaffNotificationsModule) | HTTP | Колокол и доставка; создаются подписчиком событий. |
| `DomainEvent`, `DomainEventInbox` | `DomainEventPublisher`, `DomainEventRelay`, `DomainEventInbox` (DomainEventsModule) | `DomainEventPublisher`, `DomainEventsFacade` | Другие модули публикуют событие в своей транзакции и не читают таблицы. |
| `VerifiedPhone`, `PhoneVerification`, `PhoneCodeSms` | `VerifiedPhoneService`, `PhoneVerificationService` | `PhoneVerificationService`, `VerifiedPhoneService`, `PhoneTokenService` | Подтверждённый номер принадлежит платформе, не клиенту. |
| `MailingSettings`, `MailingScenario`, `MailingCampaign`, `MailingSend`, `MailingLink`, `MailingPass` | Сервисы `MailingsModule` | HTTP | Рассылки: настройки, сценарии, разовые рассылки, журнал, ссылки и отметки ежедневного прохода. |
| `BookingWidgetInitialization`, `BookingPageStats`, `BookingWidgetStats` | `BookingWidgetsService`, `BookingChannelStatsService` | Booking channel services | Начальные настройки виджета и счётчики просмотров. |
| `AccessState`, `AccessAudit`, `BrandPermissionOverride`, `LocationPermissionOverride` | `AccessService`, `AccessAdministrationService` | `AccessManagementFacade` | Состояние доступа бренда и переопределения политик ролей. |
| `PlatformRequest`, `PlatformRequestMessage`, `PlatformRequestEvent`, `PlatformRequestAttachment` | `RequestIntakeService`, `RequestRepliesService`, `PlatformRequestsService`, `TelegramRequestsService` | `PlatformRequestsService` | Обращения к команде Klendo: сайт, поддержка, Telegram. |


| Представление | Владелец | Публичный API | Назначение |
| --- | --- | --- | --- |
| InventoryStockView | InventoryStockReadService | InventoryFacade | Read-only представление склада; объединение метаданных товаров и остатков находится в определении view. |
| ServiceCatalogView | ServiceCatalogReadService | ServiceCatalogFacade | Общие ключи/метрики каталога; подробности страницы загружаются через владельцев услуг/bundles. |

## Границы модулей

- `BookingCommands` через `BookingCreatePreparation` делегирует выбор услуг `BookingSelectionService`, который использует `ServiceCatalogFacade`. Чужие таблицы из bookings не запрашиваются.
- Групповые занятия: Bookings -> GroupSessions (`GroupSessionsFacade`, `GroupSeriesFacade`, `GroupWaitlistFacade`), обратной зависимости нет. Время занятий календарь, загрузка и открытость филиала читают у `GroupSessionOccupancyModule`. Внутри транзакции с блокировками занятия читаются через фасад с `tx` (CLAUDE.md, «Lock order», шаг 3a).
- CalendarApiModule соединяет публичный API CalendarModule с BookingCalendarReadService. Внутренний CalendarCalculator не знает о бронированиях и не экспортируется.
- Цена позиции считается только в PricingModule (сессия `PricingFacade.open(locationId, mode, subject, tx?)`): чистое ядро `pricing/engine` без Nest и Prisma, в целых копейках. Снимок цен (`PricingSnapshotService`) собирает каталог (`ServiceCatalogFacade.loadCatalogSnapshot`), уровни и цены уровней (свои таблицы `PriceLevel`, `ServiceLevelPrice`) и профили мастеров (`StaffService.listPricingProfiles`: уровень и личные цены). Показ цены (`PricingMode.PREVIEW`) читает через `PRICING_SNAPSHOT_CACHE`, создание записи (`STORE`) - свежие данные, потому что фиксирует цену. Личные цены (`StaffService.price`) пишет только `StaffService`. Исключение: `StaffService` проверяет уровень мастера чтением `priceLevel` внутри своей транзакции, потому что Pricing импортирует Staff и вызов фасада дал бы цикл модулей. Pricing не зависит от Bookings и Orders. [План](../pricing-plan.md).
- Слои цены записи (`BookingItemPriceAdjustment`) принадлежат Bookings; синхронизация заказа читает их через `BookingVisitsService.priceAdjustmentsByItem` в своей транзакции и копирует в `OrderItemPriceAdjustment`.
- OrderPricingCalculator не экспортируется. Общая денежная арифметика лежит в shared/money и не зависит от orders.
- UserService владеет `User.sessionsRevokedAt`: сброс пароля отзывает выданные access JWT. Права и членства живут в кэше доступа AccessService (`access.user`), его сбрасывают после коммита изменения доступа.
- Членство, permissions, generic invitations и grants принадлежат AccessModule; привязка сотрудника остаётся операцией StaffService.
- Биллинг: BillingCoreModule не зависит от доменов CRM, поэтому Staff, Location и Brand импортируют его без циклов. Подсчёт использования (`BillingUsageModule`), письма (`BillingMailModule`), кроны (`BillingJobsModule`), HTTP владельца (`BillingOwnerModule`) и админки (`BillingAdminModule`), чтение для админки платформы (`BillingDirectoryModule`) — отдельные модули поверх ядра. Расчёты состояния, периодов, цен и лимитов — чистые калькуляторы в `billing/compute`, не экспортируются. [План](../subscriptions-plan.md).
- Оплата: Bookings -> Orders -> Payments и Bookings -> Payments (пакетное чтение итогов). Payments не зависит от Orders: возврат товара вызывает Payments внутри своей транзакции. Payments -> Location: новая оплата проверяет учёт оплат филиала (`LocationService.getPaymentTracking`, 409 `PAYMENT_TRACKING_DISABLED`). Оркестрация визита (завершение, проведение товаров, оплата) - `BookingPaymentService`, продажи и возвраты - Orders. Сводка Dashboard -> Orders aggregates -> Bookings aggregates, Payments aggregates. Порядок блокировок - CLAUDE.md, «Lock order».
- ИИ: диалог в Telegram `assistant-chat` -> `assistant-tools`, `ai-allowance` (-> `billing`), `telegram`; агенты `mcp` -> `assistant-tools` -> экспортированные сервисы доменов; `mcp` -> `oauth-server` (один фасад `OAuthConnectionsFacade`) -> `auth`, `access`, `notifications`. Домены не импортируют `assistant-tools`, `assistant-chat`, `mcp` и `oauth-server`; `assistant-tools` и `oauth-server` не импортируют `mcp`, а `mcp` берёт из `oauth-server` только модуль и фасад (правила `no-restricted-imports` в `.oxlintrc.json`). [Техплан](../../../crm-frontend/docs/mcp-tech-plan.md).
- Реакции других модулей (начисления зарплаты, бонусы, уведомления) идут подписчиками доменных событий: операция публикует событие в своей транзакции и не знает о подписчиках (CLAUDE.md, «Operations and reactions»).
- Аудит редактирования/удаления заказа и отмены/удаления брони публикуется после успешного commit. Остальные события и надёжность доставки описаны в [ограничениях ревью](./README.md#оставшийся-технический-долг).

## Направление Зависимостей

```mermaid
flowchart LR
  StaffService[StaffService\nstaff, shifts, staff services]
  ServiceCatalogFacade[ServiceCatalogFacade\nservices, categories, bundles]
  CalendarFacade[CalendarFacade\ncalendar events and availability]
  ClientsService[ClientsService\nclients]
  BookingsFacade[BookingsFacade\nbooking facade]
  BookingCommands[BookingCommands\nbooking creation]
  OrdersFacade[OrdersFacade\norders facade]
  InventoryFacade[InventoryFacade\nstock and movements]
  PricingFacade[PricingFacade\nprices and promotions]
  PaymentsFacade[PaymentsFacade\npayment journal]
  DomainEventPublisher[DomainEventPublisher\ndomain events]
  PayrollSync[PayrollSyncModule\nearnings by events]

  BookingCommands --> CalendarFacade
  BookingCommands --> ClientsService
  BookingCommands --> StaffService
  BookingCommands --> BookingSelectionService
  BookingSelectionService --> ServiceCatalogFacade
  BookingCommands --> PricingFacade
  BookingCommands --> OrdersFacade

  CalendarFacade --> StaffService
  CalendarFacade --> ServiceCatalogFacade

  BookingsFacade --> OrdersFacade
  BookingsFacade --> PaymentsFacade
  BookingEventsService --> DomainEventPublisher
  OrdersFacade --> PaymentsFacade
  OrdersFacade --> InventoryFacade
  OrderEvents --> DomainEventPublisher
  DomainEventPublisher -.-> PayrollSync
```
