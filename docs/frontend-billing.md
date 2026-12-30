# Frontend: тарифы и подписки

Контракты сверены с backend на 2026-11-15 (повторно после рефакторинга модуля биллинга: пути и формы ответов не менялись, исправлены неточности документа). Реализованы фазы 1–4 [плана подписок](./subscriptions-plan.md): тарифы и цены, публичный API цен, подписка бренда с триалом, офлайн-оплата с подтверждением админом, смена тарифа, лимиты, блокировка онлайн-записи, напоминания и письма, админка платформы. Онлайн-оплата (bePaid) и автопродление пока не подключены, но контракт под них уже готов (`nextAction`, раздел 6).

Документ описывает, **что** отдаёт API и **какую логику** нужно повторить на фронтенде. Вёрстку, тексты (кроме обязательных из раздела 8), компоненты и расположение экранов фронтенд выбирает сам. Предложения по экранам ниже только ориентир.

Читать вместе с актуальной OpenAPI `/api-json` (схемы и все варианты `nextAction`) и [словарём permissions](./frontend-permissions.json) (новый claim `billing`).

## 1. Что сделано на backend

| Что | Где на фронтенде |
| --- | --- |
| Тарифы и цены по странам в БД, версии цен с датой начала | Админка платформы: «Тарифы» |
| `GET /public/billing/plans` без авторизации | Маркетинговая `/pricing` вместо констант `TARIFFS` |
| Подписка бренда: триал 30 дней, состояния `TRIAL / ACTIVE / PAST_DUE / EXPIRED / SUSPENDED` | Баннер в `DashboardShell`, страница блокировки, раздел «Подписка» |
| Запрос на продление `KL-000123` с зафиксированной суммой, подтверждает админ | Раздел «Подписка», админка «Платежи» |
| Смена тарифа с пересчётом остатка в дни | Раздел «Подписка» |
| Лимиты сотрудников и филиалов, мягкое превышение | Обработка `409` при создании сотрудника и филиала |
| Онлайн-запись закрывается для заблокированного бренда | Публичная запись |
| Письма владельцу и админу (напоминания, заявка, оплата) | Ссылки ведут в `/app/brands/:brandId/billing` и `/admin/payments?search=KL-…` |
| Новый claim `billing` (только OWNER), `PERMISSIONS_VERSION = 3` | Видимость раздела «Подписка» |

**Биллинг включён всегда.** Отдельного запуска нет: каждый новый бренд получает подписку с триалом при создании. На stage у брендов, существовавших на 2026-11-15, триал до 2026-12-15. Бренд без подписки (например, созданный сидом) — в состоянии `FREE`: баннеров, лимитов и блокировок нет, в `subscription-states` его нет. Фронтенд должен корректно показывать и такой бренд.

Блокировка и лимиты дополнительно включаются флагом `enforcementEnabled` в настройках. Пока он выключен, `isBlocked` всегда `false`, а лимиты не проверяются, но состояние, даты и баннеры уже работают.

## 2. Общие правила API

- Ответы в `BaseResponseDto`: `{ isSuccess, responseCode, responseMessage, responseValue }`. Ошибки: `isSuccess: false`, `responseCode` — код из раздела 9, `responseValue` — данные ошибки или `null`.
- **Деньги — строки** с двумя знаками: `"29.00"`. Валюта отдельным полем (`"BYN"`). Не считать деньги в `number`, только форматировать.
- **Даты — ISO UTC.** Концы периодов (`trialEndsAt`, `paidUntil`, `accessEndsAt`, `graceEndsAt`) **исключающие**: это полночь следующего дня в часовом поясе бренда. Для текста «доступ до 13 декабря включительно» использовать готовое поле `lastAccessDate` (`"2026-12-13"`, локальная дата бренда), а не форматировать `accessEndsAt` самостоятельно.
- `daysLeft` — уже посчитанные календарные дни в поясе бренда: в `TRIAL`/`ACTIVE` до `accessEndsAt`, в `PAST_DUE` до `graceEndsAt`, иначе `null`. Никогда не отрицательное.
- Пагинация — стандартные `page`, `pageSize`, `orderBy`, `orderDirection`, `isExport`. Ответ `{ items, page, totalItems, totalPages, isExport }`: `pageSize` в ответе нет, брать из запроса.
- Массивы в query передаются повторением ключа: `?state=PAST_DUE&state=EXPIRED`.

## 3. Права и видимость

| Кто | Что доступно |
| --- | --- |
| Любой вошедший пользователь | `GET /users/me/subscription-states`, `GET /users/me/trial-eligibility` |
| OWNER бренда (`billing:read`) | Чтение раздела «Подписка» |
| OWNER бренда (`billing:write`) | Создание и отмена заявок, смена тарифа |
| Админ платформы (`UserRole.ADMIN`) | Всё под `/admin/billing/*` |

`billing` — claim области бренда (`B:<brandId>`), не настраивается в «Правах ролей» и есть только у OWNER. Пункт меню «Подписка» показывать по `permissions['B:'+brandId]?.billing`, как остальные claims (см. [управление доступом](./frontend-access-management.md)). Не вычислять его из роли.

После обновления backend `PERMISSIONS_VERSION` вырос до 3: запросы со старым access-токеном получат `409 TOKEN_PAYLOAD_STALE`, и существующая обработка этой ошибки обновит токен через refresh. Отдельно ничего делать не нужно.

## 4. Публичные цены (маркетинг)

`GET /public/billing/plans?country=BY` — без авторизации, rate limit как у других публичных ручек, `Cache-Control: public, max-age=300, stale-while-revalidate=600`.

```ts
{
  country: 'BY',               // запрошенная страна (или defaultCountryCode)
  pricingCountry: 'BY',        // чьи цены отданы: страна без своих цен получает цены BY
  currency: 'BYN',
  trialDays: 30,
  yearlyDiscountPercent: 17,   // максимальная скидка за год среди тарифов, null — нет годовых цен
  plans: [
    {
      code: 'master', name: 'Мастер', position: 1, pricingMode: 'STANDARD',
      staffLimit: 1, locationLimit: 1,
      prices: {
        MONTH: { amount: '29.00', monthlyAmount: '29.00', discountPercent: null },
        YEAR:  { amount: '290.00', monthlyAmount: '24.17', discountPercent: 17 },
      },
      upcomingPrices: [{ billingPeriod: 'MONTH', amount: '35.00', effectiveFrom: '2027-01-01T...' }],
    },
    // team, network-8, network-15, network-45: у «Сети до N» locationLimit = null
    { code: 'network', name: 'Сеть', position: 6, pricingMode: 'CUSTOM',
      staffLimit: null, locationLimit: null, prices: null, upcomingPrices: [] },
  ],
}
```

