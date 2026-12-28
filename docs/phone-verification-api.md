# Подтверждение телефона: контракт

Статус: согласован и реализован 2026-12-01. Решения: [план](./phone-verification-plan.md). Ответы - в
`BaseResponseDto`, даты - UTC.

## Данные

```prisma
model VerifiedPhone {
  phone      String   @id @db.VarChar(30) // canonicalPhone, E.164
  verifiedAt DateTime
  lastUsedAt DateTime // подтверждение или последняя онлайн-запись
}

enum PhoneVerificationStatus { ACTIVE VERIFIED UNAVAILABLE }
enum PhoneCodeSmsStatus { RESERVED SENT UNKNOWN FAILED }
enum PhoneCodePurpose { BOOKING GUEST_PAGE }

model PhoneVerification {
  id         String   @id @default(uuid())
  phone      String   @db.VarChar(30)
  locationId String
  status     PhoneVerificationStatus
  codeHash   String?  @db.Char(64)
  expiresAt  DateTime?
  attempts   Int      @default(0)
  requestAllowedAt DateTime? // с этого момента можно отправить заявку без кода
  createdAt  DateTime @default(now())
  updatedAt  DateTime @updatedAt
}

model PhoneCodeSms {
  id             String   @id @default(uuid())
  verificationId String
  phone          String   @db.VarChar(30)
  locationId     String
  ip             String   @db.VarChar(64)
  status         PhoneCodeSmsStatus
  purpose        PhoneCodePurpose @default(BOOKING)
  providerId     String?  @db.VarChar(64)
  createdAt      DateTime @default(now())
}

// Booking
phoneUnverified Boolean @default(false)  // заявка без кода
requestIp       String? @db.VarChar(64)  // только у заявки без кода, очищается через 30 дней
```

- `Client` не меняется, внешнего ключа на него нет.
- Индексы: `PhoneCodeSms` по `(phone, createdAt)`, `(ip, createdAt)`, `(locationId, createdAt)`, `(createdAt)`;
  `Booking` по `(clientPhone)` и по `(requestIp, createdAt)`, частичные `WHERE phoneUnverified`.
- Номер действителен, если `lastUsedAt` не старше 12 месяцев.
- Код не хранится: `codeHash` = HMAC-SHA256 от `verificationId:code`. Ключ - HMAC от `jwt.emailTokenSecret` с
  меткой `phone-verification:v1`, как в `AccessInvitationTokenService`.
- Cron раз в сутки удаляет попытки и SMS старше 30 дней и номера с истёкшим сроком.
- По запросу на удаление данных удаляются строки номера из трёх таблиц.

## Лимиты

Считаются по таблицам под advisory lock, а не в `SlidingWindowStore`: он при сбое хранилища пропускает запросы, а SMS
платная. `RESERVED`, `SENT` и `UNKNOWN` занимают лимит, `FAILED` - нет.

| Лимит | Значение |
|---|---|
| Повтор на номер | 60 секунд |
| SMS на номер | 3 в час, 5 в сутки |
| SMS с IP | 30 в час |
| SMS на филиал | 100 в сутки на запись и отдельно 100 на «Мои записи» |
| SMS на платформу | 500 в сутки, письмо нам на 80% и 100%. Коды для «Моих записей» останавливаются на 400: остальные - записи |
| Заявки без кода на номер | 2 открытые на платформе: `PENDING`, `phoneUnverified`, визит не прошёл |
| Заявки без кода с IP | 20 в сутки |
| Попытки ввода | 5 на код |
| Срок кода | 10 минут |

Сутки и час - скользящие.

## Эндпоинты

Публичные, под `PublicRateLimit`. Филиал должен принимать онлайн-записи, для `GUEST_PAGE` - иметь опубликованную страницу
записи, даже если запись закрыта. Бизнес, который не оплатил Klendo, кодов не отправляет.

### `POST /public/locations/:locationId/phone-verifications`

