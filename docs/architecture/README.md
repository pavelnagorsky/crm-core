# Архитектура

Эта папка - визуальная карта текущей структуры NestJS-приложения.

Структура и карта компонентов обновлены по коду 2026-12-14. Это живая документация: если у сервиса меняется зона ответственности, обновляй соответствующую строку и диаграмму в том же PR.

## Документы

- [services-map.md](./services-map.md) — публичные API доменов и исполнители операций.
- [domain-ownership.md](./domain-ownership.md) — владельцы таблиц и границы доступа к данным.
- [flows.md](./flows.md) — связи доменов в основных бизнес-сценариях.
- [booking-write-flows.md](./booking-write-flows.md) — запись бронирований, блокировки и восстановление интервалов.
- [traffic-attribution.md](../traffic-attribution.md) - каналы и источники записей, привлечение клиентов, аналитика источников.
- [services-catalog.md](./services-catalog.md) — каталог услуг, SQL view и развёртывание пустой базы.
- [rbac.md](./rbac.md) — текущая модель ролей, defaults, области и вычисление permissions.
- [rbac-permissions-map.md](./rbac-permissions-map.md) — проверки доступа к HTTP-маршрутам.
- [rbac-contracts.md](./rbac-contracts.md) — политики ролей, назначения, приглашения и отзыв JWT.
- [frontend-access-management.md](../frontend-access-management.md) — интеграция экранов участников, приглашений и настройки ролей.
- [orders.md](../orders.md) — заказы, товарные возвраты, связь с бронированием и идемпотентность.
- [business-soft-delete.md](../business-soft-delete.md) — удаление и восстановление бизнеса.

## Карта Модулей