- Только активные публичные тарифы, уже отсортированы по `position`.
- `staffLimit` / `locationLimit` = `null` — без ограничений.
- `pricingMode: 'CUSTOM'` (`prices: null`) — «индивидуально», кнопка «Связаться» на `support@klendo.by`.
- Описания и списки преимуществ тарифов остаются на фронтенде, ключ — `code`. Округление «от 24 BYN» — на фронтенде.
- `upcomingPrices` можно показать как «с 1 января — 35 BYN» или не показывать.
- Неверный формат `country` → `400`. Сайт пока всегда передаёт `BY`.

**Кэш.** Next.js: серверный `fetch` с `{ next: { revalidate: 300, tags: ['billing-plans'] } }`. Если backend недоступен при сборке, оставить запасные `TARIFFS` и предупреждение в логе сборки.

## 5. CRM: состояние подписки

### 5.1 Состояния

| `state` | Что значит | Доступ |
| --- | --- | --- |
| `FREE` | У бренда нет подписки (например, создан сидом) | Полный, ничего не показывать |
| `TRIAL` | Пробный период | Полный, лимитов нет |
| `ACTIVE` | Оплачено | Полный, лимиты тарифа |
| `PAST_DUE` | Оплата закончилась, идут льготные дни (3 дня, плюс 3 дня при открытой заявке) | Полный, красный баннер |
| `EXPIRED` | Льготные дни прошли | Блокировка (если `isBlocked`) |
| `SUSPENDED` | Админ приостановил вручную | Блокировка (если `isBlocked`) |

Состояние вычисляется на backend при каждом запросе. Решать «заблокирован ли бренд» по `isBlocked`, а не по `state`: он учитывает `enforcementEnabled`.

### 5.2 Список состояний для баннера и блокировки

`GET /users/me/subscription-states` — массив по всем брендам пользователя из токена. Бренды в `FREE` не возвращаются: нет элемента — нет баннера и блокировки.

```ts
[{
  brandId: string,
  state: 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'EXPIRED' | 'SUSPENDED',
  isBlocked: boolean,
  accessEndsAt: string,         // в OpenAPI nullable (общая схема), в этом списке всегда заполнено
  lastAccessDate: '2026-12-13',
  graceEndsAt: string,          // то же
  daysLeft: number | null,
  overLimit: boolean,          // использование выше лимитов тарифа
  awaitsManager: boolean,      // открыта заявка менеджеру; неоконченная онлайн-оплата сюда не входит
  isRenewalExpected: boolean,  // карта спишется сама: не напоминать об оплате
  isOwner: boolean,            // показывать ли «Продлить» и действия владельца
}]
```

Этого хватает для баннера и страницы блокировки без прав `billing` (их видят и управляющие, и сотрудники). TanStack Query: `staleTime` 1 минута, инвалидировать после действий в разделе «Подписка» и после смены бренда.

### 5.3 Баннер в `DashboardShell`

Логика (тексты и вид — на усмотрение фронтенда):

| Условие | Владелец (`isOwner`) | Управляющий и сотрудник |
| --- | --- | --- |
| `awaitsManager` | «Запрос отправлен, мы свяжемся с вами. Доступ сохранится до {lastAccessDate}» (в `PAST_DUE` — до {graceEndsAt}) | — |
| `TRIAL`, `daysLeft <= 7` | «Пробный период заканчивается через {daysLeft} дн.» + «Выбрать тариф» | — |
| `ACTIVE`, `daysLeft <= 7` | «Подписка заканчивается {lastAccessDate}» + «Продлить» | — |
| `PAST_DUE` | Красный: «Подписка закончилась» + «Продлить», работа приостановится с даты `graceEndsAt` | «Подписка бренда закончилась. Обратитесь к владельцу, иначе с {graceEndsAt} работа будет приостановлена» |
| `overLimit` | «Сотрудников/филиалов больше, чем позволяет тариф. Добавить новых нельзя» + «Сменить тариф» | — |

Порог 7 дней — рекомендация, совпадает с первым напоминанием на почту.

`graceEndsAt` — первый день без доступа (полночь в поясе бренда), готовой локальной даты для него нет. Форматировать как дату в поясе бренда («работа приостановится с 16 декабря»), а не в поясе браузера, иначе у пользователя в другом поясе дата съедет на день.

### 5.4 Страница блокировки

Если у текущего бренда `isBlocked`, layout бренда рендерит **страницу вместо дочерних маршрутов** и не запрашивает данные кабинета. Не делать модальное окно поверх кабинета: его легко убрать в DevTools.

- **Владелец, `EXPIRED`:** «Подписка закончилась {lastAccessDate}. Все данные сохранены». Тот же компонент выбора тарифа и оплаты, что в разделе «Подписка» (раздел 6). Если заявка уже есть, показать её и «Мы свяжемся с вами». Кнопки «Выгрузить клиентов» и «Выгрузить записи»: экспорт продолжает работать.
- **Управляющий и сотрудник:** «Работа в кабинете приостановлена. Обратитесь к владельцу бренда».
- **`SUSPENDED`:** «Доступ приостановлен. Свяжитесь с поддержкой: support@klendo.by». Причину (`suspendReason`) владелец видит в `GET /brands/:brandId/subscription`.
- Переключатель брендов остаётся доступным.

Backend API кабинета **не закрывает**: блокирует только фронтенд. Единственное ограничение на backend — онлайн-запись (раздел 7).

## 6. CRM: раздел «Подписка» (только OWNER)

Маршрут `/app/brands/:brandId/billing`: на него ведут ссылки из писем владельцу (`{FRONTEND_DOMAIN}/app/brands/:brandId/billing`). Если маршрут будет другим, поменять `BillingLinkService.billing`.

### 6.1 Ручки

| Метод | Путь | Права | Ответ |
| --- | --- | --- | --- |
| GET | `/brands/:brandId/subscription` | `billing:read` | Полное состояние (6.2) |
| GET | `/brands/:brandId/subscription/payment-quote?planCode&billingPeriod` | `billing:read` | Расчёт оплаты (6.3) |
| POST | `/brands/:brandId/subscription/payments` | `billing:write` | Тело `{ planCode, billingPeriod, comment? }` → `{ payment, nextAction }` |
| GET | `/brands/:brandId/subscription/payments` | `billing:read` | История заявок и оплат, пагинация, `orderBy`: `createdAt` / `number` / `paidAt` |
| GET | `/brands/:brandId/subscription/payments/:id` | `billing:read` | `{ payment, nextAction }` |
| POST | `/brands/:brandId/subscription/payments/:id/cancel` | `billing:write` | Отмена своей `PENDING` заявки → `payment` |
| GET | `/brands/:brandId/subscription/plan-change-quote?planCode` | `billing:read` | Расчёт смены тарифа (6.5) |
| POST | `/brands/:brandId/subscription/plan-change` | `billing:write` | Тело `{ planCode }` → полное состояние |
| PUT | `/brands/:brandId/subscription/auto-renewal/:purpose` | `billing:write` | Включить автопродление (6.7): `{ expectedAmount, consentVersion }` → полное состояние |
| DELETE | `/brands/:brandId/subscription/auto-renewal/:purpose` | `billing:write` | Выключить → полное состояние |
| DELETE | `/brands/:brandId/subscription/card` | `billing:write` | Удалить карту, автопродление выключится → полное состояние |
| GET | `/brands/:brandId/subscription/events` | `billing:read` | Журнал событий, пагинация |

