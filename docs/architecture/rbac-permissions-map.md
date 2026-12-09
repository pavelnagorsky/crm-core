# Permissions для API

В обозначениях ниже `claim:read` / `claim:write` двоеточие отделяет действие от ключа. В API это отдельные поля `claim` и `access`; в JWT — карта `claim → read | write | readWrite`. Точки группируют имена, но не выдают дочерние права.

Сопоставление маршрутов с проверками backend на 2026-10-19. [Модель ролей и defaults](./rbac.md), [контракты управления доступом](./rbac-contracts.md). Permissions `*.export` закрывают только скачивание XLSX. Параметр списка `isExport=true` отключает пагинацию и доступен при том же праве чтения, что и обычный список.

Составные действия проверяют все перечисленные permissions и состояние документа. Аналитические endpoints ниже не проверяют permissions по содержимому выбранных показателей; дополнительное `inventory:read` явно требуется только у складского KPI.

Маршруты управления доступом описаны отдельно в контрактах. Эта карта дополняет OpenAPI условиями авторизации и не заменяет DTO из кода.

## Как читать

- B — управление брендом, G — общие данные бренда, L — филиал, U — собственный аккаунт/доступная навигация, P — публичный или специальный сценарий.
- `+` означает все перечисленные permissions. Дополнительно действуют зависимости чтения из контракта вычисления доступа.
- Название метода рядом с HTTP-путём связывает действие с исходником. Описание действия и defaults ролей находятся в модели ролей.
- Принадлежность всех ID проверяется владельцем домена независимо от permission.
- P не означает отсутствие проверок: сохраняются условия JWT, refresh/email/client token, публичной публикации и валидации.
- U не является доступом к произвольному чужому аккаунту. Псевдоключи после U/P обозначают сценарии, не новые permissions.

## audit