Тело: `{ phone, verificationId?, purpose? }`. `purpose`: `BOOKING` (по умолчанию) или `GUEST_PAGE` - вход в «Мои записи»
([guest-page-api](./guest-page-api.md)). Сам код одинаковый. `verificationId` - повторная отправка. Без него создаётся новая попытка: id другого
посетителя не выдаётся, пауза 60 секунд и лимиты общие на номер.

```ts
{
  state: 'CODE_SENT' | 'UNAVAILABLE';
  verificationId: string | null;
  expiresAt: string | null;
  resendAt: string | null;                // раньше - PHONE_CODE_TOO_EARLY
  canRequestWithoutCodeAt: string | null; // когда можно отправить заявку
  reason: 'FOREIGN_PHONE' | 'LIMIT' | 'PROVIDER' | null; // при UNAVAILABLE
  serverTime: string; // часы сервера: таймеры формы не зависят от часов устройства
}
```

- Подтверждённый номер запускает подтверждение как любой другой: тот же поток и лимиты.
- Код отправляется только на `+375` 25, 29, 33, 44. Остальные номера, включая городские, - `FOREIGN_PHONE`.
- Ответ провайдера ждём 8 секунд вне транзакции. Таймаут - `UNKNOWN`: SMS могла уйти, показываем ввод кода.
- Новый код той же попытки отменяет прежний. Коды разных попыток независимы: посторонний не сбросит чужой код.
- `canRequestWithoutCodeAt` - через 60 секунд после второй SMS или сразу при `UNAVAILABLE`. У `GUEST_PAGE` всегда `null`:
  вход не открывает запись без кода.
- Лимит при повторе, когда первая SMS ушла: `CODE_SENT` прежнего кода с `resendAt: null`, заявка доступна сразу.

### `POST /public/locations/:locationId/phone-verifications/:verificationId/confirm`

Тело: `{ phone, code }`, `code` - 4 цифры. Ответ `{ verified: true, phoneToken: string }`: `phoneToken` - подписанный HMAC токен номера `{ phone, brandId, exp }` на 90 дней
(ключ - HMAC от `jwt.emailTokenSecret` с меткой `phone-token:v1`), им форма читает личные данные номера
(`X-Phone-Token`, см. `loyalty-stage1-api.md`, раздел 7). Номер, подтверждённый раньше, тоже получает код и токен. Попытка увеличивается атомарно до сравнения,
сравнение - `timingSafeEqual`. Верный код одной транзакцией создаёт или обновляет `VerifiedPhone` и закрывает попытку.
Повтор того же запроса после успеха в пределах 10 минут - снова `{ verified: true, phoneToken }`.

**Что открывает токен.** Виджет хранит токен на сайте салона, где его прочитает любой скрипт этого сайта. Поэтому область зависит
от того, где введён код (заголовок `Origin`):

- сайт Klendo (`DOMAIN`) - `brandId: null`, данные номера во всех брендах;
- любой другой сайт или запрос без `Origin` - бренд филиала, где введён код.

Токен чужого бренда - неверный: `loyalty/me` отвечает 401 `PHONE_TOKEN_INVALID`, цена и запись считаются без абонементов и
бонусов. Токен без `brandId`, выданный раньше, тоже неверный. На саму запись это не влияет: подтверждённый номер действует во всех брендах.

Страница «Мои записи и бонусы» (`GET /public/booking-pages/:slug/my`) строже: принимает только токен сайта Klendo с `brandId: null`,
любой другой - 401. Там видны все визиты клиента, см. `guest-page-api.md`.

### `POST /public/locations/:locationId/bookings`

Новое поле: `phoneVerificationId?: string (uuid)` - отправить заявкой без кода. Порядок внутри транзакции создания:

1. Повтор по `idempotencyKey` возвращает готовую запись, телефон не проверяется.
2. Номер подтверждён - запись как сейчас, `lastUsedAt` обновляется. `phoneVerificationId` игнорируется.
3. Не подтверждён, поля нет - `PHONE_VERIFICATION_REQUIRED`.
4. Поле есть - попытка этого номера и филиала, не старше часа, `canRequestWithoutCodeAt` наступил, лимиты заявок не
   исчерпаны (блокировка номера). Запись `PENDING`, `phoneUnverified: true`.

Бан клиента, закрытая запись, занятое время и изменившаяся цена проверяются до пункта 3: SMS за невозможную запись не
тратится. Карточка клиента создаётся в этой же транзакции, поэтому при отказе не остаётся.
`phoneVerificationId` не входит в хеш идемпотентности. Форма повторяет запрос с тем же ключом.

### Кабинет

В ответах записи (карточка, списки, календарь) - `phoneUnverified: boolean`. Пометка показывается при `PENDING`.
Записи кабинета всегда `false`. Прав и настроек нет.

## Ошибки

| Код | HTTP | Что делает форма |
|---|---|---|
| `PHONE_VERIFICATION_REQUIRED` | 409 | Запрашивает код, открывает поповер |
| `PHONE_CODE_INVALID` | 400 | «Неверный код», в ответе `attemptsLeft` |
| `PHONE_CODE_EXPIRED` | 410 | «Нужен новый код»: срок, 5 попыток, новый код, чужой или неизвестный id |
| `PHONE_CODE_TOO_EARLY` | 429 | Ждёт `resendAt` из ответа |
| `PHONE_REQUEST_NOT_ALLOWED` | 409 | Возвращает к вводу кода |
| `PHONE_REQUEST_LIMIT` | 409 | «Заявок уже две» или лимит IP, в ответе `reason: PHONE / IP`: позвонить в филиал |

## Клиенты API

Форма страницы записи (`crm-frontend`) и виджет (`klendo-widget`) - разные проекты с разным кодом и одинаковым флоу.
Виджет встроен в страницу сайта салона (Shadow DOM), это не iframe. Выкладка: сначала форма и виджет, бэкенд последним -
старая форма не умеет ответ «нужен код».

## SMS

Интерфейс `SmsProvider` (`shared/sms`): `send` и остаток `credits`. Исход отправки: `SENT`, `REJECTED` (SMS не ушла),
`UNKNOWN` (таймаут, могла уйти). Куда уходит код, решает `CLIENT_NOTIFICATIONS_ENABLED`:

| Значение | Код |
|---|---|
| `false` (dev, stage) | в лог бэкенда, SMS нет |
| включено, есть логин и пароль | RocketSMS |
| включено, логина или пароля нет | SMS нет, неподтверждённые номера записываются заявкой |

Текст, 47 знаков, одна SMS. Строки с доменом нет: она привязала бы автоподстановку iPhone к `klendo.by`, и в виджете на
сайте салона код бы не подставлялся.

```text
4829 - код для Klendo. Никому его не сообщайте.
```

RocketSMS, JSON API 1.5.0 ([документация](https://rocketsms.by/storage/rocketsms_api.pdf)): `POST /simple/send`, параметры
формы, вход - логин и md5 пароля, `priority=true` для кодов, `GET /simple/balance`. Незарегистрированное имя отправителя
ошибки не даёт: SMS уходит от основного имени аккаунта. Вебхука доставки нет, статус - запросом (не используется).

Переменные: `ROCKET_SMS_LOGIN`, `ROCKET_SMS_PASSWORD_MD5` (хранить как пароль), `ROCKET_SMS_SENDER`, `ROCKET_SMS_API_URL`
(если основной адрес недоступен - `https://api-by.rocketsms.by/simple`). Пароль, код и номер в лог не пишутся, кроме
режима с выключенными уведомлениями.

Письма нам: отказ провайдера (не чаще раза в час), 400 и 500 SMS за сутки, меньше 200 SMS на счёте (раз в сутки).