### 6.2 Полное состояние

```ts
{
  state: 'FREE' | 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'EXPIRED' | 'SUSPENDED',
  isBlocked: boolean,
  plan: { code, name, pricingMode, staffLimit, locationLimit } | null, // null в триале до выбора
  billingPeriod: 'MONTH' | 'YEAR' | null,
  countryCode: 'BY', pricingCountry: 'BY', currency: 'BYN',
  trialEndsAt, paidUntil, accessEndsAt, graceEndsAt: string | null,
  lastAccessDate: string | null,
  daysLeft: number | null,
  suspendReason: string | null,
  limits: { staff: number | null, locations: number | null }, // действующие сейчас, null — без лимита
  usage: { staff: number, locations: number },
  overLimit: boolean,
  needsCustomPlan: boolean,       // ни один стандартный тариф не вмещает бренд → «Сеть», support@klendo.by
  pendingPayment: SubscriptionPayment | null,
  customPrices: { currency, MONTH: string | null, YEAR: string | null } | null, // для тарифа CUSTOM
  autoRenewal: AutoRenewal | null, // тарифа (6.7); null: выключено и включить нельзя (нет карты или нечего продлевать)
  card: { brand, last4, expiresMonth, expiresYear } | null, // одна на тариф и ИИ
  enforcementEnabled: boolean,
}
```

Список тарифов для выбора брать из `GET /public/billing/plans?country={countryCode}` (TanStack Query, `staleTime` 10 минут). Текущий тариф — по `plan.code`. В триале лимиты не действуют (`limits.staff` и `limits.locations` = `null`), но тариф, который не вмещает `usage`, оплатить нельзя: это показывает `payment-quote`.

### 6.3 Оплата (запрос на продление)

1. Владелец выбирает тариф и период. Фронтенд запрашивает `payment-quote`:

   ```ts
   {
     plan: { code, name, ... }, billingPeriod: 'YEAR',
     countryCode: 'BY', currency: 'BYN', amount: '290.00',
     periodStart: string, periodEnd: string, // какой период оплачивается при оплате сегодня
     limits: { staff, locations }, usage: { staff, locations },
     fits: boolean,    // тариф вмещает текущее использование
     allowed: boolean, // можно ли создать заявку
     canPayOnline: boolean, // можно ли заплатить картой
     renewal: { amount, nextChargeAt } | null, // следующее списание; null: кнопки «с автопродлением» нет
   }
   ```

   `allowed = fits || isBlocked`: заблокированный бренд может оплатить даже тариф меньше использования (превышение останется мягким), остальные — нет. При `fits: false` показать, чего не хватает (`limits` против `usage`), и предложить больший тариф или «Сеть».

   Дни триала не сгорают: при оплате в триале `periodStart` = конец триала.

2. `POST .../payments` с телом `{ planCode, billingPeriod, expectedAmount, way, comment? }`. `expectedAmount` - сумма из расчёта на экране: если цена изменилась, придёт `PAYMENT_QUOTE_CHANGED`, нужно показать новый расчёт. `way`: `ONLINE` (только при `canPayOnline`) или `MANUAL` - заявка менеджеру (`comment` вернётся в платеже как `ownerComment`). Ответ `{ payment, nextAction }`. Сумма и номер зафиксированы в заявке и не меняются при изменении цен.

3. Обработать `nextAction` по `type`, **не по провайдеру**:

   ```ts
   type PaymentNextAction =
     | { type: 'INSTRUCTIONS'; reference: string; amount: string; currency: string; expiresAt: string | null }
     | { type: 'REDIRECT'; url: string; expiresAt: string | null }
     | { type: 'FORM_POST'; url: string; fields: Record<string, string>; expiresAt: string | null }
     | { type: 'NONE' };
   ```

   - `INSTRUCTIONS` (заявка менеджеру): показать «Запрос {reference} отправлен. **Мы свяжемся с вами**». Реквизиты присылает менеджер. Контакты для вопросов: support@klendo.by.
   - `REDIRECT`: `window.location.href = url`. `FORM_POST`: отправить форму с `fields` на `url`. Оба случая - одна функция.
   - Человек возвращается в раздел «Подписка» с `?payment=<id>`. Чем кончилось, говорит `POST .../payments/:id/check`: повторять, пока платёж `PENDING`. Параметры, которые добавил платёжный сервис, из адреса убрать.
   - `NONE`: платёж уже не ждёт действий (оплачен, отменён, истёк), показать его статус.

   Неизвестный `type` трактовать как `NONE`, чтобы новые провайдеры не ломали старый фронтенд.

4. Пока заявка открыта, `pendingPayment` заполнен: показывать её вместо формы оплаты, с кнопкой «Отменить заявку». Открытая заявка одна: новая заявка автоматически отменяет предыдущую (`failureReason: 'replaced'`).

   Открытую онлайн-оплату не закрыть, пока платёжный сервис молчит (`PAYMENT_STATUS_UNKNOWN`), открывает страницу (`PAYMENT_OPENING`) или деньги в пути (`PAYMENT_IN_PROGRESS`). Если она уже оплачена, придёт `PAYMENT_JUST_PAID`: перечитать подписку. Та же покупка ещё раз отдаёт ту же страницу.

   «Оплатить с автопродлением» - то же тело и `renewal: { expectedAmount: renewal.amount, consentVersion }`, только с `way: 'ONLINE'`. Без `renewal` - разовая оплата.

Открытая заявка менеджеру один раз продлевает льготный период ещё на 3 дня, поэтому `graceEndsAt` может сдвинуться после отправки. Перечитать состояние и `subscription-states` после создания и отмены.

**Платёж** (`SubscriptionPayment`):

