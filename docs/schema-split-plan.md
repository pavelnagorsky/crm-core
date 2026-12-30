# Разбиение schema.prisma на файлы по доменам

Статус: план согласуется, реализация по команде. Многофайловый режим Prisma 8.1.0-dev.6 проверен 2026-12-18,
см. «Проверка Prisma».

## Зачем

`src/database/schema.prisma` - один файл на ~4530 строк, 244 блока (модели и enum), без разделов.

- Каждая фича с моделями правит один файл. Параллельные сессии в одном дереве конфликтуют на нём.
- Агент читает 4500 строк, чтобы найти модели своего модуля.
- Модели одного домена разбросаны: enum в начале файла, модели в середине, связанные таблицы в конце.

Prisma умеет многофайловую схему штатно: `schema` в `prisma.config.ts` указывает на папку, все `*.prisma` в ней
собираются в одну схему. Связи между файлами работают без импортов. Клиент, миграции и база не меняются.

## Что не меняется

- База данных, миграции, сгенерированный клиент, код модулей.
- Содержимое блоков: каждая модель и каждый enum переезжает байт в байт, без правки полей, индексов, комментариев и
  порядка полей. Улучшения схемы (переименования, индексы) - отдельные задачи, не в этом коммите.

## Раскладка

Папка `src/database/schema/`. Остаётся внутри `src/database`, поэтому `Dockerfile` (`COPY src/database`) не
меняется. Миграции остаются в `src/database/migrations`, путь к ним задан в `prisma.config.ts`.

Правило: **файл = домен-владелец из `docs/architecture/domain-ownership.md`, имя = папка модуля в `src/modules`**.
Enum лежит рядом с моделью, которая его объявляет по смыслу, а не там, где его чаще используют. Enum, общий для
нескольких файлов одного домена, лежит в главном файле домена (`ValidityUnit` - в `loyalty.prisma`).

