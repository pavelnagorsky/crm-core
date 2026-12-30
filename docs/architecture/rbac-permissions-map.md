# Permissions для API

В обозначениях ниже `claim:read` / `claim:write` двоеточие отделяет действие от ключа. В API это отдельные поля `claim` и `access`; в JWT — карта `claim → read | write | readWrite`. Точки группируют имена, но не выдают дочерние права.

Сопоставление маршрутов с проверками backend на 2026-12-14. [Модель ролей и defaults](./rbac.md), [контракты управления доступом](./rbac-contracts.md). Permissions `*.export` закрывают только скачивание XLSX. Параметр списка `isExport=true` отключает пагинацию и доступен при том же праве чтения, что и обычный список.

Составные действия проверяют все перечисленные permissions и состояние документа. Аналитические endpoints ниже не проверяют permissions по содержимому выбранных показателей.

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
| `POST /auth/resend-confirmation-email` | `resendConfirmationEmail` | P: `existing-auth` | Повторная ссылка подтверждения; ничего не шлёт, если email неизвестен или уже подтверждён. Rate limit. |
| `POST /auth/confirm-email` | `confirmEmail` | P: `existing-auth` | — |
| `POST /auth/reset-password-request` | `resetPasswordRequest` | P: `existing-auth` | — |
| `POST /auth/reset-password` | `resetPassword` | P: `existing-auth` | — |
| `POST /auth/google` | `googleOAuth` | P: `existing-auth` | — |
| `POST /auth/vk` | `vkOAuth` | P: `existing-auth` | — |
| `POST /auth/yandex` | `yandexOAuth` | P: `existing-auth` | — |
| `GET /auth/sessions` | `findSessions` | U: `own-account` | Браузеры, где выполнен вход; текущий первым. |
| `POST /auth/sessions/end-others` | `endOtherSessions` | U: `own-account` | Закрывает остальные браузеры. Telegram и ИИ-агенты работают дальше. |
| `POST /auth/password` | `changePassword` | U: `own-account` | По текущему паролю или коду из письма. Закрывает остальные браузеры, Telegram и ИИ-агентов. Rate limit. |
| `POST /auth/email/code` | `requestEmailChange` | U: `own-account` | Нужен текущий пароль. Rate limit. |
| `POST /auth/email` | `changeEmail` | U: `own-account` | По коду, пришедшему на новую почту. Rate limit. |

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
| `GET /admin/billing/settings/enforcement-preview` | `enforcementPreview` | P: администратор платформы | — |
| `PUT /admin/billing/settings` | `updateSettings` | P: администратор платформы | — |
| `GET /admin/billing/subscriptions` | `search` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/extend-trials` | `extendTrials` | P: администратор платформы | — |
| `GET /admin/billing/subscriptions/without` | `searchWithout` | P: администратор платформы | — |
| `GET /admin/billing/subscriptions/:brandId` | `findOne` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/start` | `start` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/prolong` | `prolong` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/payments/preview` | `previewPayment` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/payments` | `recordPayment` | P: администратор платформы | — |
| `PUT /admin/billing/subscriptions/:brandId/plan` | `assignPlan` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/custom-plan/close` | `closeCustomPlan` | P: администратор платформы | — |
| `PUT /admin/billing/subscriptions/:brandId/country` | `changeCountry` | P: администратор платформы | — |
| `PUT /admin/billing/subscriptions/:brandId/ai/:feature` | `setAiLimit` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/suspend` | `suspend` | P: администратор платформы | — |
| `POST /admin/billing/subscriptions/:brandId/resume` | `resume` | P: администратор платформы | — |
| `GET /admin/billing/payments` | `search` | P: администратор платформы | — |
| `GET /admin/billing/payments/summary` | `summary` | P: администратор платформы | — |
| `GET /admin/billing/payments/export` | `export` | P: администратор платформы | — |
| `POST /admin/billing/payments/:id/preview` | `preview` | P: администратор платформы | — |
| `POST /admin/billing/payments/:id/details-sent` | `markDetailsSent` | P: администратор платформы | — |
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
| `GET /public/booking-pages` | `listPages` | P: `public` | Опубликованные страницы для sitemap. |
| `POST /public/booking-pages/:pageId/events` | `recordPage` | P: `public` | Счётчик просмотров и открытий формы опубликованной страницы. Лимит по IP. |
| `POST /public/booking-widgets/:widgetId/events` | `recordWidget` | P: `public` | То же для опубликованного виджета. |
| `GET /booking-channels/palettes` | `palettes` | U: вход | Общий каталог палитр формы записи. |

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

## phone-verification

[Исходник](../../src/modules/phone-verification/controllers/public-phone-verification.controller.ts). Контракт: [phone-verification-api](../phone-verification-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /public/locations/:locationId/phone-verifications` | `start` | P: `public` | SMS с кодом для онлайн-записи или входа в «Мои записи». |
| `POST /public/locations/:locationId/phone-verifications/:verificationId/confirm` | `confirm` | P: `public` | Ответ содержит `phoneToken`. |

## public-booking-create