```ts
{
  id, number: 123, displayNumber: 'KL-000123',
  planName, billingPeriod, countryCode, currency, amount,
  source: 'ONLINE' | 'MANUAL' | 'GIFT',
  title: string | null, // своя услуга: за что платёж
  status: 'PENDING' | 'PAID' | 'FAILED' | 'CANCELED' | 'EXPIRED',
  method: 'BANK_TRANSFER' | 'ERIP' | 'CASH' | 'CARD' | 'OTHER' | 'NONE' | null,
  reference: string | null, failureReason: string | null, ownerComment: string | null,
  expiresAt, paidAt, periodStart, periodEnd: string | null,
  createdAt: string,
  createdByRole: 'OWNER' | 'ADMIN' | 'SYSTEM' | 'PROVIDER' | 'PAYER', // PAYER: оплатили по ссылке
  // только в истории платежей
  refundedAmount: string, // сколько вернули, '0.00' - ничего
  isRefunding: boolean,   // возврат начат и ещё не закончен
  isMoneyHeld: boolean,   // деньги пришли, но не засчитаны, мы разбираемся
  documents: [{ kind: 'CONFIRMATION' | 'ACT' | 'REFUND' | 'RECEIPT', subjectId, number, issuedAt }],
}
```

Подпись статуса в истории: `isRefunding` - «Возвращаем», `refundedAmount` равно `amount` - «Возвращена», больше нуля - «Возвращена часть», `isMoneyHeld` - «Не засчитана». Возврат не меняет `status`: платёж остаётся `PAID`.

**Документы.** Подписи: `CONFIRMATION` - «Подтверждение оплаты», `ACT` - «Акт», `REFUND` - «Возврат», `RECEIPT` - «Квитанция». Открыть: `GET /brands/:brandId/subscription/payments/:id/documents/:kind/:subjectId` → `{ url, expiresAt }`. Ссылка живёт час, запрашивать по нажатию. `PAYMENT_DOCUMENT_UNAVAILABLE` (502) - предложить попробовать позже.


- `GIFT` — дни, подаренные поддержкой (сумма `0.00`).
- `EXPIRED` — заявка не оплачена за `paymentRequestTtlDays` (по умолчанию 14 дней) и закрыта автоматически (крон раз в час). Срок конкретной заявки — её `expiresAt`.
- `failureReason` у отменённых: `canceled_by_owner`, `canceled_by_admin`, `replaced` (создана новая заявка), `plan_changed` (тариф сменили, и заявка по старому тарифу закрыта), `terms_changed` (изменились условия «Сети»), `country_changed` (сменилась страна цен), `brand_deleted`, `paid_otherwise` (заплатили иначе), `page_failed` (страница оплаты не открылась), `money_not_applied` (деньги пришли, но не засчитаны, мы разбираемся). У онлайн-оплаты со статусом `FAILED` - причина отказа из `OnlineDeclineReason`. Для подписи в истории.

### 6.4 История событий

`GET .../events` → страница `{ items: [{ id, type, actorRole, payload, createdAt }], page, totalItems, totalPages }`, `orderBy`: только `createdAt`. `type` из `SubscriptionEventType` (`TRIAL_STARTED`, `PAYMENT_CREATED`, `PAYMENT_APPLIED`, `PLAN_CHANGED`, `PERIOD_EXTENDED`, `SUSPENDED`, `RESUMED` и т. д.). `payload` — свободный объект, полезен для деталей (номер платежа, даты). Внутренних заметок админа в нём нет. Показывать необязательно: это для «Истории» внизу раздела.

### 6.5 Смена тарифа

Только при оплаченном остатке (`paidUntil` в будущем) и только между стандартными публичными тарифами. Остаток пересчитывается в дни нового тарифа, доплат и возвратов нет.

1. `GET .../plan-change-quote?planCode=team`:

   ```ts
   { plan, billingPeriod, paidUntilBefore, paidUntilAfter, limits, usage, fits,
     renewal: { amount, nextChargeAt } | null } // не null: автопродление включено, списывать будем столько
   ```

   Показать «Оплачено до {paidUntilBefore} → станет до {paidUntilAfter}». При `fits: false` смену не предлагать.

2. `POST .../plan-change` `{ planCode, renewal? }` → новое полное состояние. В расчёте есть `renewal` - показать новую сумму и дату и прислать `renewal: { expectedAmount, consentVersion }`. Без него автопродление остановится с `TERMS_CHANGED`.

В триале или без оплаченного остатка тариф «меняется» выбором в форме оплаты (6.3), а не этой ручкой. Тариф `CUSTOM` («Сеть») меняет только поддержка: `SUBSCRIPTION_PLAN_MANAGED_BY_SUPPORT`.

### 6.6 Триал второго бренда

Триал один на пользователя. Перед созданием бренда (онбординг, «Добавить бренд») можно запросить `GET /users/me/trial-eligibility` → `{ eligible, usedInBrandName }`. При `eligible: false` предупредить: «Пробный период уже использован в бренде {usedInBrandName}. Новый бренд нужно будет оплатить» — такой бренд сразу появляется в `PAST_DUE` с льготными днями. Создание бренда это не блокирует.

### 6.7 Автопродление

`purpose`: `PLAN` или `AI_CLIENT_BOOKING`. У тарифа оно в полном состоянии, у ИИ - в `GET /brands/:brandId/client-bot/ai`, поля `autoRenewal` и `card` те же. Расчёт и оплата ИИ тоже принимают `renewal`.

```ts
type AutoRenewal = {
  purpose, enabled: boolean,   // false: карта есть, можно включить без новой оплаты
  nextChargeAt: string | null, // null с problem: не спишем; null без problem: списываем сейчас; в прошлом: ждём другую оплату или возврат
  amount: string, currency: string,
  billingPeriod: 'MONTH' | 'YEAR', // за какой срок сумма
  problem: 'CLOSED' | 'AI_OFF' | 'NOT_SOLD' | 'OVER_LIMIT' | 'TERMS_CHANGED' | 'PROVIDER' | 'CHARGE_FAILED' | 'CHARGE_UNKNOWN' | null,
};
```

- Включить: `PUT` с `expectedAmount: autoRenewal.amount`. Так же подтверждают новую сумму при `TERMS_CHANGED`. Нет карты - `RENEWAL_NO_CARD`: автопродление начинается с оплаты.
- `CHARGE_UNKNOWN` - банк сутки не говорит, чем кончилось списание. Это не отказ: пусть владелец проверит карту, прежде чем платить самому.
- Расчёт оплаты отдаёт `stopsRenewal`: если заплатить без автопродления, включённое отключится. `false` при включённом - останется.
- `consentVersion` - версия текста рядом с кнопкой, меняется вместе с текстом.
- Включает, выключает и удаляет карту только владелец. Администратор платформы выключает своей ручкой, с причиной.
- Списание само - платёж `source: 'ONLINE'`, `createdByRole: 'SYSTEM'`.
- Выключили последнее автопродление - карта удалена.

## 7. Лимиты и публичная запись

### 7.1 Лимиты при создании сотрудника и филиала

Создание сотрудника, смена его статуса на `ACTIVE` и создание филиала могут вернуть `409`:

```ts
// PLAN_STAFF_LIMIT_REACHED | PLAN_LOCATION_LIMIT_REACHED
responseValue: {
  resource: 'STAFF' | 'LOCATION',
  limit: number, used: number,
  planCode: string | null,
  suggestedPlanCode: string | null, // ближайший подходящий тариф; null → «Сеть», support@klendo.by
}
```

Показать «В тарифе {название} — {limit} мест, занято {used}» (название по `planCode` из публичного списка тарифов; `planCode: null` — тариф не выбран). Владельцу — кнопка «Сменить тариф» в раздел «Подписка» с предвыбранным `suggestedPlanCode`. Остальным — «Обратитесь к владельцу бренда». Можно заранее блокировать кнопки «Добавить» по `limits`/`usage`, но backend всё равно проверит.

В триале, в `FREE` и при выключенном `enforcementEnabled` лимитов нет. Превышение мягкое: всё уже созданное продолжает работать, нельзя только добавлять новое.

### 7.2 Онлайн-запись

- `GET` настройки публичной записи (booking setup) отдаёт новое поле `isOnlineBookingAvailable: boolean`.
- При `false` не показывать форму записи. Текст: «Онлайн-запись временно недоступна. Запишитесь по телефону» и контакты филиала. **Ни слова о неоплате** — это видят клиенты салона.
- Если бренд заблокировали, пока клиент заполнял форму, создание записи вернёт `403 ONLINE_BOOKING_UNAVAILABLE`: показать тот же текст.
- Отмена и перенос по ссылке из письма работают как раньше.

## 8. Обязательные тексты и контакты

- После создания заявки: «**Мы свяжемся с вами**». Реквизиты присылает менеджер.
- Вопросы по оплате и `SUSPENDED`: **support@klendo.by**.
- Тариф «Сеть», `needsCustomPlan`, `suggestedPlanCode: null`: **support@klendo.by**.
- Клиентам салона (публичная запись) — никаких упоминаний подписки.

Остальные тексты, тон, иконки и цвета — на усмотрение фронтенда.

## 9. Коды ошибок

| Код | HTTP | Когда показывается владельцу / админу | `responseValue` |
| --- | --- | --- | --- |
| `PLAN_STAFF_LIMIT_REACHED` | 409 | Нет свободного места сотрудника | `{ resource, limit, used, planCode, suggestedPlanCode }` |
| `PLAN_LOCATION_LIMIT_REACHED` | 409 | Нет свободного филиала | то же |
| `PLAN_USAGE_EXCEEDS_LIMITS` | 409 | Оплата или смена на тариф, который не вмещает использование | `{ staff: { limit, used }, locations: { limit, used } }` |
| `BILLING_PLAN_NOT_AVAILABLE` | 409 | Тариф архивный, непубличный или `CUSTOM` | — |
| `BILLING_PLAN_PRICE_MISSING` | 409 | У тарифа нет цены в стране бренда | — |
| `SUBSCRIPTION_NOT_STARTED` | 409 | Действие в `FREE` (у бренда нет подписки) | — |
| `SUBSCRIPTION_NO_PAID_PERIOD` | 409 | Смена тарифа без оплаченного остатка | — |
| `SUBSCRIPTION_PLAN_MANAGED_BY_SUPPORT` | 409 | Владелец меняет тариф `CUSTOM` | — |
| `SUBSCRIPTION_PAYMENT_NOT_CANCELABLE` | 409 | Заявка уже не `PENDING` (админ закрывает и `EXPIRED`) | `{ status }` |
| `SUBSCRIPTION_PAYMENT_PENDING` | 409 | Админ: «Записать оплату», а за то же есть открытая заявка. Предложить подтвердить её или повторить с `replacePending: true`. `status: PAID` - заявку только что оплатили | `{ paymentId, displayNumber, status, source, amount, currency, expiresAt }` |
| `SUBSCRIPTION_PAYMENT_NOT_OPEN` | 409 | Админ: «Реквизиты отправлены» у закрытой заявки | `{ status }` |
| `AI_PACK_IN_USE` | 409 | Админ: удаление пакета ИИ с оплаченным месяцем или заявкой | `{ dialogs: number[] }` |
| `ONLINE_BOOKING_UNAVAILABLE` | 403 | Публичная запись заблокированного бренда | — |
| `BILLING_PLAN_CODE_EXISTS` | 409 | Админ: дубликат `code` | — |
| `BILLING_PLAN_LAST_PUBLIC` | 409 | Админ: архивация последнего публичного стандартного тарифа | — |
| `BILLING_PRICE_EFFECTIVE_FROM_PAST` | 400 | Админ: `effectiveFrom` в прошлом | — |
| `BILLING_PRICE_ALREADY_EFFECTIVE` | 409 | Админ: удаление уже действующей версии цены | — |
| `BILLING_PRICE_CURRENCY_MISMATCH` | 400 | Админ: валюта не как у страны | `{ countryCode, currency }` |
| `PAYMENT_QUOTE_CHANGED` | 409 | Цена или следующее списание не те, что на экране | — |
| `ONLINE_PAYMENT_NOT_AVAILABLE` | 409 | В этой стране или валюте картой не оплатить | — |
| `RENEWAL_NOT_AVAILABLE` | 409 | Продлевать автоматически нельзя: заявка менеджеру, тариф не продаётся или не подходит | — |
| `RENEWAL_NO_CARD` | 409 | Карты нет, автопродление начинается с оплаты | — |
| `PAYMENT_PAGE_FAILED` | 502 | Страница оплаты не открылась, можно повторить | — |
| `PAYMENT_DOCUMENT_NOT_FOUND` | 404 | У платежа нет такого документа | — |
| `PAYMENT_DOCUMENT_UNAVAILABLE` | 502 | Документ сейчас не открыть, можно повторить | — |
| `PAYMENT_LINK_NOT_ACTIVE` | 409 | Ссылка на оплату не работает | — |
| `PAYMENT_LINK_NOT_FOUND` | 404 | Админ: такой ссылки нет | — |
| `PAYMENT_OPENING` | 409 | Страница оплаты открывается прямо сейчас | — |
| `PAYMENT_IN_PROGRESS` | 409 | Деньги по открытой оплате в пути | — |
| `PAYMENT_JUST_PAID` | 409 | Открытая оплата уже оплачена: перечитать подписку | — |
| `PAYMENT_STATUS_UNKNOWN` | 409 | Платёжный сервис не отвечает: попробовать позже | — |
| `SUBSCRIPTION_PAYMENT_NOT_CONFIRMABLE` | 409 | Админ: уже `PAID` или не `MANUAL` | `{ status, source }` |
| `SUBSCRIPTION_PAYMENT_DATE_INVALID` | 400 | Админ: `paidAt` в будущем или раньше заявки | — |
| `SUBSCRIPTION_PLAN_REQUIRED` | 409 | Админ: продление без тарифа у подписки | — |
| `BILLING_REFUND_NOT_POSSIBLE` | 409 | Админ: по этому платежу возвращать нечего | — |
| `BILLING_REFUND_PENDING` | 409 | Админ: предыдущий возврат ещё не закончен | — |
| `BILLING_REFUND_CHANGED` | 409 | Админ: расчёт изменился с момента показа, запросить заново | — |
| `BILLING_REFUND_TOO_BIG` | 409 | Админ: больше, чем осталось от платежа | — |
| `BILLING_REFUND_COMMENT_REQUIRED` | 409 | Админ: сумма не по расчёту, нужен комментарий | — |
| `BILLING_REFUND_REFERENCE_REQUIRED` | 409 | Админ: возврат вручную, нужен номер документа | — |
| `BILLING_REFUND_ACCESS_INVALID` | 409 | Админ: такого изменения доступа нет в расчёте | — |
| `BILLING_REFUND_LATER_UPGRADE` | 409 | Админ: сначала вернуть более позднюю доплату за пакет ИИ | — |
| `BILLING_REFUND_NOT_SUPPORTED` | 409 | Админ: платёжный сервис не принимает возвраты от нас | — |
| `BILLING_MONEY_NOT_APPLICABLE` | 409 | Админ: эти деньги можно только вернуть или закрыть | — |
| `BILLING_MONEY_RESOLVED` | 409 | Админ: деньги уже разобраны, перечитать платёж | — |
| `SUBSCRIPTION_ALREADY_EXISTS` | 409 | Админ: старт подписки для бренда, у которого она уже есть | — |