[Исходник](../../src/modules/audit/controllers/audit.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /brands/:brandId/audit` | `getBrandHistory` | B: `audit.brand:read` | — |
| `GET /locations/:locationId/audit` | `getLocationHistory` | L: `audit.location:read` | — |

## auth

[Исходник](../../src/modules/auth/controllers/auth.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /auth/register` | `register` | P: `existing-auth` | — |
| `POST /auth/login` | `login` | P: `existing-auth` | — |
| `POST /auth/logout` | `logout` | P: `existing-auth` | — |
| `POST /auth/refresh` | `refresh` | P: `existing-auth` | — |
| `POST /auth/confirm-email` | `confirmEmail` | P: `existing-auth` | — |
| `POST /auth/reset-password-request` | `resetPasswordRequest` | P: `existing-auth` | — |
| `POST /auth/reset-password` | `resetPassword` | P: `existing-auth` | — |
| `POST /auth/google` | `googleOAuth` | P: `existing-auth` | — |
| `POST /auth/vk` | `vkOAuth` | P: `existing-auth` | — |
| `POST /auth/yandex` | `yandexOAuth` | P: `existing-auth` | — |

## billing

[Исходники](../../src/modules/billing/controllers/)

`billing` — claim бренда только для OWNER, не настраивается в политиках ролей. Блокировка кабинета при неоплате выполняется на фронтенде по `isBlocked`; backend закрывает только публичную онлайн-запись (`ONLINE_BOOKING_UNAVAILABLE`). [Интеграция для фронтенда](../frontend-billing.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /public/billing/plans` | `findPlans` | P: `public` | Rate limit, `Cache-Control: public, max-age=300`. |
| `GET /users/me/trial-eligibility` | `trialEligibility` | U: `own-account` | — |
| `GET /users/me/subscription-states` | `states` | U: `accessible-brands` | Бренды из токена, без `FREE`; `isOwner` по роли в бренде. |
| `GET /brands/:brandId/subscription` | `details` | B: `billing:read` | Состояние, лимиты, использование, открытая заявка. |
| `GET /brands/:brandId/subscription/payment-quote` | `paymentQuote` | B: `billing:read` | — |
| `POST /brands/:brandId/subscription/payments` | `requestPayment` | B: `billing:write` | Новая заявка отменяет открытую. |
| `GET /brands/:brandId/subscription/payments` | `payments` | B: `billing:read` | Без `adminNote` и `providerData`. |
| `GET /brands/:brandId/subscription/payments/:id` | `findPayment` | B: `billing:read` | — |
| `POST /brands/:brandId/subscription/payments/:id/cancel` | `cancelPayment` | B: `billing:write` | Только своя `PENDING` заявка. |
| `GET /brands/:brandId/subscription/plan-change-quote` | `planChangeQuote` | B: `billing:read` | — |
| `POST /brands/:brandId/subscription/plan-change` | `changePlan` | B: `billing:write` | Только при оплаченном остатке, не для `CUSTOM`. |
| `GET /brands/:brandId/subscription/events` | `events` | B: `billing:read` | Без `actorId`. |
| `GET /admin/billing/plans` | `findPlans` | P: администратор платформы | — |
| `POST /admin/billing/plans` | `createPlan` | P: администратор платформы | — |
| `PATCH /admin/billing/plans/:id` | `updatePlan` | P: администратор платформы | — |
| `POST /admin/billing/plans/:id/archive` | `archivePlan` | P: администратор платформы | — |
| `POST /admin/billing/plans/:id/restore` | `restorePlan` | P: администратор платформы | — |
| `GET /admin/billing/plans/:id/prices` | `findPrices` | P: администратор платформы | — |
| `POST /admin/billing/plans/:id/prices` | `addPrice` | P: администратор платформы | — |
| `DELETE /admin/billing/plans/:id/prices/:priceId` | `deletePrice` | P: администратор платформы | — |
| `GET /admin/billing/countries` | `countries` | P: администратор платформы | — |
| `GET /admin/billing/settings` | `findSettings` | P: администратор платформы | — |
| `PUT /admin/billing/settings` | `updateSettings` | P: администратор платформы | — |
| `GET /admin/billing/subscriptions` | `search` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/extend-trials` | `extendTrials` | P: администратор платформы | — |
| `GET /admin/billing/subscriptions/:brandId` | `findOne` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/start` | `start` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/extend-trial` | `extendTrial` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/extend` | `extend` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/payments` | `recordPayment` | P: администратор платформы | — |
| `PUT /admin/billing/subscriptions/:brandId/plan` | `assignPlan` | P: администратор платформы | — |
| `PUT /admin/billing/subscriptions/:brandId/country` | `changeCountry` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/suspend` | `suspend` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/resume` | `resume` | P: администратор платформы | — |
| `GET /admin/billing/payments` | `search` | P: администратор платформы | — |
| `POST /admin/billing/payments/:id/confirm` | `confirm` | P: администратор платформы | — |
| `POST /admin/billing/payments/:id/cancel` | `cancel` | P: администратор платформы | — |

## booking-pages

[Исходник](../../src/modules/booking-channels/controllers/booking-pages.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/booking-pages/slug-availability` | `checkSlug` | L: `booking-channel:read` | — |
| `GET /locations/:locationId/booking-pages` | `list` | L: `booking-channel:read` | — |
| `POST /locations/:locationId/booking-pages` | `create` | L: `booking-channel:write` | — |
| `GET /locations/:locationId/booking-pages/:pageId` | `findById` | L: `booking-channel:read` | — |
| `PUT /locations/:locationId/booking-pages/:pageId` | `update` | L: `booking-channel:write` | — |
| `PATCH /locations/:locationId/booking-pages/:pageId/status` | `updateStatus` | L: `booking-channel:write` | — |
| `DELETE /locations/:locationId/booking-pages/:pageId` | `delete` | L: `booking-channel:write` | — |

## booking-widgets

[Исходник](../../src/modules/booking-channels/controllers/booking-widgets.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/booking-widgets` | `list` | L: `booking-channel:read` | — |
| `POST /locations/:locationId/booking-widgets` | `create` | L: `booking-channel:write` | — |
| `GET /locations/:locationId/booking-widgets/:widgetId` | `findById` | L: `booking-channel:read` | — |
| `PUT /locations/:locationId/booking-widgets/:widgetId` | `update` | L: `booking-channel:write` | — |
| `PATCH /locations/:locationId/booking-widgets/:widgetId/status` | `updateStatus` | L: `booking-channel:write` | — |
| `DELETE /locations/:locationId/booking-widgets/:widgetId` | `delete` | L: `booking-channel:write` | — |

## public-booking-channels

[Исходник](../../src/modules/booking-channels/controllers/public-booking-channels.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /public/booking-pages/:slug` | `getPage` | P: `public` | — |
| `GET /public/booking-widgets/:widgetId` | `getWidget` | P: `public` | — |

## reviews

[Исходник](../../src/modules/reviews/controllers/reviews.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/reviews` | `search` | L: `review:read` | — |
| `GET /locations/:locationId/reviews/summary` | `getSummary` | L: `review:read` | — |
| `GET /locations/:locationId/reviews/export` | `export` | L: `review.export:read` | Те же фильтры, что у списка, без пагинации. |
| `GET /locations/:locationId/reviews/:reviewId` | `findById` | L: `review:read` | — |
| `PATCH /locations/:locationId/reviews/:reviewId/visibility` | `setVisibility` | L: `review:write` | Скрытие требует причину. |
| `PUT /locations/:locationId/reviews/:reviewId/reply` | `saveReply` | L: `review:write` | — |
| `DELETE /locations/:locationId/reviews/:reviewId/reply` | `deleteReply` | L: `review:write` | — |
| `DELETE /locations/:locationId/reviews/:reviewId` | `delete` | L: `review:write` | Физическое удаление, снимок остаётся в аудите. |

## review-import

[Исходник](../../src/modules/reviews/import/controllers/review-import.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /locations/:locationId/reviews/import` | `import` | L: `review.import:write` | Валидные строки записываются сразу, ошибки — по номерам строк. |

## public-reviews

[Исходник](../../src/modules/reviews/controllers/public-reviews.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /public/locations/:locationId/reviews` | `list` | P: `public` | Только опубликованные отзывы; 404, если отзывы выключены у филиала. |

## public-booking-create

[Исходник](../../src/modules/booking-channels/controllers/public-booking-create.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /public/locations/:locationId/bookings` | `createPublic` | P: `public` | — |

## bookings-analytics

[Исходник](../../src/modules/bookings/analytics/controllers/bookings-analytics.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /locations/:locationId/bookings/analytics` | `analytics` | L: `analytics.location:read` или `booking.own:read` | При own-чтении сервер принудительно выбирает собственного исполнителя; общий booking:read это ограничение не снимает. |

## bookings

[Исходник](../../src/modules/bookings/controllers/bookings.controller.ts)

[Клиентские операции](../../src/modules/bookings/controllers/booking-client.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /public/locations/:locationId/booking-setup` | `getBookingSetup` | P: `public` | — |
| `POST /public/locations/:locationId/booking-resolve` | `resolveBooking` | P: `public` | — |
| `POST /public/locations/:locationId/pricing` | `priceBooking` | P: `public` | — |
| `GET /public/bookings/me` | `getByClientToken` | P: `booking-client-token` | Токен только этой записи; бизнес-роль не требуется. |
| `GET /public/bookings/me/available-slots` | `getClientAvailableSlots` | P: `booking-client-token` | Слоты только для записи из токена, с сохранением услуг и сотрудников. |
| `POST /public/bookings/me/reschedule` | `rescheduleByClientToken` | P: `booking-client-token` | Только предстоящая PENDING/CONFIRMED; повторная проверка слотов в транзакции. |
| `POST /public/bookings/me/cancel` | `cancelByClientToken` | P: `booking-client-token` | Действующая клиентская политика отмены; не обход к возврату произвольного заказа. |
| `POST /locations/:locationId/bookings/manual` | `createManual` | L: `booking:write` или `booking.own:write` | При own-записи сотрудник должен выполнять хотя бы одну услугу (`403 BOOKING_OWN_STAFF_REQUIRED`). Произвольная цена: также sale.price.override:write. Товары: order:write. Клиент выбирается по `clientId` или находится/создаётся по телефону независимо от client:write. Создание в статусе COMPLETED (явном или по произвольному времени) не требует дополнительных прав, как и завершение через смену статуса; проводит услуги и начисления так же. |
| `GET /locations/:locationId/bookings/popular-services` | `getPopularServices` | L: `booking:read` или `booking.own:read` | Агрегаты по всем сотрудникам филиала без данных клиентов. |
| `GET /locations/:locationId/clients/:clientId/booking-summary` | `getClientBookingSummary` | L: `location:read`, плюс G: `client:read` или `booking:write` / `booking.own:write` в филиале бренда | Как карточка клиента (`BookingAccessService.assertClientRead`). История по всем активным филиалам и мастерам бренда; клиент должен принадлежать бренду филиала. |
| `GET /locations/:locationId/bookings/status-counts` | `getStatusCounts` | L: `booking:read` или `booking.own:read` | При own-чтении обязательно участие в записи; списки и счётчики ограничены до пагинации. |
| `GET /locations/:locationId/bookings/export` | `export` | L: `booking.export:read` | — |
| `GET /locations/:locationId/bookings/summary` | `getSummary` | L: `booking:read` или `booking.own:read` | Те же фильтры, что у списка. При own-чтении только свои записи и своя загрузка. |
| `GET /locations/:locationId/bookings/:id/cancel-preview` | `cancelPreview` | L: `booking:write` или `booking.own:write` | Какое письмо получит клиент при отмене. При own-праве достаточно участия в одной услуге. |
| `GET /locations/:locationId/bookings/:id` | `findById` | L: `booking:read` или `booking.own:read` | При own-чтении обязательно участие в записи; списки и счётчики ограничены до пагинации. Поле `review` заполняется только при `review:read`. Поле `payment` (сумма к оплате и журнал) видно всем, кто читает запись. |
| `GET /locations/:locationId/bookings` | `search` | L: `booking:read` или `booking.own:read` | При own-чтении обязательно участие в записи; списки и счётчики ограничены до пагинации. |
| `PUT /locations/:locationId/bookings/:id` | `update` | L: `booking:write` или `booking.own:write` | При own-праве достаточно участия в одной услуге; действие над всей записью. Изменение цены требует sale.price.override:write; завершённую запись STAFF не редактирует. `payment` - как в `PUT .../payment`; `confirmProductItemIds` и замена активной оплаты требуют order:write. |
| `POST /locations/:locationId/bookings/:id/payment/undo` | `undoPayment` | L: `booking:write` или `booking.own:write` | Как оплата: мастер - только свой визит. Плюс правило автора: отменить может только тот, кто записал оплату, не позже 10 минут (409). `order:write` не нужен. |
| `PUT /locations/:locationId/bookings/:id/payment` | `pay` | L: `booking:write` или `booking.own:write` | Как завершение: при own-праве достаточно участия в одной услуге, первая оплата своего визита без order:write. Замена активной оплаты и `confirmProductItemIds` требуют order:write. Повтор с тем же ключом возвращает результат до проверки права на замену. |
| `PATCH /locations/:locationId/bookings/:id/status` | `updateStatus` | L: `booking:write` или `booking.own:write` | При own-праве достаточно участия в одной услуге. Завершение проводит услуги/начисления без order:write; отмена или откат завершённого требуют order.return:write. |
| `POST /locations/:locationId/bookings/:id/products` | `addProduct` | L: `booking:read` + `order:write` | Произвольная цена: также sale.price.override:write. Клиента не создаёт. |
| `POST /locations/:locationId/bookings/:id/items` | `addItems` | L: `booking:read` + `order:write` | Произвольная цена: также sale.price.override:write. Клиента не создаёт. |
| `POST /locations/:locationId/bookings/:id/client-token` | `generateClientToken` | L: `booking.clientToken:write` | — |
| `POST /locations/:locationId/bookings/:id/cancel` | `cancel` | L: `booking:write` или `booking.own:write` | При own-праве достаточно участия в одной услуге. Завершение проводит услуги/начисления без order:write; отмена или откат завершённого требуют order.return:write. |
| `DELETE /locations/:locationId/bookings/:id` | `delete` | L: `booking.delete:write` | При сторнировании проведённого — также order.return:write. Оплаченную запись (оплачено > 0) удалить нельзя: 409 BOOKING_HAS_PAYMENTS. |

## brand

[Исходник](../../src/modules/brand/controllers/brand.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /brands` | `create` | U: `create-brand` | Создатель получает OWNER бренда атомарно. |
| `GET /brands` | `search` | U: `accessible-brands` | Только доступные бренды; локальное членство также учитывается. |
| `GET /brands/:brandId` | `findById` | B: `brand:read` | — |
| `PUT /brands/:brandId` | `update` | B: `brand.settings:write` | — |
| `GET /brands/:brandId/public` | `findPublic` | P: `public` | — |
| `DELETE /brands/:brandId` | `delete` | B: `brand.settings:write` | — |

## calendar

[Исходник](../../src/modules/calendar/api/controllers/calendar.controller.ts), публичные слоты - [PublicSlotsController](../../src/modules/bookings/controllers/public-slots.controller.ts) (слот несёт цену, календарь цен не знает).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/calendar/public/available-slots` | `getAvailableSlots` | P: `public` | Слот: время, цена визита и мастера, которых назначит правило «Любой мастер». Страница дат `from`/`to` (без них первые 14 дней окна, не больше 31 дня). |
| `GET /locations/:locationId/calendar/public/available-days` | `getAvailableDays` | P: `public` | Даты окна записи, где есть свободное время для выбора, без цен. |
| `GET /locations/:locationId/calendar/available-slots` | `getManualAvailableSlots` | L: `booking:read` или `booking.own:read` | При own-чтении свой календарь и общие блокировки; чужой блок по ID закрыт. Исключение позиций визита при переносе требует участия в редактируемой записи. |
| `GET /locations/:locationId/calendar/slot-check` | `checkManualSlot` | L: `booking:read` или `booking.own:read` | Показывает только интервал препятствия, без данных чужой записи. |
| `GET /locations/:locationId/calendar` | `getCalendar` | L: `booking:read` или `booking.own:read` | При own-чтении свой календарь и общие блокировки; чужой блок по ID закрыт. Исключение событий при переносе требует участия в редактируемой записи. |
| `GET /locations/:locationId/calendar/:eventId` | `getEvent` | L: `booking:read` или `booking.own:read` | При own-чтении свой календарь и общие блокировки; чужой блок по ID закрыт. Исключение событий при переносе требует участия в редактируемой записи. |
| `GET /locations/:locationId/calendar/block-conflicts` | `getBlockConflicts` | L: `calendar.blocks:write` | Записи, которые пересекает блокировка до сохранения: до 20 строк и общее число. |
| `POST /locations/:locationId/calendar` | `create` | L: `calendar.blocks:write` | — |
| `PUT /locations/:locationId/calendar/:eventId/occurrence` | `moveOccurrence` | L: `calendar.blocks:write` | — |
| `PUT /locations/:locationId/calendar/:eventId` | `update` | L: `calendar.blocks:write` | — |
| `DELETE /locations/:locationId/calendar/:eventId` | `delete` | L: `calendar.blocks:write` | — |

## clients-analytics

[Исходник](../../src/modules/clients/analytics/controllers/clients-analytics.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /brands/:brandId/clients/analytics` | `analytics` | B: `analytics.brand:read` | — |

## clients

[Исходник](../../src/modules/clients/controllers/clients.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /brands/:brandId/clients` | `create` | G: `client:write` | — |
| `POST /brands/:brandId/clients/import` | `import` | G: `client.import:write` | — |
| `PUT /brands/:brandId/clients/:id` | `update` | G: `client:write` | — |
| `PATCH /brands/:brandId/clients/:id/ban` | `setBan` | G: `client.ban:write` | — |
| `GET /brands/:brandId/clients/export` | `export` | G: `client.export:read` | — |
| `GET /brands/:brandId/clients/:id` | `findById` | G: `client:read`, или `booking:write` / `booking.own:write` в филиале бренда | Проверка в `ClientReadGuard`. |
| `GET /brands/:brandId/clients/lookup` | `lookup` | G: `client:read`, или `booking:write` / `booking.own:write` в филиале бренда | Проверка в `ClientReadGuard`. Требует phone или search, pageSize до 20, без isExport и orderBy. |
| `GET /brands/:brandId/clients/segment-counts` | `segmentCounts` | G: `client:read` | Счётчики вкладок списка под теми же фильтрами; `today` обязателен. |
| `GET /brands/:brandId/clients` | `search` | G: `client:read` | Колонки активности, сегменты, сортировки и фильтры: [clients-list-api](../clients-list-api.md). |

## dashboard

[Исходник](../../src/modules/dashboard/controllers/dashboard.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /locations/:locationId/dashboard/widgets` | `getWidgets` | L: `analytics.location:read` | Дополнительных проверок payroll:read/inventory:read по показателям нет. |
| `GET /locations/:locationId/dashboard/finance-summary` | `getFinanceSummary` | L: `analytics.location:read` | Деньги филиала по способам; фильтра по сотрудникам нет. |

## overview

[Исходник](../../src/modules/overview/controllers/overview.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/overview/attention` | `attention` | L: `booking:read` | Ответ содержит только пункты, доступные по дополнительным правам филиала или бренда. |
| `GET /locations/:locationId/overview/setup` | `setup` | L: `booking:read` | `smsConnected` равен `null` без `location.settings:write`. |

## files

[Исходники](../../src/modules/files/controllers/)

Приватные файлы лежат в приватном бакете и выдаются только подписанными ссылками со сроком 1 час. Загруженный файл никому не виден, кроме загрузившего; когда модуль начинает его использовать (например, вложение обращения в поддержку), доступ к нему определяет этот модуль. Неиспользованные файлы удаляются через 24 часа.

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /brands/:brandId/files` | `uploadForBrand` | G: `file.brand:write` | — |
| `DELETE /brands/:brandId/files/:fileId` | `deleteFromBrand` | G: `file.brand:write` | Удаление связанного файла не должно обходить запрет изменения сущности. |
| `POST /private-files` | `upload` | U: вход | В ответе подписанная ссылка (`url`, `urlExpiresAt`). |
| `DELETE /private-files/:id` | `delete` | U: вход | Только свой и ещё не использованный файл. |

## health

[Исходник](../../src/modules/health/controllers/health.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /health` | `check` | P: `health` | — |

## inventory-analytics

[Исходник](../../src/modules/inventory/analytics/controllers/inventory-analytics.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/inventory/kpi` | `getKpi` | L: `analytics.location:read` + `inventory:read` | — |

## inventory

[Исходник](../../src/modules/inventory/controllers/inventory.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/inventory` | `search` | L: `inventory:read` | — |
| `GET /locations/:locationId/inventory/counts` | `getCounts` | L: `inventory:read` | — |
| `GET /locations/:locationId/inventory/count-sheet` | `getCountSheet` | L: `inventory:read` | Без страниц, до 2000 строк. |
| `GET /locations/:locationId/inventory/export` | `exportBalances` | L: `inventory.export:read` | — |
| `GET /locations/:locationId/inventory/vedomost` | `searchVedomost` | L: `inventory:read` | — |
| `GET /locations/:locationId/inventory/export/inventory-statement` | `exportInventoryStatement` | L: `inventory.export:read` | — |
| `GET /locations/:locationId/inventory/export/vedomost` | `exportVedomost` | L: `inventory.export:read` | — |
| `GET /locations/:locationId/inventory/:productId/movements` | `searchMovements` | L: `inventory:read` | — |
| `GET /locations/:locationId/inventory/:productId/movements/export` | `exportMovements` | L: `inventory.export:read` | — |
| `POST /locations/:locationId/inventory/documents` | `createDocument` | L: `inventory:write` | Если задан destinationLocationId, также inventory:write получателя. |
| `GET /locations/:locationId/inventory/documents` | `searchDocuments` | L: `inventory:read` | — |
| `GET /locations/:locationId/inventory/documents/status-counts` | `getDocumentStatusCounts` | L: `inventory:read` | — |
| `GET /locations/:locationId/inventory/documents/:documentId` | `findDocument` | L: `inventory:read` | — |
| `PUT /locations/:locationId/inventory/documents/:documentId` | `updateDocument` | L: `inventory:write` | Также inventory:write прежнего и нового получателя, если они заданы. |
| `PATCH /locations/:locationId/inventory/documents/:documentId/status` | `changeDocumentStatus` | L: `inventory:write` | Также inventory:write сохранённого получателя, если задан. |

## location

[Исходник](../../src/modules/location/controllers/location.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/options` | `options` | U: `reference` | — |
| `GET /locations/business-types` | `businessTypes` | U: `reference` | — |
| `POST /brands/:brandId/locations` | `create` | B: `location.create:write` | — |
| `GET /brands/:brandId/locations` | `listByBrand` | U: `accessible-locations` | Только филиалы, доступные пользователю; чужие исключаются до подсчёта и выдачи. |
| `GET /locations/:locationId` | `findById` | L: `location:read` | — |
| `PUT /locations/:locationId` | `update` | L: `location.settings:write` | — |
| `GET /locations/:locationId/public` | `findPublic` | P: `public` | — |
| `DELETE /locations/:locationId` | `delete` | L: `location.settings:write` | — |

## loyalty

[Исходники](../../src/modules/loyalty/controllers/). Контракт: [сертификаты, этап 1](../loyalty-stage1-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /brands/:brandId/certificate-templates` | `list` | G: `loyalty:read` | `includeOffSale=false` - только продаваемые. |
| `POST /brands/:brandId/certificate-templates` | `create` | G: `loyalty.settings:write` | - |
| `PUT /brands/:brandId/certificate-templates/:templateId` | `update` | G: `loyalty.settings:write` | - |
| `DELETE /brands/:brandId/certificate-templates/:templateId` | `delete` | G: `loyalty.settings:write` | - |
| `GET /locations/:locationId/certificate-templates` | `listForSale` | L: `order:write` | Шаблоны, которые продаются в филиале. |

## orders

[Исходник](../../src/modules/orders/controllers/orders.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /locations/:locationId/orders` | `create` | L: `order:write` | Произвольная цена: также sale.price.override:write. confirmImmediately: также order:write. Принимает существующий clientId; новый клиент создаётся отдельным API с G:client:write. |
| `GET /locations/:locationId/orders` | `search` | L: `order:read` | — |
| `GET /locations/:locationId/orders/status-counts` | `getStatusCounts` | L: `order:read` | — |
| `POST /locations/:locationId/orders/pricing` | `pricing` | L: `order:read` | Предпросмотр цен товаров, ничего не пишет. Выбор скидки не AUTO и своя цена: также sale.price.override:write. Последняя закупочная цена числом - только с inventory:read. |
| `GET /locations/:locationId/orders/:orderId` | `findById` | L: `order:read` | — |
| `PUT /locations/:locationId/orders/:orderId` | `update` | L: `order:write` | Изменение/сброс произвольной цены: также sale.price.override:write. Клиента не создаёт. |
| `PATCH /locations/:locationId/orders/:orderId/status` | `changeStatus` | L: `order.void:write` | Текущий DTO допускает только VOIDED. Новые статусы потребуют явной проверки действия. |
| `POST /locations/:locationId/orders/:orderId/items` | `addItems` | L: `order:write` | Произвольная цена: также sale.price.override:write. Клиента не создаёт. |
| `POST /locations/:locationId/orders/:orderId/items/confirm` | `confirmItems` | L: `order:write` | `payment` только для продажи. |
| `POST /locations/:locationId/orders/:orderId/returns` | `createReturn` | L: `order.return:write` | `refund` (возврат денег вместе с товаром) не требует order:write. |
| `POST /locations/:locationId/orders/:orderId/returns/preview` | `previewReturn` | L: `order.return:write` | Суммы возврата и деньги к возврату, ничего не пишет. |
| `PUT /locations/:locationId/orders/:orderId/payment` | `recordPayment` | L: `order:write` | Только продажа; заказ визита оплачивается через запись. |
| `POST /locations/:locationId/orders/:orderId/refunds` | `refund` | L: `order:write` | — |
| `POST /locations/:locationId/orders/:orderId/payment-operations/:operationId/void` | `voidPaymentOperation` | L: `order:write` | — |
| `DELETE /locations/:locationId/orders/:orderId` | `delete` | L: `order:write` | — |

## staff-compensation

[Исходник](../../src/modules/payroll/compensation/controllers/staff-compensation.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/staff/:id/compensation/current` | `current` | L: `payroll:read` | — |
| `GET /locations/:locationId/staff/:id/compensation` | `history` | L: `payroll:read` | — |
| `PUT /locations/:locationId/staff/:id/compensation` | `replace` | L: `payroll:write` | — |

## staff-earnings

[Исходник](../../src/modules/payroll/earnings/controllers/staff-earnings.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/payroll/earnings` | `search` | L: `payroll:read` или `payroll.own:read` | Own: принудительно свои начисления в списке; адресный запрос другого сотрудника запрещён. |
| `GET /locations/:locationId/staff/:id/earnings` | `listForStaff` | L: `payroll:read` или `payroll.own:read` | Own: принудительно свои начисления в списке; адресный запрос другого сотрудника запрещён. |
| `GET /locations/:locationId/staff/:id/payroll-summary` | `summary` | L: `payroll:read` или `payroll.own:read` | Own: только свой id, чужой запрещён. Начислено за диапазон и последняя выплата. |
| `GET /locations/:locationId/staff/:id/payroll-results` | `results` | L: `payroll:read` или `payroll.own:read` | Own: только свой id, чужой запрещён. Итоги мастера по периодам. |
| `POST /locations/:locationId/staff/:id/earnings` | `createManual` | L: `payroll:write` | — |
| `POST /locations/:locationId/payroll/product-sales` | `recordProductSale` | L: `payroll:write` | Создание комиссии без склада: payroll:write, а не право обычной продажи. |

## payroll

[Исходник](../../src/modules/payroll/periods/controllers/payroll-periods.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /locations/:locationId/payroll/periods` | `create` | L: `payroll:write` | — |
| `GET /locations/:locationId/payroll/locked-ranges` | `lockedRanges` | L: `payroll:read` | В текущем API это периоды блокировки ручных начислений; STAFF закрыто. |
| `GET /locations/:locationId/payroll/periods` | `search` | L: `payroll:read` | — |
| `GET /locations/:locationId/payroll/periods/status-counts` | `getStatusCounts` | L: `payroll:read` | — |
| `GET /locations/:locationId/payroll/periods/:id` | `findById` | L: `payroll:read` | — |
| `GET /locations/:locationId/payroll/periods/:id/report` | `report` | L: `payroll:read` | — |
| `GET /locations/:locationId/payroll/periods/:id/earnings` | `listPeriodEarnings` | L: `payroll:read` | — |
| `GET /locations/:locationId/payroll/periods/:id/export/vedomost` | `exportVedomost` | L: `payroll.export:read` | — |
| `GET /locations/:locationId/payroll/periods/:id/export/payslips` | `exportPayslips` | L: `payroll.export:read` | Необязательный `staffId`: расчётный лист одного мастера. |
| `POST /locations/:locationId/payroll/periods/:id/calculate` | `calculate` | L: `payroll:write` | — |
| `POST /locations/:locationId/payroll/periods/:id/approve` | `approve` | L: `payroll:write` | — |
| `POST /locations/:locationId/payroll/periods/:id/pay` | `pay` | L: `payroll:write` | — |
| `DELETE /locations/:locationId/payroll/periods/:id` | `delete` | L: `payroll:write` | — |
| `POST /locations/:locationId/payroll/results/:id/corrections` | `correct` | L: `payroll:write` | — |

## products-analytics

[Исходник](../../src/modules/products/analytics/controllers/products-analytics.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /brands/:brandId/products/analytics` | `analytics` | B: `analytics.brand:read` | Все активные локации бренда либо выбранные `locationIds`; принадлежность локаций бренду проверяется до расчёта. Включая валовую прибыль. |

## product-packaging

[Исходник](../../src/modules/products/controllers/product-packaging.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /brands/:brandId/products/:productId/packagings` | `create` | G: `product.catalog:write` | — |
| `PATCH /brands/:brandId/products/:productId/packagings/:packagingId/status` | `changeStatus` | G: `product.catalog:write` | — |

## products

[Исходник](../../src/modules/products/controllers/products.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /brands/:brandId/product-categories` | `createCategory` | G: `product.catalog:write` | — |
| `GET /brands/:brandId/product-categories` | `listCategories` | G: `product.catalog:read` | — |
| `PUT /brands/:brandId/product-categories/:categoryId` | `updateCategory` | G: `product.catalog:write` | — |
| `DELETE /brands/:brandId/product-categories/:categoryId` | `deleteCategory` | G: `product.catalog:write` | — |
| `POST /brands/:brandId/products` | `create` | G: `product.catalog:write` | — |
| `GET /brands/:brandId/products` | `search` | G: `product.catalog:read` | — |
| `GET /brands/:brandId/products/status-counts` | `getStatusCounts` | G: `product.catalog:read` | — |
| `GET /brands/:brandId/products/:productId` | `findById` | G: `product.catalog:read` | — |
| `PUT /brands/:brandId/products/:productId` | `update` | G: `product.catalog:write` | — |
| `PATCH /brands/:brandId/products/:productId/status` | `changeStatus` | G: `product.catalog:write` | — |
| `DELETE /brands/:brandId/products/:productId` | `delete` | G: `product.catalog:write` | — |
| `PUT /locations/:locationId/products/:productId` | `upsertLocation` | L: `product.location:write` | — |
| `GET /locations/:locationId/products` | `searchLocation` | L: `product.location:read` | — |

## services-analytics

[Исходник](../../src/modules/services/analytics/controllers/services-analytics.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /locations/:locationId/services/analytics` | `analytics` | L: `analytics.location:read` | Дополнительных проверок payroll:read/inventory:read по показателям нет. |

## services

[Чтение каталога](../../src/modules/services/catalog/controllers/service-catalog.controller.ts), [изменение услуг](../../src/modules/services/service-write/controllers/service-write.controller.ts), [изменение комплексов](../../src/modules/services/bundle-write/controllers/service-bundle-write.controller.ts), [категории](../../src/modules/services/categories/controllers/service-categories.controller.ts). После разделения контроллеров HTTP-пути сохранены, operationId изменились.

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /locations/:locationId/service-categories` | `createCategory` | L: `service:write` | — |
| `GET /locations/:locationId/service-categories` | `listCategories` | L: `service:read` | — |
| `PUT /locations/:locationId/service-categories/:categoryId` | `updateCategory` | L: `service:write` | — |
| `DELETE /locations/:locationId/service-categories/:categoryId` | `deleteCategory` | L: `service:write` | — |
| `POST /locations/:locationId/services` | `create` | L: `service:write` | — |
| `PUT /locations/:locationId/services/:id` | `update` | L: `service:write` | — |
| `GET /locations/:locationId/service-catalog/counts` | `getCatalogCounts` | L: `service:read` | — |
| `GET /locations/:locationId/service-catalog` | `searchCatalog` | L: `service:read` | — |
| `POST /locations/:locationId/service-bundles` | `createBundle` | L: `service:write` | — |
| `GET /locations/:locationId/service-bundles/:id` | `findBundleById` | L: `service:read` | — |
| `PUT /locations/:locationId/service-bundles/:id` | `updateBundle` | L: `service:write` | — |
| `PATCH /locations/:locationId/service-bundles/:id/status` | `updateBundleStatus` | L: `service:write` | — |
| `DELETE /locations/:locationId/service-bundles/:id` | `deleteBundle` | L: `service:write` | — |
| `GET /locations/:locationId/services/:id` | `findById` | L: `service:read` | — |
| `PATCH /locations/:locationId/services/:id/status` | `updateStatus` | L: `service:write` | — |
| `DELETE /locations/:locationId/services/:id` | `delete` | L: `service:write` | — |

## pricing

[Уровни](../../src/modules/pricing/controllers/price-levels.controller.ts), [цены услуг и мастеров](../../src/modules/pricing/controllers/service-prices.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/price-levels` | `list` | L: `pricing:read` | — |
| `POST /locations/:locationId/price-levels` | `create` | L: `pricing:write` | — |
| `PATCH /locations/:locationId/price-levels/:levelId` | `update` | L: `pricing:write` | — |
| `DELETE /locations/:locationId/price-levels/:levelId` | `delete` | L: `pricing:write` | — |
| `GET /locations/:locationId/services/:serviceId/prices` | `getServicePrices` | L: `pricing:read` | — |
| `PUT /locations/:locationId/services/:serviceId/level-prices` | `setLevelPrices` | L: `pricing:write` | — |
| `PUT /locations/:locationId/services/:serviceId/staff-prices` | `setStaffPrices` | L: `pricing:write` | — |
| `GET /locations/:locationId/staff/:staffId/service-prices` | `getStaffServicePrices` | L: `pricing:read` | — |
| `PUT /locations/:locationId/staff/:staffId/service-prices` | `setStaffServicePrices` | L: `pricing:write` | — |
| `PUT /locations/:locationId/staff/:staffId/service-setup` | `setStaffServiceSetup` | L: `staff:write` | Поле `personalPrice` в любой услуге и смена `priceLevelId` на другой уровень требуют ещё `pricing:write`. Услуги без цен и тот же уровень - только `staff:write`. |

## staff-analytics

[Исходник](../../src/modules/staff/analytics/controllers/staff-analytics.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/staff/widgets` | `getWidgets` | L: `analytics.location:read` | Дополнительных проверок payroll:read/inventory:read по показателям нет. |

## staff-insights

[Исходник](../../src/modules/staff-insights/controllers/staff-status-impact.controller.ts), [показатели](../../src/modules/staff-insights/controllers/staff-performance.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/staff-insights/:id/status-impact` | `statusImpact` | L: `staff:write` | Только чтение: что сделают деактивация, удаление и активация. Не меняет данные. |
| `GET /locations/:locationId/staff-insights/performance` | `performanceOf` | L: `analytics.location:read` | Выручка, визиты и повторные клиенты мастеров. Без права карточки сотрудников показывают всё, кроме этих показателей. |

## staff

[Исходник](../../src/modules/staff/controllers/staff.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/staff/directory` | `directory` | L: `booking:read` или `booking.own:read` | Только id/name/roleTitle/status и аватар коллег; кадровые и контактные данные не возвращаются. |
| `POST /locations/:locationId/staff` | `create` | L: `staff:write` | — |
| `PUT /locations/:locationId/staff/:id` | `update` | L: `staff:write` | — |
| `GET /locations/:locationId/staff/status-counts` | `getStatusCounts` | L: `staff:read` | — |
| `GET /locations/:locationId/staff/export` | `export` | L: `staff.export:read` | — |
| `GET /locations/:locationId/staff/:id` | `findById` | L: `staff:read` или `staff.own:read` | Own: только собственный активный профиль или его смены. |
| `GET /locations/:locationId/staff` | `search` | L: `staff:read` | — |
| `PATCH /locations/:locationId/staff/:id/status` | `changeStatus` | L: `staff:write` | — |
| `DELETE /locations/:locationId/staff/:id` | `delete` | L: `staff:write` | — |
| `GET /locations/:locationId/staff/:id/shifts` | `getShifts` | L: `staff:read` или `staff.own:read` | Own: только собственный активный профиль или его смены. |
| `PUT /locations/:locationId/staff/:id/shifts` | `replaceShifts` | L: `staff:write` | — |

## support

[Исходники](../../src/modules/support/controllers/)

Вложения обращений — приватные файлы (см. [files](#files)).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /public/support-requests` | `create` | P: гость или вход | Вложения (`fileIds` из `POST /private-files`) только после входа, свои и ещё не использованные. |
| `GET /admin/support-requests` | `search` | P: администратор платформы | — |
| `GET /admin/support-requests/:id` | `findById` | P: администратор платформы | Вложения с подписанными ссылками (`url`, `urlExpiresAt`). |
| `PATCH /admin/support-requests/:id` | `update` | P: администратор платформы | — |
| `DELETE /admin/support-requests/:id` | `delete` | P: администратор платформы | Удаляет и вложения. |

## suppliers

[Исходник](../../src/modules/suppliers/controllers/suppliers.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /brands/:brandId/suppliers` | `create` | G: `supplier:write` | — |
| `GET /brands/:brandId/suppliers` | `search` | G: `supplier:read` | — |
| `GET /brands/:brandId/suppliers/options` | `listOptions` | G: `supplier:read` | — |
| `GET /brands/:brandId/suppliers/:supplierId` | `findById` | G: `supplier:read` | — |
| `PUT /brands/:brandId/suppliers/:supplierId` | `update` | G: `supplier:write` | — |
| `DELETE /brands/:brandId/suppliers/:supplierId` | `deactivate` | G: `supplier:write` | — |

## user

[Исходник](../../src/modules/user/controllers/user.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /users/me` | `me` | U: `own-account` | — |
| `PUT /users/me` | `updateMe` | U: `own-account` | — |