| Файл | Блоки |
| --- | --- |
| `main.prisma` | `generator`, `datasource`, комментарий о SQL-view (`ServiceCatalogView`, `InventoryStockView`) |
| `user.prisma` | `User`, `UserRole`, `RefreshToken`, `AccountCode`, `PasswordResetCode` (до следующего релиза) |
| `phone-verification.prisma` | `VerifiedPhone`, `PhoneVerification`, `PhoneCodeSms`, их статусы |
| `brand.prisma` | `Brand`, `BrandCounter`, `BrandCounterKind`, `BusinessType` |
| `location.prisma` | `Location`, `LocationBookingSlugRedirect`, `LocationFeature`, `PersonTerm`, `ResourceTerm`, `BookingVisibility`, `PaymentTrackingMode`, `AnyStaffRule` |
| `location-setup.prisma` | `LocationLaunch`, `SetupRecommendation`, `SetupDismissal` |
| `access.prisma` | `BusinessRole`, `BrandMembership`, `LocationMembership`, `AccessState`, permission overrides, `AccessInvitation`, `AccessInvitationGrant`, `AccessAudit` |
| `staff.prisma` | `Staff`, `StaffStatus`, `StaffKind`, `StaffService`, `StaffShift` |
| `services.prisma` | `ServiceCategory`, `Service`, `ServiceStatus`, `ServiceBundle`, `ServiceBundleItem`, `BundlePricingMode`, `BookingExecutionMode` |
| `pricing.prisma` | `PriceLevel`, `PriceRule*`, `ServiceLevelPrice`, `PriceAdjustmentKind`, `PriceValueType`, `PriceRuleKind`, `Promotion*`, `DiscountChoiceMode`, `PriceScheduleType`, `PriceRuleTargetType` |
| `price-changes.prisma` | `PriceChange`, `PriceChangeItem`, `PriceChange*` enum |
| `products.prisma` | `ProductCategory`, `Product`, `ProductPackaging`, `ProductLocation`, `ProductStatus`, `ProductUnit` |
| `suppliers.prisma` | `Supplier` |
| `inventory.prisma` | `InventoryBalance`, `InventoryDocument`, `InventoryDocumentItem`, `InventoryMovement`, `Inventory*` enum |
| `clients.prisma` | `Client`, `ClientActivity`, `ClientSpend` |
| `calendar.prisma` | `CalendarEvent`, `CalendarEventCancelledOccurrence`, `CalendarEventType`, `CalendarEventRepeatType` |
| `bookings.prisma` | `Booking`, `BookingStatusStep`, `BookingItem`, `BookingItemPriceAdjustment`, `BookingStatus`, `CancelledBy`, `CancellationInitiator`, `BookingChannel` |
| `booking-channels.prisma` | `BookingPage*`, `BookingWidget*`, `BookingChannelStatus`, `BookingPalette`, `BookingPageScope` |
| `booking-traffic.prisma` | `BookingTrafficTouch`, `BookingTrafficStat`, `TrafficSource`, `ClickIdType` |
| `orders.prisma` | `Order`, `OrderOperation`, `OrderItem`, `OrderItemPriceAdjustment`, `OrderReturn`, `OrderReturnItem`, `Order*` enum |
| `payments.prisma` | `Payment`, `PaymentOperation`, `PaymentMethod`, `PaymentType` |
| `loyalty.prisma` | `LoyaltyAccount`, `LoyaltyAccountLocation`, `LoyaltyEntry`, `LoyaltyPurchase`, `LoyaltyExpiryReminderRequest`, `Loyalty*` enum, `ValidityUnit` |
| `loyalty-certificates.prisma` | `CertificateTemplate`, `CertificateTemplateLocation`, `CertificateAmountType` |
| `loyalty-abonements.prisma` | `Abonement*` модели и enum |
| `loyalty-bonuses.prisma` | `LoyaltyBonusProgram`, `LoyaltyLevel`, `ReferralRewardState`, `BonusSpendScope` |
| `client-notifications.prisma` | `BookingClientNotice`, `BookingClientNoticeType`, `BookingReminder`, `BookingShortLink`, `LocationClientNotifications`, `LocationSmsReminder`, `SmsReminderKind` |
| `sms-connection.prisma` | `SmsConnection`, `SmsBalanceSnapshot`, `SmsMessage`, `Sms*` enum |
| `email.prisma` | `EmailMessage`, `EmailMessageEvent`, `Email*` enum |
| `staff-notifications.prisma` | `StaffNotification`, `StaffNotificationSettings`, `StaffNotification*` enum |
| `reviews.prisma` | `Review`, `ReviewStaff`, `ReviewStatus` |
| `payroll.prisma` | `StaffCompensationPlan`, `StaffCompensationServiceRate`, `StaffEarning`, `PayrollPeriod`, `PayrollResult`, enum начислений и выплат |
| `billing.prisma` | `BillingPlan`, `BillingPlanPrice`, `BillingSettings`, `Subscription*`, `Billing*` enum |
| `mailings.prisma` | `MailingSettings`, `MailingScenario`, `MailingCampaign`, `MailingSend`, `MailingLink`, `MailingPass`, `Mailing*` enum |
| `audit.prisma` | `AuditLog`, `AuditEntity`, `AuditEvent`, `AuditActorRole`, `AuditActionType` |
| `domain-events.prisma` | `DomainEvent`, `DomainEventInbox` |
| `files.prisma` | `File`, `PrivateFile` |
| `support.prisma` | `PlatformRequest`, `PlatformRequestMessage`, `PlatformRequestEvent`, `PlatformRequestAttachment` и их enum |

36 файлов, в среднем ~130 строк, самый большой `audit.prisma` (~200 строк, из них 140 - `AuditEvent`).

Таблица - черновик по названиям и `domain-ownership.md`. На шаге 2 каждый блок сверяется с модулем, который его
пишет (`grep "<model>\." src/modules`). Если владелец другой, блок едет к нему. Расхождения с `domain-ownership.md`
исправляются в самом документе.

Внутри файла порядок такой: сначала enum, потом модели. Связанные модели идут в порядке старого файла. Короткий
комментарий в начале файла нужен только там, где он есть сейчас (`main.prisma`).

## Шаги

1. **Окно.** Схему не правит ни одна сессия, рабочее дерево `src/database` чистое (на 2026-12-18 там
   незакоммиченный `StaffKind` из другой сессии: сначала его коммит). Если Prisma обновлялась после 8.1.0-dev.6,
   повторить пробу из «Проверка Prisma».
2. **Форматирование.** Отдельным коммитом `npx prisma format` на текущем `schema.prisma`: сейчас файл не
   отформатирован (~56 строк выравнивания в 8 моделях, в том числе `Payment` и `Booking`). Только пробелы,
   `migrate diff` пустой. После этого перенос байт в байт и проверка «format ничего не меняет» не спорят.
3. **Карта.** Скрипт во временной папке, не в репозитории: разбирает `schema.prisma` на блоки вместе с
   комментариями над ними, раскладывает по карте «блок → файл». Блок без строки в карте - ошибка, а не «прочее».
   Карта собирается по таблице выше и проверяется по владельцам.