Не найдено — обычный `404`. Ошибки валидации — стандартный `400`; так же, без отдельного кода, отвечают «сумма должна быть больше 0» (`…/payments` админа), «ровно одно из `days` и `until`» (`…/prolong`) и «`trialEndsOn` в прошлом» (`…/start`).

## 10. Админка платформы

Все ручки `admin/billing/*`: только `UserRole.ADMIN`, `Cache-Control: no-store`. Не кэшировать в TanStack Query дольше открытого экрана. Предлагаемые экраны:

### 10.1 «Тарифы»

| Метод | Путь | Тело / query | Ответ |
| --- | --- | --- | --- |
| GET | `/admin/billing/plans` | — | `[{ id, code, name, position, status, isPublic, pricingMode, staffLimit, locationLimit, subscriptions, payingCount, currentPrices[], upcomingPrices[], createdAt, updatedAt }]` |
| POST | `/admin/billing/plans` | `{ code, name, position, isPublic, pricingMode, staffLimit, locationLimit }` | тариф |
| PATCH | `/admin/billing/plans/:id` | `{ name?, position?, isPublic?, staffLimit?, locationLimit? }` | тариф + `overLimitSubscriptions` — сколько подписок окажутся в превышении |
| POST | `/admin/billing/plans/:id/archive` | — | тариф |
| POST | `/admin/billing/plans/:id/restore` | — | тариф |
| GET | `/admin/billing/plans/:id/prices?countryCode=` | — | все версии цен `[{ id, countryCode, currency, billingPeriod, amount, effectiveFrom, createdById, createdAt }]` |
| POST | `/admin/billing/plans/:id/prices` | `{ countryCode, billingPeriod, amount, currency?, effectiveFrom? }` | цена |
| DELETE | `/admin/billing/plans/:id/prices/:priceId` | — | `204`, только будущая версия |
| GET | `/admin/billing/countries` | — | `[{ countryCode, currency, plansWithPrices, subscriptions }]` |

Тарифы не удаляются, только архивируются. Изменение цены — новая версия с датой начала; без `effectiveFrom` действует сразу. Уже созданные заявки и оплаченные периоды не меняются. При `overLimitSubscriptions > 0` стоит показать предупреждение после сохранения.

### 10.2 «Настройки»

`GET` / `PUT /admin/billing/settings` → один плоский объект: поля настроек.

Поля: `defaultCountryCode`, `trialDays`, `graceDays`, `reminderDaysBefore` (например `[7, 3, 1]`), `paymentRequestTtlDays`, `pendingRequestGraceDays`, `enforcementEnabled`, а также только для чтения `updatedAt`.

`PUT` принимает все поля настроек целиком (не частично), кроме `updatedAt`. По умолчанию: `trialDays` 30, `graceDays` 3, `reminderDaysBefore` `[7, 3, 1]`, `paymentRequestTtlDays` 14, `pendingRequestGraceDays` 3, `enforcementEnabled` `false`.

`GET /admin/billing/settings/enforcement-preview` → `{ accessClosed, overLimit }`: числа для окна «Включить блокировку».

### 10.3 «Подписки»

| Метод | Путь | Тело | Ответ |
| --- | --- | --- | --- |
| GET | `/admin/billing/subscriptions` | query: `state[]`, `planCode[]`, `countryCode[]`, `accessEndsBefore`, `accessEndsAfter`, `awaitsManager`, `overLimit`, `needsCustomPlan`, `search` (до 100 символов: название, юрлицо, УНП, имя, почта, телефон владельца), `orderBy`: `accessEndsAt` / `createdAt`; без него - сначала ближайший конец доступа, затем закончившиеся | страница `AdminSubscriptionItem` |
| GET | `/admin/billing/subscriptions/without` | query: `search`, `page`, `pageSize` | страница `{ brandId, brandName, createdAt, owners[] }`: бизнесы без подписки |
| POST | `/admin/billing/subscriptions/extend-trials` | `{ until, reason, dryRun? }` | `{ count, dryRun }` — сначала вызвать с `dryRun: true` и показать подтверждение «Будет продлено N брендов» |
| GET | `/admin/billing/subscriptions/:brandId` | — | карточка (ниже) |
| POST | `…/:brandId/start` | `{ trialEndsOn: 'YYYY-MM-DD' }` | карточка; старт подписки бренду без неё (`FREE`) |
| POST | `…/:brandId/prolong` | `{ days \| until, reason, dryRun? }` | `{ dryRun, isTrial, accessEndsAt, lastAccessDate }`; `isTrial: false` - подаренные дни (`GIFT`) |
| POST | `…/:brandId/payments` | `{ planCode, billingPeriod, amount, currency, paidAt, method, reference?, adminNote?, replacePending? }` | карточка; зачесть оплату без заявки |
| POST | `…/:brandId/payments/preview` | `{ purpose, planCode? (тариф), kind?, dialogs? (ИИ), billingPeriod, paidAt }` | `{ accessUntil, lastAccessDate, periodStart, periodEnd }`, ничего не пишет |
| POST | `…/:brandId/custom-plan/close` | `{ reason }` | карточка; закрыть заявку на «Сеть» |
| PUT | `…/:brandId/plan` | `{ planCode, billingPeriod?, customStaffLimit?, customLocationLimit?, customCurrency?, customMonthlyPrice?, customYearlyPrice?, convertRemaining, reason }` | карточка |
| PUT | `…/:brandId/country` | `{ countryCode, reason }` | карточка. Открытые оплаты по старым ценам закрываются. 409 `PAYMENT_OPENING`, `PAYMENT_IN_PROGRESS`, `PAYMENT_JUST_PAID` |
| POST | `…/:brandId/suspend` | `{ reason }` | карточка |
| POST | `…/:brandId/resume` | — | карточка |
| POST | `…/:brandId/auto-renewal/:purpose/disable` | `{ reason }` | карточка |