```mermaid
flowchart LR
  AppModule --> AuthModule
  AppModule --> BrandApiModule
  BrandApiModule --> BrandModule
  BrandApiModule --> BrandOnboardingModule
  AppModule --> LocationModule
  AppModule --> StaffModule
  AppModule --> StaffInsightsModule
  AppModule --> ServicesModule
  ServicesModule --> ServiceCatalogModule
  ServicesModule --> ServiceWriteModule
  ServicesModule --> ServiceBundleWriteModule
  ServicesModule --> ServicesAnalyticsModule
  ServiceCatalogModule --> ServiceCategoriesModule
  ServiceBundleWriteModule --> ServiceCatalogModule
  AppModule --> CalendarApiModule
  AppModule --> ClientsModule
  AppModule --> BookingsModule
  AppModule --> BookingChannelsModule
  AppModule --> OrdersModule
  AppModule --> ProductsModule
  AppModule --> InventoryModule
  AppModule --> PayrollModule
  AppModule --> DashboardModule
  AppModule --> OverviewModule
  AppModule --> AuditModule
  AppModule --> FilesModule
  AppModule --> DomainEventsModule
  AppModule --> PricingCabinetModule
  AppModule --> LoyaltyModule
  AppModule --> LoyaltyCabinetModule
  AppModule --> LoyaltyBonusesModule
  AppModule --> LoyaltyPublicModule
  AppModule --> GuestPageModule
  AppModule --> MailingsModule
  AppModule --> LocationSetupModule
  AppModule --> McpModule
  McpModule --> AssistantToolsModule
  McpModule --> OAuthServerModule
  McpModule --> BillingCoreModule
  AssistantToolsModule --> BookingsModule
  AssistantToolsModule --> CalendarApiModule
  AssistantToolsModule --> CalendarModule
  AssistantToolsModule --> ClientNotificationsModule
  AssistantToolsModule --> ClientsModule
  AssistantToolsModule --> ClientHistoryModule
  AssistantToolsModule --> ClientStatsModule
  AssistantToolsModule --> StaffModule
  AssistantToolsModule --> StaffInsightsModule
  AssistantToolsModule --> ServiceCatalogModule
  AssistantToolsModule --> GroupSessionsModule
  AssistantToolsModule --> PayrollModule
  AssistantToolsModule --> InventoryModule
  AssistantToolsModule --> LoyaltyModule
  AssistantToolsModule --> ReviewsModule
  AssistantToolsModule --> OverviewModule
  AssistantToolsModule --> DashboardModule
  AssistantToolsModule --> MailingsModule
  AssistantToolsModule --> LocationModule
  AssistantToolsModule --> BrandModule
  OAuthServerModule --> BrandModule
  OAuthServerModule --> LocationModule
  OAuthServerModule --> NotificationsModule
  OAuthServerModule --> UserModule
  AppModule --> ClientHistoryModule
  AppModule --> ClientStatsModule
  AppModule --> ClientNotificationsModule
  AppModule --> StaffNotificationsModule
  AppModule --> SmsConnectionModule
  AppModule --> PayrollSyncModule
  AppModule --> ProductImportModule

  OverviewModule --> BookingsModule
  OverviewModule --> SmsConnectionModule
  OverviewModule --> ReviewsModule
  OverviewModule --> InventoryModule
  OverviewModule --> StaffModule
  OverviewModule --> LoyaltyModule
  OverviewModule --> BillingCoreModule
  OverviewModule --> LocationModule

  LocationModule --> BrandModule
  StaffModule --> ServiceCatalogModule
  StaffModule --> LocationModule
  CalendarModule --> LocationModule
  CalendarModule --> StaffModule
  CalendarModule --> ServiceCatalogModule
  CalendarApiModule --> CalendarModule
  CalendarApiModule --> BookingsModule
  CalendarApiModule --> LocationModule

  BookingsModule --> LocationModule
  BookingsModule --> CalendarModule
  BookingsModule --> ClientsModule
  BookingsModule --> StaffModule
  BookingsModule --> ServiceCatalogModule
  BookingsModule --> PricingModule
  BookingsModule --> OrdersModule
  BookingsModule --> PaymentsModule
  BookingsModule --> LoyaltyModule
  BookingsModule --> BrandCountersModule
  BookingsModule --> PhoneVerificationModule
  BookingsModule --> ClientNotificationsModule

  PricingModule --> ServiceCatalogModule
  PricingModule --> StaffModule
  PricingModule --> LocationModule

  BookingChannelsModule --> LocationModule
  BookingChannelsModule --> ServiceCatalogModule
  BookingChannelsModule --> FilesModule
  BookingChannelsModule --> BookingsModule
  BookingChannelsModule --> BookingTrafficModule
  BookingsAnalyticsModule --> BookingTrafficModule

  OrdersModule --> ProductsModule
  OrdersModule --> InventoryModule
  OrdersModule --> StaffModule
  OrdersModule --> ClientsModule
  OrdersModule --> LocationModule
  OrdersModule --> PaymentsModule
  OrdersModule --> PricingModule
  OrdersModule --> LoyaltyModule
  OrdersModule --> BrandCountersModule

  ClientsModule --> BookingsAggregatesModule
  ClientsModule --> OrdersAggregatesModule
  ClientsModule --> LocationModule
  OrdersAggregatesModule --> BookingsAggregatesModule
  OrdersAggregatesModule --> LocationModule

  InventoryModule --> ProductsModule
  InventoryModule --> LocationModule
  InventoryModule --> OrderCaptionsModule
  InventoryModule --> BrandCountersModule
  StaffInsightsModule --> StaffModule
  StaffInsightsModule --> PayrollModule
  StaffInsightsModule --> BookingsAggregatesModule
  StaffInsightsModule --> OrdersAggregatesModule
  StaffInsightsModule --> LoyaltyModule
  StaffInsightsModule --> ReviewsModule
  PayrollModule --> StaffModule
  PayrollModule --> LocationModule
  PayrollModule --> ServiceCatalogModule

  LoyaltyModule --> BrandCountersModule
  LoyaltyModule --> BonusProgramModule
  LoyaltyModule --> LocationModule
  LoyaltyCabinetModule --> LoyaltyModule
  LoyaltyCabinetModule --> BookingsModule
  LoyaltyCabinetModule --> OrdersModule
  LoyaltyBonusesModule --> BonusProgramModule
  LoyaltyBonusesModule --> LoyaltyModule
  LoyaltyBonusesModule --> BookingsModule
  LoyaltyBonusesModule --> OrdersModule
  MailingsModule --> LoyaltyModule
  MailingsModule --> PricingModule
  MailingsModule --> ClientsModule
  MailingsModule --> ClientNotificationsModule
  MailingsModule --> BookingChannelsModule
  LocationSetupModule --> LocationModule
  LocationSetupModule --> BookingChannelsModule
  LocationSetupModule --> SmsConnectionModule
  LocationSetupModule --> LoyaltyModule
  LocationSetupModule --> PayrollModule
  PricingCabinetModule --> PricingModule
  PricingCabinetModule --> BookingsModule
  PricingCabinetModule --> OrdersModule
  PayrollSyncModule --> BookingsModule
  PayrollSyncModule --> OrdersModule
  PayrollSyncModule --> PayrollModule
  ClientHistoryModule --> BookingsModule
  ClientHistoryModule --> OrdersModule
  ClientHistoryModule --> PaymentsModule
  ClientStatsModule --> BookingsAggregatesModule
  ClientStatsModule --> OrdersAggregatesModule
  ProductImportModule --> ProductsModule
  ProductImportModule --> InventoryModule
```