4. **Перенос.** Скрипт пишет `src/database/schema/*.prisma`, старый файл удаляется через `git mv` в `main.prisma`
   (сохраняет историю для `git log --follow` хотя бы для главного файла). `prisma.config.ts`:
   `schema: 'src/database/schema'`.
5. **Проверки** (все обязательны):
   - каждый блок старого файла есть в новых ровно один раз и совпадает байт в байт (скрипт сравнивает множества);
   - `npx prisma format` ничего не меняет, `npx prisma validate` проходит;
   - `prisma migrate diff --from-schema <старый файл> --to-schema src/database/schema --script` - пустая миграция;
   - `prisma migrate diff --from-migrations src/database/migrations --to-schema src/database/schema` против
     теневой базы - пусто (схема и миграции не разошлись);
   - клиент из старой и новой схемы совпадает: генерация обоих в `node_modules/.cache` (вне проекта Prisma не
     находит `@prisma/client`), `runtimeDataModel` из `index.js` равен после сортировки ключей, строки
     `index.d.ts` совпадают после сортировки. Отличаются только порядок моделей и пример в JSDoc с первой моделью;
   - `npm run db:generate`, `npm run typecheck`, `npm test`, `npm run lint`.
   Docker и CI не меняются: `COPY src/database` берёт папку, `npx prisma validate` читает конфиг.
6. **Ссылки.** Обновить живые ссылки на `schema.prisma`: `docs/architecture/services-catalog.md`, комментарий в
   `bookings/interfaces/resolved-booking-item.interface.ts`, относительные пути в комментарии `main.prisma` (файл
   стал на уровень глубже: `../../docs` → `../../../docs`, `migrations/` → `../migrations/`). Исторические планы (`refactoring-plan.md`,
   `payments-plan.md`, `payment-tracking-plan.md`) не трогаем: они описывают прошлое.
7. **Правила.** В `CLAUDE.md` crm-core раздел «Схема БД»:
   - модель и её enum - в файле домена-владельца, `src/database/schema/<module>.prisma`;
   - новый домен - новый файл, имя как у модуля;
   - перенос модели между файлами - отдельный коммит без правок полей.
   Правило ссылается на `domain-ownership.md` как источник владельца.
8. **Коммит** переноса одним коммитом только своих путей (`git commit -- src/database prisma.config.ts docs CLAUDE.md
   src/modules/bookings/interfaces/resolved-booking-item.interface.ts`). Следующим коммитом хэши
   форматирования и переноса в `.git-blame-ignore-revs`. Пуш по команде.

## Риски

- **Параллельная сессия правит старый `schema.prisma`.** Её правка после переноса не применится. Поэтому шаг 1:
  окно без чужих изменений. После переноса новые правки идут в нужный файл домена.
- **Многофайловый режим в dev-версии Prisma.** Проверен, работает (см. ниже). Повторная проба нужна только после
  обновления Prisma.
- **Потеря комментария или блока.** Ловит сравнение множеств блоков на шаге 4.
- **История `git blame`.** Для новых файлов blame начнётся с коммита переноса. Коммит переноса добавляется в
  `.git-blame-ignore-revs`, тогда `git blame --ignore-revs-file` покажет исходных авторов строк.

## Проверка Prisma

2026-12-18, Prisma 8.1.0-dev.6, схема из `HEAD` (`c712fe64`). Проба во временной папке: `main.prisma`
(`generator`, `datasource`), `bookings.prisma` (`Booking`, связан с моделями другого файла), `rest.prisma`
(остальное).

| Проверка | Результат |
| --- | --- |
| `prisma validate --schema <папка>` с текущим `prisma.config.ts` | схема валидна |
| Связи между файлами без импортов | работают |
| `migrate diff --from-schema <старый файл> --to-schema <папка> --script` | `-- This is an empty migration.` |
| Сгенерированный клиент | `runtimeDataModel` равен (129 моделей), `index.d.ts` отличается только порядком моделей и примером в JSDoc |
| `prisma format` на папке | меняет ~56 строк, но столько же меняет и на текущем одном файле: схема сейчас не отформатирована (шаг 2) |

Вывод: многофайловая схема работает в нашей версии, клиент и база не меняются.

## Оценка

Около часа: форматирование ~5 минут, скрипт и карта ~30 минут, проверки ~20 минут, правила и ссылки ~10 минут.