**Даты в формах админа.** `until` (`extend-trials`, `…/prolong`) и `trialEndsOn` (`…/start`) — календарные даты `YYYY-MM-DD` в часовом поясе бренда, и это **первый день без доступа** (исключающая граница, как `accessEndsAt`). Если в форме админ выбирает «доступ по 31 декабря включительно», отправлять `2027-01-01`. Подписать поле так, чтобы это было понятно, или прибавлять день на фронтенде. `paidAt` — ISO-дата-время, не в будущем и не раньше дня создания заявки.

`prolong`: ровно одно из `days` (целое) и `until`, иначе `400`. С `dryRun: true` ничего не пишет: показать дату до нажатия.

`AdminSubscriptionItem`: `id, brandId, brandName, brandDeleted, owners[] (`{ id, name, email, phone }`), state, isBlocked, plan, billingPeriod, countryCode, timezone, trialEndsAt, paidUntil, accessEndsAt, lastAccessDate, graceEndsAt, daysLeft, suspendedAt, suspendReason, customStaffLimit, customLocationLimit, customCurrency, customMonthlyPrice, customYearlyPrice, limits, usage, overLimit, needsCustomPlan, awaitsManager, createdAt`.

Карточка — то же плюс `pricingCountry, currency, trialUserId, graceExtendedUntil, renewals[] (`AutoRenewal`, только включённые), card, payments[]` (с `adminNote`) и `events[]` (с `actorId`). У `PERIOD_EXTENDED` (подарок дней через `…/prolong`) причина лежит в `payload.adminNote`: её видит только админ, владельцу она не отдаётся.

Полезные пресеты фильтров: «Заканчиваются в ближайшие 7 дней» (`state=ACTIVE&state=TRIAL&accessEndsBefore=…`), «Просрочены» (`state=PAST_DUE&state=EXPIRED`), «Нужен тариф Сеть» (`needsCustomPlan=true`), «Превышение» (`overLimit=true`).

`PUT …/plan` с тарифом `CUSTOM` («Сеть»): лимиты и цены задаются полями `custom*`. `convertRemaining: true` пересчитывает оплаченный остаток в дни нового тарифа (как у владельца), `false` оставляет даты как есть.

### 10.4 «Платежи»

| Метод | Путь | Тело / query | Ответ |
| --- | --- | --- | --- |
| GET | `/admin/billing/payments` | `status[]`, `source[]`, `purpose[]`, `unresolvedMoney` (`true` - с неразобранными деньгами), `brandId`, `from`, `to` (ISO, `to` не входит; оплаченные - по `paidAt`, остальные - по `createdAt`), `search` (`KL-000123`, `KL123`, `123`, название, юрлицо, УНП), `orderBy`: `createdAt` / `number` / `paidAt` | страница платежей админа (ниже) |
| GET | `/admin/billing/payments/summary` | `from`, `to` | `{ previousFrom, previousTo, currencies: [{ currency, received: { total, plans, ai, other, count }, previous: { … }, openAmount, openCount }] }` |
| GET | `/admin/billing/payments/export` | фильтры списка | файл xlsx |
| GET | `/admin/billing/payments/:id` | — | платёж |
| POST | `/admin/billing/payments/:id/details-sent` | — | платёж с `detailsSentAt` |
| POST | `/admin/billing/payments/:id/preview` | `{ paidAt }` | `{ accessUntil, lastAccessDate, periodStart, periodEnd }` |
| POST | `/admin/billing/payments/:id/confirm` | `{ paidAt, method, reference?, adminNote? }` | платёж; кнопка «Оплачено». 409 `PAYMENT_OPENING`, `PAYMENT_IN_PROGRESS`, `PAYMENT_JUST_PAID`, если за то же открыта онлайн-оплата |
| POST | `/admin/billing/payments/:id/cancel` | `{ adminNote? }` | платёж; `PENDING` и `EXPIRED` |
| POST | `/admin/billing/payments/:id/refunds/preview` | `{ reason, requestedOn }` | расчёт возврата (ниже), ничего не пишет |
| POST | `/admin/billing/payments/:id/refunds` | `{ idempotencyKey, reason, requestedOn, access, amount, shownAmount, shownEndsAfter?, comment?, reference? }` | платёж; вернуть деньги |
| POST | `/admin/billing/payments/:id/refunds/outside` | `{ idempotencyKey, access, amount, refundedOn, comment?, reference? }` | платёж; записать возврат, сделанный мимо нас |
| POST | `/admin/billing/money/:id/refund` | `{ idempotencyKey, comment? }` | платёж; вернуть деньги, которые ничего не купили |
| POST | `/admin/billing/money/:id/apply` | — | платёж; засчитать их |
| POST | `/admin/billing/money/:id/record` | `{ idempotencyKey, access, comment?, reference? }` | платёж; учесть возврат или спор, о котором сообщил платёжный сервис |
| POST | `/admin/billing/money/:id/close` | `{ comment }` | платёж; закрыть без действий |

Платёж админа — платёж владельца (6.3) плюс `brandId, brandName, planId, adminNote, detailsSentAt, confirmedAt, createdById, confirmedById`, `card` (`{ brand, last4 }`), `refundedAmount`, `refunds[]`, `unresolvedMoney[]`, `actions[]`. Документы открываются через `GET /admin/billing/payments/:id/documents/:kind/:subjectId`.

**Возврат.** `actions` платежа: `REFUND` - «Вернуть деньги», `RECORD_REFUND` - «Записать возврат». У каждой строки `unresolvedMoney` свои `actions`: `REFUND`, `APPLY`, `RECORD`, `CLOSE`. Показывать только пришедшие.