[Исходник](../../src/modules/booking-channels/controllers/public-booking-create.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /public/locations/:locationId/bookings` | `createPublic` | P: `public` | - |

## bookings

[Исходник](../../src/modules/bookings/controllers/bookings.controller.ts)

[Клиентские операции](../../src/modules/bookings/controllers/booking-client.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /public/locations/:locationId/booking-setup` | `getBookingSetup` | P: `public` | — |
| `GET /locations/:locationId/booking-setup` | `getCabinetBookingSetup` | L: `booking:read` или `booking.own:read` | Как публичная настройка записи, плюс диапазон цен прайса по филиалу. |
| `POST /public/locations/:locationId/booking-resolve` | `resolveBooking` | P: `public` | — |
| `POST /public/locations/:locationId/pricing` | `priceBooking` | P: `public` | — |
| `GET /public/bookings/me` | `getByClientToken` | P: `booking-client-token` | Токен только этой записи; бизнес-роль не требуется. |
| `GET /public/bookings/me/available-slots` | `getClientAvailableSlots` | P: `booking-client-token` | Слоты только для записи из токена, с сохранением услуг и сотрудников. |
| `POST /public/bookings/me/reschedule` | `rescheduleByClientToken` | P: `booking-client-token` | Только предстоящая PENDING/CONFIRMED; повторная проверка слотов в транзакции. |
| `POST /public/bookings/me/cancel` | `cancelByClientToken` | P: `booking-client-token` | Действующая клиентская политика отмены; не обход к возврату произвольного заказа. |
| `PUT /public/bookings/me/review` | `submitReview` | P: `booking-client-token` | Один отзыв на визит, без удаления. `REVIEW_NOT_ALLOWED`: визит не завершён или отзывы выключены. |
| `GET /public/booking-links/:code` | `resolve` | P: `public` | Короткая ссылка из SMS (`/v/<code>`): каждый вызов выдаёт новый токен записи. Rate limit. |
| `GET /public/booking-links/:code/calendar.ics` | `calendar` | P: `public` | Запись короткой ссылки файлом iCalendar. Rate limit. |
| `POST /locations/:locationId/bookings/manual` | `createManual` | L: `booking:write` или `booking.own:write` | При own-записи сотрудник должен выполнять хотя бы одну услугу (`403 BOOKING_OWN_STAFF_REQUIRED`). Произвольная цена: также sale.price.override:write. Товары: order:write. Клиент выбирается по `clientId` или находится/создаётся по телефону независимо от client:write. Создание в статусе COMPLETED (явном или по произвольному времени) не требует дополнительных прав, как и завершение через смену статуса; проводит услуги и начисления так же. |
| `POST /locations/:locationId/bookings/confirm` | `confirmMany` | L: `booking:write` или `booking.own:write` | Каждая запись - отдельный шаг: отказ попадает в `skipped` с причиной и не мешает остальным. Уже подтверждённая считается выполненной. |
| `POST /locations/:locationId/bookings/cancel` | `cancelMany` | L: `booking:write` или `booking.own:write` | Каждая запись - отдельный шаг: отказ попадает в `skipped` с причиной. |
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
| `GET /locations/:locationId/calendar/load` | `getLoad` | L: `booking:read` или `booking.own:read` | Загрузка по дням без повторяющихся блокировок; период до 62 дней. |
| `GET /locations/:locationId/day-board` | `getDayBoard` | L: `booking:read` или `booking.own:read` | [DayBoardController](../../src/modules/calendar/api/controllers/day-board.controller.ts), для бота. При own-чтении только своя колонка. |
| `GET /locations/:locationId/bookings/:bookingId/move-preview` | `getMovePreview` | L: `booking:write` или `booking.own:write` | Там же. При own-записи требует участия в записи, как сам перенос. |
| `GET /locations/:locationId/calendar/:eventId` | `getEvent` | L: `booking:read` или `booking.own:read` | При own-чтении свой календарь и общие блокировки; чужой блок по ID закрыт. Исключение событий при переносе требует участия в редактируемой записи. |
| `GET /locations/:locationId/calendar/block-conflicts` | `getBlockConflicts` | L: `calendar.blocks:write` или `calendar.blocks.own:write` | Записи, которые пересекает блокировка до сохранения: до 20 строк и общее число. own: только для себя. |
| `POST /locations/:locationId/calendar` | `create` | L: `calendar.blocks:write` или `calendar.blocks.own:write` | own: ровно на себя. |
| `PUT /locations/:locationId/calendar/:eventId/occurrence` | `moveOccurrence` | L: `calendar.blocks:write` или `calendar.blocks.own:write` | own: свой блок, созданный собой. |
| `PUT /locations/:locationId/calendar/:eventId` | `update` | L: `calendar.blocks:write` или `calendar.blocks.own:write` | own: свой блок, созданный собой, без смены сотрудника. |
| `DELETE /locations/:locationId/calendar/:eventId` | `delete` | L: `calendar.blocks:write` или `calendar.blocks.own:write` | own: свой блок, созданный собой. |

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

## analytics-location

Исходники: [dashboard](../../src/modules/dashboard/controllers/), [bookings](../../src/modules/bookings/analytics/controllers/), [clients](../../src/modules/clients/analytics/controllers/clients-report.controller.ts), [services](../../src/modules/services/analytics/controllers/services-report.controller.ts), [products](../../src/modules/products/analytics/controllers/products-report.controller.ts), [staff](../../src/modules/staff-insights/controllers/staff-report.controller.ts), [loyalty](../../src/modules/loyalty-cabinet/controllers/).

Все отчёты филиала читаются одним правом `analytics.location:read`. Дополнительных проверок payroll:read и inventory:read по показателям нет.

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/analytics/data-since` | `readDataSince` | L: `analytics.location:read` | Первый день с данными филиала: отчёты начинаются с него. |
| `GET /locations/:locationId/analytics/week` | `readWeek` | L: `analytics.location:read` | Неделя по дням: выручка до сегодня, записи после, обычная неделя. |
| `GET /locations/:locationId/analytics/overview` | `read` | L: `analytics.location:read` | Обзор за период: показатели, записи, выручка по видам, загрузка. |
| `GET /locations/:locationId/analytics/overview/export` | `export` | L: `analytics.location:read` | XLSX с блоками экрана. |
| `GET /locations/:locationId/analytics/bookings` | `read` | L: `analytics.location:read` | Отчёт по записям. |
| `GET /locations/:locationId/analytics/bookings/export` | `export` | L: `analytics.location:read` | XLSX с блоками экрана. |
| `GET /locations/:locationId/analytics/sources` | `read` | L: `analytics.location:read` | Отчёт по источникам записей. |
| `GET /locations/:locationId/analytics/sources/export` | `export` | L: `analytics.location:read` | XLSX с блоками экрана. |
| `GET /locations/:locationId/analytics/clients` | `read` | L: `analytics.location:read` | Отчёт по клиентам. |
| `GET /locations/:locationId/analytics/clients/export` | `export` | L: `analytics.location:read` | XLSX с блоками экрана. |
| `GET /locations/:locationId/analytics/services` | `read` | L: `analytics.location:read` | Отчёт по услугам. |
| `GET /locations/:locationId/analytics/catalog/export` | `export` | L: `analytics.location:read` | XLSX вкладки «Услуги и товары». |
| `GET /locations/:locationId/analytics/products` | `read` | L: `analytics.location:read` | Проданные товары за период, без сравнения. |
| `GET /locations/:locationId/analytics/staff` | `read` | L: `analytics.location:read` | Отчёт по сотрудникам. |
| `GET /locations/:locationId/analytics/staff/export` | `export` | L: `analytics.location:read` | XLSX с блоками экрана. |
| `GET /locations/:locationId/analytics/loyalty` | `loyalty` | L: `analytics.location:read` | Сертификаты и абонементы филиала за период. |
| `GET /locations/:locationId/analytics/loyalty/expiring` | `expiring` | L: `analytics.location:read` | Сертификаты и абонементы филиала, срок которых скоро кончается. |
| `GET /locations/:locationId/analytics/loyalty/export` | `export` | L: `analytics.location:read` | XLSX с блоками экрана. |
| `GET /locations/:locationId/analytics/bonuses` | `bonuses` | L: `analytics.location:read` | Бонусы филиала за период. |

## client-card

[Статистика](../../src/modules/client-card/stats/controllers/client-stats.controller.ts), [история](../../src/modules/client-card/history/controllers/client-history.controller.ts). Контракт: [client-card-api](../client-card-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /brands/:brandId/clients/:clientId/stats` | `getStats` | G: `client:read`, или `booking:write` / `booking.own:write` в филиале бренда | Проверка в `ClientReadGuard`. Без `client:read` деньги, помесячные данные и топы пусты (`null`), как и `nextBooking.total`. |
| `GET /brands/:brandId/clients/:clientId/history/summary` | `summary` | G: `client:read` | Число строк в четырёх списках и филиалы, где они есть. |
| `GET /brands/:brandId/clients/:clientId/history/bookings` | `bookings` | G: `client:read` | Записи клиента во всех активных филиалах бренда. |
| `GET /brands/:brandId/clients/:clientId/history/sales` | `sales` | G: `client:read` | Заказы клиента без завершённого визита. |
| `GET /brands/:brandId/clients/:clientId/history/products` | `products` | G: `client:read` | Товары клиента по строкам заказов. |
| `GET /brands/:brandId/clients/:clientId/history/payments` | `payments` | G: `client:read` | Оплаты и возвраты клиента. |

## dashboard

[Исходник](../../src/modules/dashboard/controllers/dashboard.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/dashboard/finance-summary` | `getFinanceSummary` | L: `analytics.location:read` | Деньги филиала по способам; фильтра по сотрудникам нет. |

## overview

[Исходник](../../src/modules/overview/controllers/overview.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/overview/attention` | `attention` | L: `booking:read` | Ответ содержит только пункты, доступные по дополнительным правам филиала или бренда. |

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

## location-setup

[Исходник](../../src/modules/location-setup/controllers/location-setup.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/setup` | `read` | L: `booking:read` | Шаги запуска, готовность страницы записи и рекомендации. |
| `POST /locations/:locationId/setup/dismissals/:recommendation` | `dismiss` | L: `location.settings:write` | Скрыть рекомендацию; рекомендация бренда скрывается во всех филиалах. |
| `DELETE /locations/:locationId/setup/dismissals/:recommendation` | `restore` | L: `location.settings:write` | Вернуть скрытую рекомендацию. |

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
| `GET /locations/:locationId/hours` | `get` | L: `location:read` | Неделя и особые часы филиала. |
| `PUT /locations/:locationId/hours` | `replaceWeek` | L: `location.settings:write` | Обычная неделя целиком. |
| `POST /locations/:locationId/hours/overrides` | `createOverride` | L: `location.settings:write` | Особые часы на даты. |
| `PATCH /locations/:locationId/hours/overrides/:overrideId` | `updateOverride` | L: `location.settings:write` | — |
| `DELETE /locations/:locationId/hours/overrides/:overrideId` | `deleteOverride` | L: `location.settings:write` | — |
| `POST /locations/:locationId/hours/conflicts` | `check` | L: `location.settings:write` | Визиты, которые правка часов оставит вне рабочего времени; ничего не сохраняет. |

## loyalty

[Исходники](../../src/modules/loyalty/controllers/). Контракт: [сертификаты, этап 1](../loyalty-stage1-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /brands/:brandId/certificate-templates` | `list` | G: `loyalty:read` | `includeOffSale=false` - только продаваемые. |
| `POST /brands/:brandId/certificate-templates` | `create` | G: `loyalty.settings:write` | - |
| `PUT /brands/:brandId/certificate-templates/:templateId` | `update` | G: `loyalty.settings:write` | - |
| `DELETE /brands/:brandId/certificate-templates/:templateId` | `delete` | G: `loyalty.settings:write` | - |
| `GET /locations/:locationId/certificate-templates` | `listForSale` | L: `order:write` | Шаблоны, которые продаются в филиале. |

## loyalty-templates

[Исходники](../../src/modules/loyalty/controllers/). Контракт: [абонементы, этап 2](../loyalty-stage2-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /brands/:brandId/abonement-templates` | `list` | G: `loyalty:read` | - |
| `POST /brands/:brandId/abonement-templates` | `create` | G: `loyalty.settings:write` | - |
| `PUT /brands/:brandId/abonement-templates/:templateId` | `update` | G: `loyalty.settings:write` | Проданные абонементы сохраняют цену, визиты и срок. |
| `POST /brands/:brandId/abonement-templates/:templateId/impact` | `impact` | G: `loyalty.settings:write` | Проверяет тело как PUT, ничего не сохраняет. |
| `GET /brands/:brandId/abonement-templates/service-matches` | `serviceMatches` | G: `loyalty.settings:write` | Подсказка для «Добавить филиал»: услуги с теми же названиями. |
| `DELETE /brands/:brandId/abonement-templates/:templateId` | `delete` | G: `loyalty.settings:write` | - |
| `GET /brands/:brandId/abonement-settings` | `get` | G: `loyalty:read` | - |
| `PUT /brands/:brandId/abonement-settings` | `update` | G: `loyalty.settings:write` | - |
| `GET /locations/:locationId/abonement-templates` | `listForSale` | L: `order:write` | Шаблоны, которые продаются в филиале. |
| `GET /locations/:locationId/certificates/lookup` | `lookup` | L: `order:write` или `booking:write` или `booking.own:write` | Поиск сертификата по коду для оплаты. Rate limit. |
| `GET /locations/:locationId/loyalty/bonus-payment` | `info` | L: `order:write` или `booking:write` или `booking.own:write` | Баланс клиента и сколько бонусов можно потратить в окне оплаты. |

## loyalty-abonements

[Исходники](../../src/modules/loyalty-abonements/controllers/). Контракт: [абонементы, этап 2](../loyalty-stage2-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /brands/:brandId/abonements` | `list` | G: `loyalty:read` | Поиск по номеру, названию, имени или телефону клиента. |
| `GET /brands/:brandId/abonements/export` | `export` | G: `loyalty:read` | XLSX списка. |
| `GET /brands/:brandId/abonements/summary` | `summary` | G: `loyalty:read` | Четыре карточки вкладки «Абонементы». |
| `GET /brands/:brandId/abonements/:id` | `findById` | G: `loyalty:read` | - |
| `GET /brands/:brandId/abonements/:id/entries` | `entries` | G: `loyalty:read` | Журнал абонемента. |
| `GET /brands/:brandId/abonements/:id/release-preview` | `releasePreview` | G: `loyalty:read` | Будущие записи, которые операция снимет с абонемента. |
| `POST /brands/:brandId/abonements/:id/freezes` | `freeze` | G: `loyalty:write` | Заморозка двигает последний день; записи на дни заморозки покидают абонемент. |
| `POST /brands/:brandId/abonements/:id/freezes/:freezeId/end` | `endFreeze` | G: `loyalty:write` | Досрочное завершение или отмена ещё не начатой заморозки. |
| `PATCH /brands/:brandId/abonements/:id/client` | `changeClient` | G: `loyalty:write` | Передача другому клиенту бренда. |
| `POST /brands/:brandId/abonements/:id/extend` | `extend` | G: `loyalty.manage:write` | Продление срока. |
| `POST /brands/:brandId/abonements/:id/write-off` | `writeOff` | G: `loyalty.manage:write` | Ручное списание визитов; повтор с тем же `idempotencyKey` ничего не пишет. |
| `GET /brands/:brandId/abonements/:id/refund-preview` | `refundPreview` | G: `loyalty.manage:write` | Что предложит «Вернуть». |
| `GET /brands/:brandId/abonements/:id/refund-split` | `refundSplit` | G: `loyalty.manage:write` | Как вернутся деньги по способам оплаты продажи. |
| `POST /brands/:brandId/abonements/:id/refund` | `refund` | G: `loyalty.manage:write` | «Вернуть»: закрытие абонемента с возвратом денег или без. |
| `GET /brands/:brandId/clients/:clientId/abonements` | `list` | G: `client:read` | Для карточки клиента и окна записи. |

## loyalty-certificates

[Исходники](../../src/modules/loyalty-certificates/controllers/). Контракт: [сертификаты, этап 1](../loyalty-stage1-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /brands/:brandId/certificates` | `list` | G: `loyalty:read` | Поиск по коду, номеру, имени или телефону клиента. |
| `GET /brands/:brandId/certificates/export` | `export` | G: `loyalty:read` | XLSX списка. |
| `GET /brands/:brandId/certificates/summary` | `summary` | G: `loyalty:read` | Четыре карточки вкладки «Сертификаты». |
| `GET /brands/:brandId/certificates/:id` | `findById` | G: `loyalty:read` | - |
| `GET /brands/:brandId/certificates/:id/entries` | `entries` | G: `loyalty:read` | Журнал баланса. |
| `PATCH /brands/:brandId/certificates/:id/client` | `changeClient` | G: `loyalty:write` | Привязка к другому клиенту бренда или снятие привязки. |
| `POST /brands/:brandId/certificates/:id/extend` | `extend` | G: `loyalty.manage:write` | Продление срока. |
| `GET /brands/:brandId/certificates/:id/refund-split` | `refundSplit` | G: `loyalty.manage:write` | Как вернутся деньги при аннулировании. |
| `POST /brands/:brandId/certificates/:id/void` | `void` | G: `loyalty.manage:write` | Аннулирование с возвратом денег или без; отменить нельзя. |
| `GET /brands/:brandId/clients/:clientId/certificates` | `list` | G: `client:read` | Для карточки клиента, окон записи и оплаты. |
| `GET /locations/:locationId/certificates/send-channels` | `channels` | L: `loyalty:write` или `order:write` | Каналы отправки ссылки с филиала. |
| `POST /locations/:locationId/certificates/:id/send` | `send` | L: `loyalty:write` или `order:write` | Ссылка уходит SMS и письмом; номер и адрес не сохраняются. |

## loyalty-bonuses

[Исходники](../../src/modules/loyalty-bonuses/controllers/), [напоминания](../../src/modules/loyalty-cabinet/controllers/loyalty-expiry-reminders.controller.ts). Контракт: [бонусы, этап 3](../loyalty-stage3-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /brands/:brandId/loyalty/bonus-program` | `get` | G: `loyalty:read` | - |
| `PUT /brands/:brandId/loyalty/bonus-program` | `save` | G: `loyalty.settings:write` | Сохраняет программу целиком вместе с уровнями. |
| `GET /brands/:brandId/loyalty/bonus-program/preview-stats` | `getPreviewStats` | G: `loyalty.settings:write` | Числа для подсказок настройки. |
| `GET /brands/:brandId/loyalty/bonuses/summary` | `summary` | G: `loyalty:read` | Четыре карточки вкладки «Бонусы». |
| `GET /brands/:brandId/loyalty/bonuses/accounts` | `accounts` | G: `loyalty:read` | - |
| `GET /brands/:brandId/loyalty/bonuses/accounts/export` | `export` | G: `loyalty:read` | XLSX списка. |
| `GET /brands/:brandId/loyalty/bonuses/reach` | `reach` | G: `loyalty:read` | Кого достигнут уведомления о бонусах. |
| `POST /brands/:brandId/loyalty/bonus-adjustments` | `adjust` | G: `loyalty.manage:write` | Начисление или списание клиентам бренда; повтор с тем же `idempotencyKey` ничего не пишет. |
| `GET /brands/:brandId/clients/:clientId/bonus` | `get` | G: `client:read` | - |
| `GET /brands/:brandId/clients/:clientId/bonus/entries` | `entries` | G: `client:read` | Журнал бонусов клиента. |
| `POST /brands/:brandId/loyalty/expiry-reminders` | `remind` | G: `loyalty:write` | Ручное напоминание о скором сгорании SMS: от 1 до 200 счетов. |

## loyalty-public

[Исходник](../../src/modules/loyalty-public/controllers/public-loyalty.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /public/locations/:locationId/certificates/:code` | `check` | P: `public` | Проверка кода в форме записи: статус, остаток и последний день. |
| `GET /public/locations/:locationId/loyalty/me` | `me` | P: `phone-token` | Сертификаты по подтверждённому телефону (`phoneToken`). |
| `GET /public/certificates/:token` | `page` | P: `public` | Страница сертификата по токену ссылки. |

## guest-page

[Исходник](../../src/modules/guest-page/controllers/public-guest-page.controller.ts). Контракт: [guest-page-api](../guest-page-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /public/booking-pages/:slug/my` | `find` | P: `phone-token` | Записи, визиты за год и бонусы по подтверждённому телефону. Только ключ, выданный на сайте Klendo. |

## mailings

[Исходники](../../src/modules/mailings/controllers/). Контракт: [mailings-api](../mailings-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /brands/:brandId/mailings/overview` | `overview` | G: `mailing:read` | Экран рассылок: настройки, сценарии с отчётом за 30 дней, филиалы, предупреждения, тексты. |
| `PUT /brands/:brandId/mailings/settings` | `updateSettings` | G: `mailing:write` | Ограничение частоты рассылок бренда. |
| `PUT /brands/:brandId/mailings/scenarios/:type` | `updateScenario` | G: `mailing:write` | Сохранение сценария. |
| `GET /brands/:brandId/mailings/promotions` | `promotions` | G: `mailing:read` | Акции, на которые может вести ссылка рассылки. |
| `POST /brands/:brandId/mailings/test` | `test` | G: `mailing:write` | SMS себе на телефон из профиля. |
| `GET /brands/:brandId/mailings/service-intervals` | `list` | G: `mailing:read` | Услуги филиала с «Напомнить о повторе». |
| `PUT /brands/:brandId/mailings/service-intervals` | `update` | G: `mailing:write` | До 500 услуг филиала за одну транзакцию. |
| `GET /brands/:brandId/mailings/sends` | `list` | G: `mailing:read` | Журнал рассылок. |
| `GET /brands/:brandId/mailings/campaigns` | `list` | G: `mailing:read` | Разовые рассылки. |
| `GET /brands/:brandId/mailings/campaigns/:id` | `get` | G: `mailing:read` | - |
| `POST /brands/:brandId/mailings/campaigns/preview` | `preview` | G: `mailing:write` | Сколько клиентов получат рассылку и почему остальные пропущены. |
| `POST /brands/:brandId/mailings/campaigns` | `create` | G: `mailing:write` | Отправка сейчас или по расписанию; повтор с тем же `Idempotency-Key` ничего не шлёт. |
| `PUT /brands/:brandId/mailings/campaigns/:id` | `update` | G: `mailing:write` | Только запланированная рассылка. |
| `POST /brands/:brandId/mailings/campaigns/:id/cancel` | `cancel` | G: `mailing:write` | Только запланированная рассылка. |
| `PATCH /brands/:brandId/clients/:id/mailings-opt-out` | `setMailingsOptOut` | G: `client:write` | Отказ клиента от рассылок бренда и возврат. Проверка `client:write`, не `mailing:write`. |
| `GET /public/mailing-links/:code` | `resolve` | P: `public` | Ссылка из SMS рассылки (`/r/<code>`): ведёт на страницу записи. Rate limit. |
| `POST /public/bookings/me/mailings-opt-out` | `optOutOfMailings` | P: `booking-client-token` | Отказ от рассылок по ссылке записи. |
| `DELETE /public/bookings/me/mailings-opt-out` | `optInToMailings` | P: `booking-client-token` | Возврат к рассылкам. |

## sms-connection и client-notifications

[SMS](../../src/modules/sms-connection/controllers/sms-connection.controller.ts), [уведомления клиентов](../../src/modules/client-notifications/controllers/client-notifications.controller.ts). Контракт: [client-notifications-api](../client-notifications-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /sms-providers` | `providers` | U: вход | Сервисы SMS, которые можно подключить. |
| `POST /locations/:locationId/sms-connection/check` | `check` | L: `location.settings:write` | Вход в сервис и список имён отправителя; ничего не сохраняет. Rate limit. |
| `PUT /locations/:locationId/sms-connection` | `connect` | L: `location.settings:write` | Подключение или замена сервиса; вход проверяется снова. Rate limit. |
| `DELETE /locations/:locationId/sms-connection` | `disconnect` | L: `location.settings:write` | Отключение; настройки и журнал остаются. |
| `POST /locations/:locationId/sms-connection/test` | `test` | L: `location.settings:write` | Тестовое SMS сразу, в любой час. |
| `GET /locations/:locationId/client-notifications` | `get` | L: `location.settings:write` | Настройки уведомлений клиентов филиала. |
| `PUT /locations/:locationId/client-notifications` | `update` | L: `location.settings:write` | - |
| `GET /locations/:locationId/sms-messages` | `search` | L: `location.settings:write` | Журнал SMS филиала, новые сверху. |

## oauth-server и mcp

[Согласие](../../src/modules/oauth-server/controllers/oauth-consent.controller.ts), [подключения бренда](../../src/modules/oauth-server/controllers/brand-ai-connections.controller.ts), [подключения платформы](../../src/modules/oauth-server/controllers/admin-ai-connections.controller.ts), [статистика](../../src/modules/mcp/controllers/admin-ai-usage.controller.ts), [MCP](../../src/modules/mcp/controllers/mcp.controller.ts). Контракт: [mcp-api](../mcp-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /oauth/requests/:id` | `read` | U: вход | Чтение запрос ни за кем не закрепляет, его закрепляет «Разрешить». Филиалы - где у человека `ai.connection:write` после `narrowClaims`; «Вся платформа» - роль `ADMIN`. |
| `POST /oauth/requests/:id/approve` | `approve` | L: `ai.connection:write` в каждом выбранном филиале | Бренд и филиалы активны, филиалы из выбранного бренда. Одобряет один человек: он становится хозяином подключения. `platform: true` - только роль `ADMIN`. Глобальное право админа чужие бренды не открывает. |
| `POST /oauth/requests/:id/deny` | `deny` | U: вход | Запрос ни за кем не закреплён. После «Разрешить» - 410. |
| `GET /brands/:brandId/ai-connections` | `list` | B: участник бренда | С `access.policy:write` в бренде - все подключения, иначе свои. |
| `DELETE /brands/:brandId/ai-connections/:id` | `revoke` | B: участник бренда | Своё - всегда, чужое - с `access.policy:write` в бренде. |
| `GET /admin/ai-connections` | `list` | P: администратор платформы | Подключения ко всей платформе. |
| `DELETE /admin/ai-connections/:id` | `revoke` | P: администратор платформы | Любое подключение. |
| `GET /admin/ai-usage` | `stats` | P: администратор платформы | - |
| `GET /mcp/.well-known/*`, `GET /mcp/oauth/authorize`, `POST /mcp/oauth/token`, `POST /mcp/oauth/register` | - | P: хост `MCP_PUBLIC_URL` | OAuth по RFC: PKCE, CIMD или DCR. `register` - строгий лимит. |
| `POST /mcp` | `post` | P: токен MCP | Подключение живо; права человека считаются при каждом вызове, у бренда урезаны `narrowClaims` по филиалам и уровню. Заголовок `Origin` - 403. |

## staff-notifications

[Исходник](../../src/modules/staff-notifications/controllers/staff-notifications.controller.ts). Контракт: [staff-notifications-api](../staff-notifications-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/staff-notifications` | `list` | U: доступ к филиалу из токена | Уведомления текущего пользователя в филиале, новые сверху. |
| `GET /staff-notifications/unread` | `unread` | U: вход | Непрочитанные по филиалам, где у пользователя есть доступ. |
| `POST /locations/:locationId/staff-notifications/:id/read` | `read` | U: доступ к филиалу из токена | Повтор допустим. |
| `POST /locations/:locationId/staff-notifications/read-all` | `readAll` | U: доступ к филиалу из токена | Прочитанными становятся все уведомления до `before`. |
| `GET /locations/:locationId/staff-notification-settings` | `getSettings` | U: доступ к филиалу из токена | Свои настройки в филиале. |
| `PUT /locations/:locationId/staff-notification-settings` | `saveSettings` | U: доступ к филиалу из токена | Охват `ALL` требует чтения записей (`STAFF_NOTIFICATION_SCOPE_FORBIDDEN`). |

## orders

[Исходник](../../src/modules/orders/controllers/orders.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /locations/:locationId/orders` | `create` | L: `order:write` | Произвольная цена: также sale.price.override:write. confirmImmediately: также order:write. Принимает существующий clientId; новый клиент создаётся отдельным API с G:client:write. |
| `GET /locations/:locationId/orders` | `search` | L: `order:read` | — |
| `GET /locations/:locationId/orders/status-counts` | `getStatusCounts` | L: `order:read` | — |
| `POST /locations/:locationId/orders/pricing` | `pricing` | L: `order:read` | Предпросмотр цен товаров, ничего не пишет. Выбор скидки не AUTO и своя цена: также sale.price.override:write. Последняя закупочная цена числом - только с inventory:read. |
| `GET /locations/:locationId/orders/:orderId` | `findById` | L: `order:read` | — |
| `GET /locations/:locationId/orders/:orderId/refund-split` | `refundSplit` | L: `order:write` | Как вернутся деньги по способам оплаты заказа: сертификаты, затем карта, затем наличные. |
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

## payroll

[Исходник](../../src/modules/payroll/periods/controllers/payroll-periods.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /locations/:locationId/payroll/periods` | `create` | L: `payroll:write` | — |
| `GET /locations/:locationId/payroll/locked-ranges` | `lockedRanges` | L: `payroll:read` | В текущем API это периоды блокировки ручных начислений; STAFF закрыто. |
| `GET /locations/:locationId/payroll/closed-ranges` | `closedRanges` | L: `payroll:read` или `booking:write` или `booking.own:write` или `order:write` или `order.return:write` или `order.void:write` или `loyalty.manage:write` | Утверждённые и выплаченные периоды, которых касается изменение визита или продажи: для предупреждения до изменения. |
| `GET /locations/:locationId/payroll/periods` | `search` | L: `payroll:read` | — |
| `GET /locations/:locationId/payroll/periods/status-counts` | `getStatusCounts` | L: `payroll:read` | — |
| `GET /locations/:locationId/payroll/periods/:id` | `findById` | L: `payroll:read` | — |
| `GET /locations/:locationId/payroll/periods/:id/report` | `report` | L: `payroll:read` | — |
| `GET /locations/:locationId/payroll/periods/:id/earnings` | `listPeriodEarnings` | L: `payroll:read` | — |
| `GET /locations/:locationId/payroll/periods/:id/uncounted-earnings` | `uncounted` | L: `payroll:read` | Начисления дней периода, записанные после расчёта. Пусто, если период не `CALCULATED`. |
| `GET /locations/:locationId/payroll/periods/:id/export/vedomost` | `exportVedomost` | L: `payroll.export:read` | — |
| `GET /locations/:locationId/payroll/periods/:id/export/payslips` | `exportPayslips` | L: `payroll.export:read` или `payroll.own:read` | Необязательный `staffId`: расчётный лист одного мастера. Own: `staffId` обязателен и только свой, иначе 403; период без своего результата - 404. |
| `POST /locations/:locationId/payroll/periods/:id/calculate` | `calculate` | L: `payroll:write` | — |
| `POST /locations/:locationId/payroll/periods/:id/approve` | `approve` | L: `payroll:write` | — |
| `POST /locations/:locationId/payroll/periods/:id/pay` | `pay` | L: `payroll:write` | — |
| `DELETE /locations/:locationId/payroll/periods/:id` | `delete` | L: `payroll:write` | — |
| `POST /locations/:locationId/payroll/results/:id/corrections` | `correct` | L: `payroll:write` | — |
| `GET /locations/:locationId/payroll/sync-failures` | `list` | L: `payroll:read` | Визиты и продажи, комиссии которых не записались после всех повторов; повторяются сами. |
| `POST /locations/:locationId/payroll/correction-preview` | `preview` | L: `booking:write` или `booking.own:write` или `booking.delete:write` | Какие корректировки в закрытых периодах сделает действие над записью. Только чтение; проверка по виду действия в теле. |

## product-import

[Исходник](../../src/modules/product-import/controllers/product-import.controller.ts). Контракт: [product-import-api](../product-import-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/product-import/template` | `template` | L: `product.location:write` | Шаблон файла. |
| `POST /locations/:locationId/product-import/preview` | `preview` | L: `product.location:write` | Что добавится, что похоже, что пропущено и где ошибки. |
| `POST /locations/:locationId/product-import/errors` | `errors` | L: `product.location:write` | Файл со строками с ошибками. |
| `POST /locations/:locationId/product-import` | `import` | L: `product.location:write` | Товары, категории, настройки филиала и остатки. |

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

## pricing-rules

[Исходники](../../src/modules/pricing/controllers/). Контракты: [pricing-stage2-api](../pricing-stage2-api.md) - [pricing-stage8-api](../pricing-stage8-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/pricing/week-map` | `weekMap` | L: `pricing:read` | Цена услуги на 7 дней для сотрудника, уровня или базового уровня. |
| `POST /locations/:locationId/pricing/explain` | `explain` | L: `pricing:read` | Из чего сложилась цена услуги, комплекса или товара на местное время. |
| `POST /locations/:locationId/pricing/rounding-preview` | `previewRounding` | L: `pricing:read` | Пример округления на реальных услугах. |
| `PUT /locations/:locationId/pricing/settings` | `update` | L: `pricing:write` | Шаг округления цен с наценками. |
| `GET /locations/:locationId/price-levels/matrix` | `getMatrix` | L: `pricing:read` | Услуги по категориям с ценой на каждом уровне. |
| `GET /locations/:locationId/price-levels/personal-prices` | `getPersonalPrices` | L: `pricing:read` | Личные цены активных сотрудников рядом с ценой их уровня. |
| `POST /locations/:locationId/price-levels/:levelId/bulk-fill/preview` | `previewFill` | L: `pricing:read` | Новая цена каждой услуги от базовой. |
| `POST /locations/:locationId/price-levels/:levelId/bulk-fill` | `applyFill` | L: `pricing:write` | Заполняет уровень для выбранных услуг. |
| `GET /locations/:locationId/price-rules` | `list` | L: `pricing:read` | Правила одного вида (по умолчанию наценки); `archived=true` - архив. |
| `GET /locations/:locationId/price-rules/summary` | `summary` | L: `pricing:read` | Карточки акций. |
| `POST /locations/:locationId/price-rules/preview` | `previewRule` | L: `pricing:read` | Статус, ближайшая дата и примеры правила; ничего не сохраняет. |
| `POST /locations/:locationId/price-rules/promo-code` | `promoCode` | L: `pricing:write` | Свободный случайный промокод; ничего не сохраняет. |
| `GET /locations/:locationId/price-rules/analytics` | `priceAnalytics` | L: `analytics.location:read` | Скидки и наценки за период. |
| `GET /locations/:locationId/price-rules/analytics/items` | `priceAnalyticsItems` | L: `analytics.location:read` | Позиции периода, цену которых изменила наценка, скидка или своя цена. |
| `GET /locations/:locationId/price-rules/analytics/items/export` | `exportPriceAnalyticsItems` | L: `analytics.location:read` | XLSX позиций фильтра. |
| `GET /locations/:locationId/price-rules/:ruleId` | `get` | L: `pricing:read` | - |
| `GET /locations/:locationId/price-rules/:ruleId/report` | `report` | L: `pricing:read` | Страница акции: итоги, сотрудники, вернувшиеся и невернувшиеся клиенты. |
| `GET /locations/:locationId/price-rules/:ruleId/not-returned/export` | `exportNotReturned` | L: `pricing:read` | XLSX клиентов, не записавшихся снова. |
| `POST /locations/:locationId/price-rules` | `create` | L: `pricing:write` | Созданные записи сохраняют свои цены. |
| `PUT /locations/:locationId/price-rules/:ruleId` | `update` | L: `pricing:write` | Заменяет содержимое правила; вид не меняется. |
| `PATCH /locations/:locationId/price-rules/:ruleId/enabled` | `setEnabled` | L: `pricing:write` | - |
| `POST /locations/:locationId/price-rules/:ruleId/archive` | `archive` | L: `pricing:write` | - |
| `POST /locations/:locationId/price-rules/:ruleId/restore` | `restore` | L: `pricing:write` | - |
| `POST /locations/:locationId/price-rules/:ruleId/duplicate` | `duplicate` | L: `pricing:write` | Копия выключена; у копии акции нет промокода. |
| `POST /locations/:locationId/service-price-changes/preview` | `preview` | L: `pricing:read` | Цена каждой строки сейчас и после изменения. |
| `POST /locations/:locationId/service-price-changes` | `create` | L: `pricing:write` | Применить сейчас или назначить с даты. |
| `GET /locations/:locationId/service-price-changes/upcoming` | `upcoming` | L: `service:read` | Ближайшая дата и назначенные цены услуг и комплексов для подсказок. |
| `GET /locations/:locationId/service-price-changes` | `list` | L: `pricing:read` | История изменений, назначенные сверху. |
| `GET /locations/:locationId/service-price-changes/:changeId` | `get` | L: `pricing:read` | - |
| `POST /locations/:locationId/service-price-changes/:changeId/cancel` | `cancel` | L: `pricing:write` | Только назначенное изменение. |
| `POST /locations/:locationId/service-price-changes/:changeId/rollback` | `rollback` | L: `pricing:write` | Возвращает прежние цены там, где их не меняли после. |
| `POST /locations/:locationId/product-price-changes/preview` | `preview` | L: `pricing:read` | Цена каждой строки сейчас и после изменения. |
| `POST /locations/:locationId/product-price-changes` | `create` | L: `pricing:write` | Применить сейчас или назначить с даты. |
| `GET /locations/:locationId/product-price-changes/upcoming` | `upcoming` | L: `product.catalog:read` или `product.location:read` | Ближайшая дата и назначенные цены товаров для подсказок. |
| `GET /locations/:locationId/product-price-changes` | `list` | L: `pricing:read` | История изменений, назначенные сверху. |
| `GET /locations/:locationId/product-price-changes/:changeId` | `get` | L: `pricing:read` | - |
| `POST /locations/:locationId/product-price-changes/:changeId/cancel` | `cancel` | L: `pricing:write` | Только назначенное изменение. |
| `POST /locations/:locationId/product-price-changes/:changeId/rollback` | `rollback` | L: `pricing:write` | Возвращает прежние цены там, где их не меняли после. |
| `GET /locations/:locationId/service-prices/export` | `export` | L: `pricing:read` | XLSX цен услуг и комплексов. |
| `GET /locations/:locationId/service-prices/template` | `template` | L: `pricing:read` | Шаблон файла. |
| `POST /locations/:locationId/service-prices/import/preview` | `preview` | L: `pricing:write` | Проверка файла: изменения цен и ошибки строк. |
| `POST /locations/:locationId/service-prices/import` | `import` | L: `pricing:write` | Применить сейчас или с даты. |
| `GET /locations/:locationId/product-prices/export` | `export` | L: `pricing:read` | XLSX цен товаров. |
| `GET /locations/:locationId/product-prices/template` | `template` | L: `pricing:read` | Шаблон файла. |
| `POST /locations/:locationId/product-prices/import/preview` | `preview` | L: `pricing:write` | Проверка файла: изменения цен и ошибки строк. |
| `POST /locations/:locationId/product-prices/import` | `import` | L: `pricing:write` | Применить сейчас или с даты. |
| `GET /public/locations/:locationId/promotions/:promotionId` | `get` | P: `public` | Акция по общей ссылке: условия без промокода. |

## staff-insights

[Исходник](../../src/modules/staff-insights/controllers/staff-status-impact.controller.ts), [показатели](../../src/modules/staff-insights/controllers/staff-performance.controller.ts), [ресурсы](../../src/modules/staff-insights/controllers/resource-insights.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /locations/:locationId/staff-insights/:id/status-impact` | `statusImpact` | L: `staff:write` | Только чтение: что сделают деактивация, удаление и активация. Не меняет данные. |
| `GET /locations/:locationId/staff-insights/performance` | `performanceOf` | L: `analytics.location:read` | Выручка, визиты и повторные клиенты мастеров. Без права карточки сотрудников показывают всё, кроме этих показателей. |
| `GET /locations/:locationId/staff-insights/resources` | `read` | L: `analytics.location:read` | Загрузка и выручка ресурсов за период. |
| `GET /locations/:locationId/staff-insights/resources/export` | `export` | L: `analytics.location:read` | XLSX того же отчёта: лист «Отчёт», период и блок «Ресурсы». |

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
| `PUT /locations/:locationId/staff-shifts` | `replaceStaffShifts` | L: `staff:write` | Смены нескольких сотрудников за период. |
| `PUT /locations/:locationId/staff/:id/shifts` | `replaceShifts` | L: `staff:write` | — |

## platform-requests

[Исходники](../../src/modules/platform-requests/controllers/). Контракт: [platform-requests](../platform-requests.md).

Файлы обращений - приватные (см. [files](#files)).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /public/support-requests` | `create` | P: гость или вход | Вложения (`fileIds` из `POST /private-files`) только после входа, свои и ещё не использованные. |
| `POST /public/feedback` | `create` | P: `public` | Без регистрации; нужны имя и хотя бы один контакт. Rate limit. |
| `POST /telegram/support/requests` | `receive` | P: ключ бота | Снаружи закрыт в nginx. |
| `GET /admin/platform/requests` | `search` | P: администратор платформы | - |
| `GET /admin/platform/requests/counts` | `counts` | P: администратор платформы | - |
| `GET /admin/platform/requests/:id` | `findOne` | P: администратор платформы | - |
| `PATCH /admin/platform/requests/:id` | `update` | P: администратор платформы | - |
| `POST /admin/platform/requests/:id/replies` | `reply` | P: администратор платформы | - |
| `POST /admin/platform/requests/:id/client-messages` | `addClientMessage` | P: администратор платформы | - |
| `DELETE /admin/platform/requests/:id` | `remove` | P: администратор платформы | - |

## platform-sms

[Исходник](../../src/modules/platform-sms/controllers/platform-sms.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /admin/platform/sms` | `search` | P: администратор платформы | Без текста и имени клиента, телефон скрыт частично. Закрыт для ИИ-агента. |

## platform-businesses

[Исходник](../../src/modules/platform-businesses/controllers/platform-businesses.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /admin/platform/businesses` | `search` | P: администратор платформы | - |
| `GET /admin/platform/businesses/counts` | `counts` | P: администратор платформы | - |
| `GET /admin/platform/businesses/:brandId` | `card` | P: администратор платформы | - |
| `GET /admin/platform/businesses/:brandId/activity` | `activity` | P: администратор платформы | - |
| `GET /admin/platform/businesses/:brandId/members` | `members` | P: администратор платформы | - |
| `PATCH /admin/platform/businesses/:brandId/profile` | `updateProfile` | P: администратор платформы | - |
| `PUT /admin/platform/businesses/:brandId/not-renewing` | `markNotRenewing` | P: администратор платформы | - |
| `DELETE /admin/platform/businesses/:brandId/not-renewing` | `clearNotRenewing` | P: администратор платформы | - |

## platform-users

[Исходник](../../src/modules/platform-users/controllers/platform-users.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /admin/platform/users` | `search` | P: администратор платформы | - |
| `GET /admin/platform/users/summary` | `summary` | P: администратор платформы | - |
| `GET /admin/platform/users/:id` | `card` | P: администратор платформы | - |
| `GET /admin/platform/users/:id/sign-ins` | `signIns` | P: администратор платформы | - |
| `POST /admin/platform/users/:id/resend-confirmation` | `resendConfirmation` | P: администратор платформы | - |
| `POST /admin/platform/users/:id/send-password-help` | `sendPasswordHelp` | P: администратор платформы | - |
| `POST /admin/platform/users/:id/end-sessions` | `endSessions` | P: администратор платформы | - |

## platform-notes

[Исходник](../../src/modules/platform-notes/controllers/platform-notes.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /admin/platform/notes` | `search` | P: администратор платформы | - |
| `POST /admin/platform/notes` | `create` | P: администратор платформы | - |
| `PATCH /admin/platform/notes/:id` | `update` | P: администратор платформы | - |
| `DELETE /admin/platform/notes/:id` | `remove` | P: администратор платформы | - |
| `POST /admin/platform/notes/:id/done` | `done` | P: администратор платформы | - |

## platform-analytics

[Исходник](../../src/modules/platform-analytics/controllers/platform-analytics.controller.ts). Контракт: [platform-analytics](../platform-analytics.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /admin/platform/analytics/growth` | `growth` | P: администратор платформы | - |
| `GET /admin/platform/analytics/money` | `money` | P: администратор платформы | - |
| `GET /admin/platform/analytics/clients` | `clients` | P: администратор платформы | - |
| `GET /admin/platform/analytics/services` | `services` | P: администратор платформы | - |
| `GET /admin/platform/analytics/usage` | `usage` | P: администратор платформы | - |
| `GET /admin/platform/analytics/leads` | `leads` | P: администратор платформы | - |
| `GET /admin/platform/analytics/drill` | `drill` | P: администратор платформы | - |

## platform-overview

[Исходник](../../src/modules/platform-overview/controllers/platform-overview.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /admin/platform/attention` | `attention` | P: администратор платформы | - |
| `GET /admin/platform/attention/snoozed` | `snoozed` | P: администратор платформы | - |
| `PUT /admin/platform/attention/snooze` | `snooze` | P: администратор платформы | - |
| `DELETE /admin/platform/attention/snooze` | `wake` | P: администратор платформы | - |
| `GET /admin/platform/kpis` | `kpis` | P: администратор платформы | - |
| `GET /admin/platform/expiring` | `expiring` | P: администратор платформы | - |
| `GET /admin/platform/badges` | `badges` | P: администратор платформы | - |
| `GET /admin/platform/search` | `search` | P: администратор платформы | - |

## platform-health

[Исходник](../../src/modules/platform-health/controllers/platform-health.controller.ts)

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /admin/platform/health` | `report` | P: администратор платформы | - |
| `GET /admin/platform/health/history` | `history` | P: администратор платформы | - |

## admin-emails

[Исходник](../../src/modules/notifications/controllers/admin-emails.controller.ts). Описание: [frontend-email-notifications](../frontend-email-notifications.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /admin/notifications/emails/overview` | `overview` | P: администратор платформы | - |
| `GET /admin/notifications/emails/settings` | `settings` | P: администратор платформы | - |
| `GET /admin/notifications/emails/counts` | `counts` | P: администратор платформы | - |
| `GET /admin/notifications/emails` | `search` | P: администратор платформы | Журнал писем. |
| `POST /admin/notifications/emails/retry` | `retryMany` | P: администратор платформы | Массовый повтор. |
| `POST /admin/notifications/emails/cancel` | `cancelMany` | P: администратор платформы | Массовая отмена. |
| `POST /admin/notifications/emails/test` | `test` | P: администратор платформы | - |
| `GET /admin/notifications/emails/:id` | `details` | P: администратор платформы | - |
| `GET /admin/notifications/emails/:id/preview` | `preview` | P: администратор платформы | - |
| `POST /admin/notifications/emails/:id/retry` | `retry` | P: администратор платформы | - |
| `POST /admin/notifications/emails/:id/cancel` | `cancel` | P: администратор платформы | - |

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

## telegram

[Кабинет](../../src/modules/telegram/controllers/user-telegram.controller.ts), [бот](../../src/modules/telegram/controllers/telegram-bot.controller.ts), [карточки](../../src/modules/telegram/controllers/telegram-card-refresh.controller.ts). Контракт: [telegram-bot-api](../telegram-bot-api.md).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `GET /users/me/telegram` | `state` | U: `own-account` | - |
| `POST /users/me/telegram/link-token` | `linkToken` | U: `own-account` | Для любого пользователя кабинета. |
| `DELETE /users/me/telegram` | `disconnect` | U: `own-account` | - |
| `PUT /users/me/telegram/brand` | `chooseBrand` | U: `accessible-brands` | Бизнес без доступа - 403. |
| `POST /telegram/links`, `POST /telegram/session`, `POST /telegram/links/blocked` | `connect`, `session`, `blocked` | P: ключ бота `X-Bot-Key` | Снаружи закрыто в nginx. Связь должна быть живой: после сброса пароля её нет. |
| `POST /telegram/support/person` | `person` | P: ключ бота `X-Bot-Key` | [TelegramSupportController](../../src/modules/telegram/controllers/telegram-support.controller.ts). Для бота поддержки: имя, email и бизнесы. Снаружи закрыто в nginx. |
| `POST /telegram/cards/:id/refresh` | `refresh` | U: своя карточка | Чужая или удалённая - 404. |
| `GET /telegram/cards/:id` | `getCard` | U: своя карточка | [TelegramNoticeCardsController](../../src/modules/staff-notifications/controllers/telegram-notice-cards.controller.ts). Запись и действия - по правам сейчас, чужая карточка - 404. |
| `POST /telegram/cards` | `sendRequests` | L: `booking:write` или `booking.own:write`, проверяет сервис | Там же. При own-записи только свои заявки. Без права - 403, бот не подключён - 404. |

## assistant-chat

[Вопросы](../../src/modules/assistant-chat/controllers/assistant-chat.controller.ts), [действия](../../src/modules/assistant-chat/controllers/assistant-actions.controller.ts). Контракт: [telegram-bot-api](../telegram-bot-api.md#the-ai-token-of-the-person).

| API | Метод | Проверка | Уточнение |
| --- | --- | --- | --- |
| `POST /assistant/messages` | `ask` | U: `accessible-brands` | Бизнес без доступа - 403. Данные инструменты читают по правам человека, `invite` проверяет филиал, `reviewCard` - карточку и отзыв. |
| `POST /assistant/stop` | `stop` | U: свой вопрос | Чужой или законченный ничего не меняет. |
| `POST /assistant/actions/:id/confirm`, `drop`, `check` | `confirm`, `drop`, `check` | U: своё действие | Чужое - 404. Права на само действие проверяются в момент нажатия. |
| `GET /brands/:brandId/ai-usage` | `find` | B: `billing:read` | Без текстов вопросов: число запросов по людям. |
| `GET /admin/ai-spending?month=YYYY-MM` | `spending` | P: администратор платформы | - |