## Слои

```mermaid
flowchart TB
  Controller[Controllers\nHTTP и DTO mapping]
  Facade[Facades\nпубличные операции домена]
  Domain[Domain services\nread/write workflow]
  Compute[Calculators / factories\nчистые вычисления]
  Persistence[DatabaseService / Prisma]

  Controller --> Facade
  Facade --> Domain
  Domain --> Compute
  Domain --> Persistence
```

Полезная модель при чтении модуля:

- Controllers принимают HTTP, валидируют DTO и мапят ответ.
- Фасады дают наружу именованные операции домена.
- Domain services оркестрируют запись/чтение и вызовы публичных API других модулей.
- Calculators выполняют чистые вычисления, factories строят представления; оба не обращаются к БД.
- Cross-domain доступ идет через экспортированный сервис владельца домена.

## Именования и расположение файлов

В корне модуля находятся NestJS-модуль и публичные фасады. Один класс, enum или interface — один файл. Простому домену достаточно сервиса; фасад нужен, когда он координирует несколько исполнителей и даёт единый API.

| Роль | Имя и расположение | Содержание |
| --- | --- | --- |
| Фасад | orders.facade.ts / OrdersFacade | Именованные публичные операции домена и делегирование. |
| HTTP | controllers/*.controller.ts | Валидация входа, DTO mapping, BaseResponseDto; DELETE возвращает 204. |
| Операции с данными | services/*.service.ts | Чтение/запись и транзакции своего домена; чужие данные через API владельца. |
| Вычислитель | calculators/*.calculator.ts | Чистые вычисления; приватный провайдер модуля. |
| Построение представлений | factories/*.factory.ts | Сборка структур/виджетов из уже загруженных данных. |
| Правила | rules/*.rules.ts | Проверки и решения домена без DB-запросов. |
| Контракты | dto/, interfaces/, enums/ | Отдельный файл для каждого DTO, interface и enum. |
| HTTP-помощники | guards/, decorators/, pipes/, interceptors/ | Классы/функции соответствующей роли. |
| Рендеринг | rendering/ или channels/email/ | Шаблоны и их renderer рядом. |
| Утилиты | shared/<область>/*.utils.ts | Статические операции без регистрации как NestJS provider. |

Поддомены группируются по назначению: bookings/export, clients/import, notifications/messages, payroll/periods. Внутри них сохраняется такое же разделение ролей. Модуль экспортирует только провайдеры, которые нужны реальному внешнему потребителю. Прямые импорты внутренних calculators/services другого модуля не допускаются.

Папки с одной ролью называются одинаково во всех модулях. Название родительского домена не повторяется: `clients/export`, `staff/export`, `inventory/export`, `bookings/export`.

| Папка | Назначение |
| --- | --- |
| `analytics/` | Отчёты для экранов аналитики: метрики, KPI и их API. Используется в bookings, clients, products и services; отчёты обзора и лояльности лежат в dashboard, отчёт по сотрудникам - в staff-insights. |
| `aggregates/` | Агрегирующие запросы и контракты данных для аналитики других модулей. Используется в bookings, orders и payments. |
| `report/` | Подготовка предметных отчётов, ведомостей и их строк. Используется в inventory и payroll. |
| `export/` | Выгрузка данных и экспортные DTO; внутри — `services/` и `dto/`. |
| `import/` | Загрузка данных; внутри используются те же папки типов: `services/`, `dto/`, `interfaces/`, `constants/`, `interceptors/`, `decorators/`. |
| `services/read/`, `services/write/` | Группы сервисов чтения и изменения, когда внутри домена нужно разделить эти операции. |
| `testing/` | Помощники unit-тестов своего домена; исключены из production-сборки. |

`KPI` может обозначать конкретную метрику или DTO внутри аналитики. Для всей функциональности используется папка `analytics/`. Агрегирующие запросы относятся к `aggregates/`, подготовка ведомости — к `report/`.

## Оставшийся технический долг

1. **Надёжная доставка событий.** Письма идут через журнал `EmailMessage` и очередь pg-boss: ретраи, отмена неактуальных, видимость в админке. Кроны напоминаний, запросов отзыва и отложенных уведомлений, а также отмена писем при изменении брони работают в одной транзакции с бронью. Письма о бизнес-событиях (записи, лояльность, уведомления сотрудникам, биллинг) - подписчики доменных событий: письмо ставится в журнал одной транзакцией с отметкой события. Аудит пишется в транзакции изменения через `publish`. Письма команде платформы и алерты тоже идут через журнал и очередь. Мимо очереди - только письма со ссылкой-секретом (`NotificationsService.sendSecret`): их содержимое не хранится.
2. **Ограничение входа.** Лимит попыток кода сброса добавлен. Login и reset-request ограничены по IP и маршруту (10 запросов в минуту), счётчики общие для реплик при заданном `REDIS_URL` ([rate-limiting](../rate-limiting.md)). Лимита по пользователю нет.
3. **Поиск клиентов по телефону.** Поиск по цифрам телефона (`contains` и префиксы) идёт по индексу бренда без индекса по подстроке. При больших базах клиентов понадобится pg_trgm-индекс по `Client.phone` или нормализованная колонка цифр.


## Чтение каталогов

Каталог услуг и складские остатки читаются через SQL view с фильтрацией, сортировкой и пагинацией в БД. Услуги и комплексы загружаются только для выбранных ключей страницы в одной RepeatableRead-транзакции. View исключают удалённые бренды/филиалы. Определения, collation catalog_ru и восстановление view описаны в [services-catalog.md](./services-catalog.md#пустая-база-и-восстановление-view).

## Проверка изменений

Команды проекта: npm run typecheck, npm run build, npm run lint, npm test. Схема Prisma проверяется через npx prisma validate. Состояние миграций конкретной базы — npx prisma migrate status. Интеграционный тест чтения истории визитов (test/booking-history.e2e-spec.ts) работает с реальной PostgreSQL: TEST_DATABASE_URL=<мигрированная тестовая база> npx vitest run --config vitest.config.e2e.ts test/booking-history.e2e-spec.ts; данные пишутся в транзакции и откатываются, без переменной тест пропускается. Результаты прежних прогонов и статусы отдельных окружений не заменяют проверку текущего изменения.