- `reason`: `REMAINDER` (по заявлению клиента), `MISTAKE` (двойная или ошибочная оплата), `NO_ACCESS` (доступ не открылся), `OTHER`. `OUTSIDE` - только в расчёте для «Записать возврат».
- Расчёт: `{ paid, lines: [{ startsAt, endsAt, months, price }], refunded, amount, rest, currency, isByHand, outcomes: [{ access, endsBefore, endsAfter, dialogs }] }`. `lines` - начатые месяцы, они остаются оплаченными. `amount` - сумма по правилу, `rest` - больше не вернуть. `isByHand`: деньги возвращает админ, нужен `reference`.
- `access`: `KEEP` (не меняется), `MONTH_END` (до конца начатого месяца), `REMOVE` (убрать весь срок платежа). Несколько `outcomes` - админ выбирает.
- В запрос отправить то, что было на экране: `shownAmount` и `shownEndsAfter` выбранного `outcome`. `amount` отличается от `shownAmount` - нужен `comment`.
- `idempotencyKey`: новый на каждое действие, при повторе тот же.
- Онлайн-возврат может закончиться не сразу: `refunds[].state` `PENDING`, затем `SUCCEEDED` или `DECLINED`. Доступ меняется только после `SUCCEEDED`.

`search` ищет и по номеру платежа, и по бизнесу.

Экран по умолчанию — очередь «Ожидают оплаты» (`status=PENDING`). Сумма в заявке зафиксирована: подтверждение не меняет её. В письме админу о новой заявке ссылка ведёт на `/admin/payments?search=KL-000123`.

### 10.5 «Ссылка на оплату»

| Метод | Путь | Тело | Ответ |
|---|---|---|---|
| POST | `/admin/billing/payment-links/preview` | `{ brandId, purpose, planCode?, billingPeriod?, dialogs?, title?, amount? }` | `purpose, planName, billingPeriod, addonKind, addonDialogs, title, amount, currency, expiresAt, canPayOnline, active` |
| POST | `/admin/billing/payment-links` | то же и `expectedAmount` - сумма из предпросмотра | ссылка: поля выше, `id, brandId, brandName, state, url, createdAt` |
| GET | `/admin/billing/payment-links` | `brandId?, page, pageSize` | список, новые сверху |
| POST | `/admin/billing/payment-links/:id/revoke` | - | ссылка |

- Тарифу нужны `planCode` и `billingPeriod`, ИИ - `dialogs` и `billingPeriod`, своей услуге (`OTHER`) - `title` и `amount`.
- `active` в предпросмотре: ссылка того же назначения, которая работает сейчас. Новая её отключит, об этом спрашиваем.
- `state`: `ACTIVE`, `PAID`, `HELD` (деньги пришли, решает админ в «Оплатах»), `EXPIRED`, `REVOKED`. `url` есть только у `ACTIVE`.
- `canPayOnline: false` - ссылку создать нельзя.
- Новая ссылка на тариф или ИИ закрывает оплату, открытую по прежней. Заявка владельца остаётся, пока не придут деньги.
- Ошибки создания: `PAYMENT_QUOTE_CHANGED` - сумма уже другая, запросить предпросмотр; `ONLINE_PAYMENT_NOT_AVAILABLE`; `PAYMENT_JUST_PAID`, `PAYMENT_IN_PROGRESS`, `PAYMENT_OPENING` - по прежней ссылке или в кабинете платят сейчас; отказы продажи (`PLAN_USAGE_EXCEEDS_LIMITS`, `AI_OFF`, `AI_PACK_NOT_AVAILABLE`, `SUBSCRIPTION_SUSPENDED` и другие) - как в кабинете.
- Ошибки отключения: `PAYMENT_LINK_NOT_FOUND`, `PAYMENT_LINK_NOT_ACTIVE` (уже оплачена или деньги ждут решения), `PAYMENT_JUST_PAID`, `PAYMENT_IN_PROGRESS`, `PAYMENT_OPENING`.

### 10.6 Страница оплаты `/pay`

Адрес `/pay#<token>`. Страница убирает токен из адреса, хранит его в `sessionStorage` и шлёт в теле запроса. После оплаты платёжка возвращает на `/pay?returned=1`.

| Метод | Путь | Тело | Ответ |
|---|---|---|---|
| POST | `/public/payment-links/view` | `{ token }` | `{ state, businessName, terms, startsAt, endsAt, timezone, expiresAt, paymentNumber, seller, isChecking, failureReason }` |
| POST | `/public/payment-links/pay` | `{ token, email? }` | `{ nextAction }`: `REDIRECT`, `FORM_POST` или `NONE` |
| POST | `/public/payment-links/check` | `{ token }` | как `view`; для вернувшегося плательщика |
| POST | `/public/payment-links/document` | `{ token }` | `{ url, expiresAt }`, только после оплаты |

- `state`: `READY` - можно платить; `PAID` - оплачено, есть «Скачать подтверждение»; `HELD` - деньги получили, проверяем; `UNAVAILABLE` - ссылка не работает, причину не говорим.
- `startsAt`, `endsAt` (не включая) - срок, который даст оплата, а после оплаты - который она дала; `null` у своей услуги и пока банк проводит платёж. `expiresAt` - до какого момента работает ссылка. `paymentNumber` - только после оплаты.
- `isChecking: true` - банк проводит платёж: кнопки нет, спрашиваем `check` раз в несколько секунд.
- `failureReason` - почему не прошла прошлая попытка.
- `pay` может ответить `409`: `PAYMENT_LINK_NOT_ACTIVE` - запросить `view` ещё раз; `PAYMENT_JUST_PAID` - показать оплаченной; `PAYMENT_STATUS_UNKNOWN`, `PAYMENT_OPENING`, `PAYMENT_IN_PROGRESS` - «Попробуйте позже»; `ONLINE_PAYMENT_NOT_AVAILABLE` - онлайн-оплата выключена. `502 PAYMENT_PAGE_FAILED` - платёжка не открыла страницу, можно нажать ещё раз.
- `document` доступен 30 дней после оплаты, потом `404 PAYMENT_DOCUMENT_NOT_FOUND`.

## 11. Чеклист интеграции

1. `/pricing`: перейти на `GET /public/billing/plans?country=BY` с ISR, `TARIFFS` оставить запасным вариантом.
2. CRM: загрузка `GET /users/me/subscription-states`, баннер в `DashboardShell`, страница блокировки в layout бренда по `isBlocked`.
3. Раздел «Подписка» по claim `billing`: состояние, выбор тарифа, `payment-quote`, заявка, обработка `nextAction`, история.
4. Смена тарифа через `plan-change-quote` → `plan-change`.
5. Обработка `PLAN_STAFF_LIMIT_REACHED` / `PLAN_LOCATION_LIMIT_REACHED` в формах сотрудника и филиала.
6. Публичная запись: `isOnlineBookingAvailable` и `ONLINE_BOOKING_UNAVAILABLE`.
7. Онбординг второго бренда: предупреждение по `trial-eligibility`.
8. Админка: тарифы, цены, настройки, подписки, платежи.
9. Проверить бренд в `FREE` (без подписки, например из сида) — интерфейс выглядит как раньше.
