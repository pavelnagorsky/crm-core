# ИИ-агенты: OAuth и MCP (API)

Контракт между crm-core, crm-frontend и программами ИИ-агентов (ChatGPT, Claude, Gemini, Cursor и любые клиенты
MCP). Планы: crm-frontend `docs/mcp-plan.md` (продукт) и `docs/mcp-tech-plan.md` (техника). Макеты: Figma
`MkKdfodEyjoE1UryUQ6PbC`, страница CRM, раздел `1952:9014`; страница «Админка», раздел `1960:10070`.

Модули: `oauth-server` (Klendo как сервер авторизации) и `mcp` (протокол). Инструменты - `assistant-tools`,
см. [assistant-tools.md](./assistant-tools.md).

## Адреса

| Окружение | `MCP_PUBLIC_URL`              | Экран согласия                          |
| --------- | ----------------------------- | --------------------------------------- |
| Продакшен | `https://mcp.klendo.by`       | `https://klendo.by/oauth/consent`       |
| Стейдж    | `https://stage-mcp.klendo.by` | `https://stage.klendo.by/oauth/consent` |
| Локально  | `http://localhost:3000/mcp`   | `http://localhost:8083/oauth/consent`   |

`MCP_PUBLIC_URL` - это `issuer`, `resource` и `aud` токенов. На поддомене nginx переписывает путь в `/mcp$uri`, у
приложения нет глобального префикса.

| Публичный адрес                               | Маршрут Nest                                      | Что                                  |
| --------------------------------------------- | ------------------------------------------------- | ------------------------------------ |
| `POST /`                                      | `POST /mcp`                                       | Протокол MCP. `GET` и `DELETE` - 405 |
| `GET /.well-known/oauth-protected-resource`   | `GET /mcp/.well-known/oauth-protected-resource`   | Описание ресурса (RFC 9728)          |
| `GET /.well-known/oauth-authorization-server` | `GET /mcp/.well-known/oauth-authorization-server` | Описание сервера (RFC 8414)          |
| `GET /oauth/authorize`                        | `GET /mcp/oauth/authorize`                        | Начало подключения                   |
| `POST /oauth/token`                           | `POST /mcp/oauth/token`                           | Обмен кода и refresh-токена          |
| `POST /oauth/register`                        | `POST /mcp/oauth/register`                        | Регистрация программы (DCR)          |

Локально адрес с путём: клиенты ищут описания по `/.well-known/oauth-protected-resource/mcp` и
`/.well-known/oauth-authorization-server/mcp`, это два маршрута-псевдонима.

Все маршруты хоста MCP:

- сверяют заголовок `Host` с хостом `MCP_PUBLIC_URL`, иначе 404 (`McpHostGuard`). Express не различает регистр и
  двойной слеш, поэтому `/MCP` на хосте `api` тоже получает 404;
- идут без лимита Nest по IP (`@SkipRateLimit()`), кроме `register` и `authorize` (`@StrictRateLimit()`): оба без
  входа, `authorize` скачивает документ программы по новому `client_id`. См. [rate-limiting.md](./rate-limiting.md);
- отвечают CORS `origin: true`, `credentials: false`, заголовки `Authorization`, `Content-Type`,
  `MCP-Protocol-Version`, `Mcp-Method`, `Mcp-Name`. `POST /mcp` с любым заголовком `Origin` - 403.

Ответы OAuth и описаний - JSON по RFC без `BaseResponseDto`, `Cache-Control: no-store`. Ошибка -
`{ "error": "invalid_grant", "error_description"?: "..." }`, 400 (`invalid_client` - 401).

## Описания

`GET /.well-known/oauth-protected-resource`:

```json
{
  "resource": "https://mcp.klendo.by",
  "authorization_servers": ["https://mcp.klendo.by"],
  "bearer_methods_supported": ["header"],
  "resource_name": "Klendo"
}
```

`GET /.well-known/oauth-authorization-server`:

```json
{
  "issuer": "https://mcp.klendo.by",
  "authorization_endpoint": "https://mcp.klendo.by/oauth/authorize",
  "token_endpoint": "https://mcp.klendo.by/oauth/token",
  "registration_endpoint": "https://mcp.klendo.by/oauth/register",
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code", "refresh_token"],
  "code_challenge_methods_supported": ["S256"],
  "token_endpoint_auth_methods_supported": ["none"],
  "client_id_metadata_document_supported": true,
  "authorization_response_iss_parameter_supported": true
}
```

Областей (scopes) нет: уровень доступа выбирают на экране согласия.

## Программы

- **CIMD** (основной путь): `client_id` - https-адрес JSON-документа программы о себе. Сервер скачивает его и
  проверяет: `client_id` в документе равен адресу, есть `client_name` и `redirect_uris`, `redirect_uri` запроса
  совпадает с одним из них посимвольно. В базе такие программы не хранятся.
  - Скачивание: только `https`, порт 443, имя хоста (не IP), путь не пустой. DNS-ответ проверяется и закрепляется в
    одном шаге (`safeLookup`): сокет подключается ровно к проверенному адресу. Запрещены 0.0.0.0/8, 10/8,
    100.64/10, 127/8, 169.254/16, 172.16/12, 192.0.0/24, 192.0.2/24, 192.168/16, 198.18/15, 198.51.100/24,
    203.0.113/24, 224/4, 240/4, ::, ::1, fc00::/7, fe80::/10, ff00::/8, 100::/64, 2001:db8::/32, а также IPv6 с IPv4
    внутри (`::ffff:0:0/96`, `::/96`, `64:ff9b::/96`, `64:ff9b:1::/48`, `2002::/16`). Хватает одного запрещённого
    адреса у хоста, чтобы отказать.
  - Без редиректов, 5 секунд, до 64 КБ, только `application/json`.
  - Кеш по `Cache-Control: max-age`, не дольше суток; `no-store`, `no-cache`, `private` или без заголовка - не
    кешируется.
- **DCR** (запасной путь для Cursor, VS Code и старых клиентов): `POST /oauth/register`.

```http
POST /oauth/register
Content-Type: application/json

{ "client_name": "Cursor", "redirect_uris": ["http://127.0.0.1:33418/callback"] }
```

```json
201
{
  "client_id": "0b6f1d1a-3a4e-4a49-9a51-7d1f0d6b8c11",
  "client_id_issued_at": 1766397600,
  "client_name": "Cursor",
  "redirect_uris": ["http://127.0.0.1:33418/callback"],
  "grant_types": ["authorization_code", "refresh_token"],
  "response_types": ["code"],
  "token_endpoint_auth_method": "none"
}
```

Адреса возврата - `https` или `http://localhost` / `127.0.0.1` / `[::1]` с любым портом, без фрагмента, до 10
штук. Без `client_name` имя - хост первого адреса. Ошибки: `invalid_redirect_uri`, `invalid_client_metadata`.
Программа без подключений удаляется через 30 дней.

Имя программа пишет о себе сама. Поэтому рядом всегда показывается хост адреса возврата (`redirectHost`): его сервер
сверил посимвольно. Программы на компьютере человека (все адреса локальные) показываются как `localhost`.

## Подключение по шагам

1. Программа открывает `GET /oauth/authorize?client_id&redirect_uri&response_type=code&state&code_challenge&code_challenge_method=S256&resource`.
2. Неизвестная программа или чужой `redirect_uri` - редирект на `${DOMAIN}/oauth/consent#error=invalid_request`.
   Прочие ошибки (`unsupported_response_type`, нет PKCE S256 - `invalid_request`, чужой `resource` -
   `invalid_target`): программе CIMD - на её `redirect_uri` с `error`, `error_description`, `state`, `iss`;
   программе DCR - тоже на экран с `#error=invalid_request` (иначе любой, кто зарегистрировал адрес, получил бы
   открытый редирект с нашего домена). Без `resource` запрос считается запросом к этому серверу.
3. Создаётся запрос на 10 минут, редирект на `${DOMAIN}/oauth/consent#request=<id>`. Id во фрагменте: не попадает в
   логи и `Referer`.
4. Экран читает запрос (`GET /oauth/requests/:id`), человек выбирает бренд, филиалы и уровень или «Вся платформа».
5. «Разрешить» (`POST /oauth/requests/:id/approve`): сохраняется выбор, выпускается код (256 бит, хранится sha256) на
   60 секунд. Ответ - адрес `redirect_uri?code=...&state=...&iss=...`, фронтенд переходит по нему.
6. «Отмена» (`POST /oauth/requests/:id/deny`): запрос удаляется, ответ - `redirect_uri?error=access_denied&state&iss`.
7. Программа меняет код на токены (`POST /oauth/token`), здесь и создаётся подключение.

`resource` и `aud` нормализуются: без завершающего слеша и фрагмента, схема и хост в нижнем регистре.

## Токены

```http
POST /oauth/token
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code&code=...&redirect_uri=https%3A%2F%2Fchatgpt.com%2Fcb&client_id=https%3A%2F%2Fchatgpt.com%2Fclient.json&code_verifier=...&resource=https%3A%2F%2Fmcp.klendo.by
```

```json
200
{ "access_token": "eyJ...", "token_type": "Bearer", "expires_in": 3600, "refresh_token": "..." }
```

- **Код:** гасится условным обновлением (`consumedAt` пуст и срок не вышел). Повтор уже обменянного кода -
  `invalid_grant`, и созданное по нему подключение отключается. PKCE S256 сверяется через `timingSafeEqual`,
  совпадают `client_id` и `redirect_uri`; `resource` необязателен, но если пришёл - должен быть этим сервером
  (`invalid_target`). Неверный код, просрочка, чужая программа, неверный verifier - `invalid_grant`, код при этом не
  гасится.
- **Подключение** создаётся в одной транзакции с гашением кода. Прежнее подключение той же программы того же человека
  к тому же бренду (или ко всей платформе) отключается: подключить снова - значит заменить. Брошенное на экране
  согласия подключение следов не оставляет.
- **Access-токен:** JWT HS256 на `MCP_ACCESS_TOKEN_SECRET`, `iss` и `aud` = `MCP_PUBLIC_URL`, `sub` - человек,
  `cid` - подключение. Бренд - 1 час, вся платформа - 15 минут. Токен кабинета на `/mcp` не проходит, токен MCP в
  кабинете тоже: секреты разные. Совпадающий с `ACCESS_TOKEN_SECRET` секрет не даёт приложению запуститься.
- **Refresh** (`grant_type=refresh_token&refresh_token&client_id&resource?`): 256 бит, хранится sha256, меняется при
  каждом обмене условным обновлением. Живёт 30 дней от последнего обмена, но не дольше предела жизни подключения.
  - Прежний токен в течение 60 секунд после замены - повтор после потерянного ответа или параллельный запрос:
    `invalid_grant`, подключение работает.
  - Прежний токен позже - токен украден: `invalid_grant`, подключение отключается.
  - Чужой `client_id`, отключённое или истёкшее подключение, сброс пароля - `invalid_grant`.

## API кабинета

Обычные эндпоинты на `api` с `@Auth()` и обёрткой `BaseResponseDto`. Токен в заголовке `Authorization`, кук нет:
подделать запрос с чужого сайта нельзя. Права проверяет контроллер, сервисы получают id человека и готовое решение.

### GET /oauth/requests/:id

Чтение запрос ни за кем не закрепляет, его закрепляет «Разрешить». Ответ всегда 200, экран выбирает состояние по `state`:

- `ok` - выбор бренда, филиалов и уровня (и/или «Вся платформа»);
- `forbidden` - человек не может подключить ни один филиал и не админ платформы: «С этим аккаунтом нельзя
  подключить ИИ-агента»;
- `expired` - запрос истёк, уже завершён, неизвестен или открыт другим аккаунтом: «Подключение не завершено».

```ts
ConsentRequestResponseDto {
  state: 'ok' | 'forbidden' | 'expired';
  clientName: string | null;     // «Запрос от ChatGPT»; null при expired
  redirectHost: string | null;   // «chatgpt.com», «localhost»; null при expired
  expiresAt: string | null;      // UTC ISO, конец 10 минут
  platform: boolean;             // вариант «Вся платформа»: человек сейчас админ платформы
  brands: Array<{
    id: string;
    name: string;
    hasOtherLocations: boolean;  // у бренда есть активные филиалы вне locations: «Клиентская база общая…»
    locations: Array<{
      id: string;
      name: string;
      sections: Array<'bookings' | 'clients' | 'analytics' | 'payroll' | 'inventory' | 'reviews' | 'services' | 'staff'>;
      actions: Array<'bookings' | 'calendar_blocks' | 'reviews' | 'client_notes'>; // что меняет «Смотреть и вести записи»; пусто - уровень недоступен
    }>;
  }>;
  denyUrl: string | null;        // «Вернуться к ИИ-агенту»: адрес программы с error=access_denied
}
```

- `brands` - бренды, где человек состоит, и в них филиалы, где у него есть `ai.connection` (запись). Админ платформы,
  состоящий в бренде, получает и `platform: true`, и свои бренды. Глобальное право админа чужих брендов не
  открывает.
- `sections` и `actions` считаются из прав, уже урезанных `narrowClaims` по этому филиалу: разделы - на уровне
  «Только смотреть», действия - на уровне «Смотреть и вести записи» по таблице `assistant-tools/constants/tool-actions.ts`:
  `bookings` - `booking` или `booking.own` запись, `calendar_blocks` - `calendar.blocks` или `calendar.blocks.own` запись, `reviews` - `review`
  запись, `client_notes` - `client` запись. Экран обещает ровно то, что получит агент. Подписи - на фронтенде, порядок как в массиве.
- `denyUrl` есть у `ok` и `forbidden`; у `expired` - только если запрос ещё существует и не был разрешён, иначе
  null и кнопка скрывается.
- Чтение запрос ни за кем не закрепляет: после «Войти другим аккаунтом» тот же запрос открывается под новым
  аккаунтом. `userId` запроса пишет `approve`: подключение принадлежит тому, кто нажал «Разрешить».

Пример `ok`:

```json
{
  "state": "ok",
  "clientName": "ChatGPT",
  "redirectHost": "chatgpt.com",
  "expiresAt": "2026-12-22T10:10:00.000Z",
  "platform": false,
  "brands": [
    {
      "id": "6d9f5c3e-1c2b-4f0a-9a1b-2c3d4e5f6071",
      "name": "Локон",
      "hasOtherLocations": true,
      "locations": [
        {
          "id": "1b2c3d4e-5f60-4718-9a0b-1c2d3e4f5a6b",
          "name": "Локон на Немиге",
          "sections": ["bookings", "clients", "analytics", "services", "staff"],
          "actions": ["bookings", "calendar_blocks", "reviews", "client_notes"]
        }
      ]
    }
  ],
  "denyUrl": "https://chatgpt.com/cb?error=access_denied&state=xyz&iss=https%3A%2F%2Fmcp.klendo.by"
}
```

### POST /oauth/requests/:id/approve

Тело - бренд, или вся платформа:

```json
{ "brandId": "6d9f5c3e-...", "locationIds": ["1b2c3d4e-..."], "level": "READ" }
```

```json
{ "platform": true }
```

`level`: `READ` - «Только смотреть», `WRITE` - «Смотреть и вести записи». Ответ `{ "redirectUrl": "https://chatgpt.com/cb?code=...&state=...&iss=..." }`,
фронтенд переходит по нему.

- 403 - филиал не из бренда или не активен, нет `ai.connection` хотя бы в одном филиале, `platform` не у админа
  платформы.
- 410 `AI_CONNECTION_REQUEST_EXPIRED` - запрос истёк, уже разрешён или неизвестен.
- 400 `VALIDATION_ERROR` - пустые `locationIds`, неверный `level`.

### POST /oauth/requests/:id/deny

Без тела. Ответ `{ "redirectUrl": "https://chatgpt.com/cb?error=access_denied&state=...&iss=..." }`; работает и с
экрана `forbidden`. 410 `AI_CONNECTION_REQUEST_EXPIRED`, если запроса уже нет или он уже разрешён.

### GET /brands/:brandId/ai-connections

Вкладка «ИИ-агенты» раздела «Доступы». Query: `page`, `pageSize` (до 100), `orderBy` (`createdAt` | `lastUsedAt`,
по умолчанию `createdAt`), `orderDirection` (`desc` по умолчанию). Список всегда по бренду, и на «Доступах» филиала
тоже.

- С `access.policy` (запись) в бренде - все рабочие подключения бренда, `scope: "all"`.
- Иначе - только свои, `scope: "own"` (подпись «Показаны ваши подключения»).
- Не участник бренда - 403.

```ts
BrandAiConnectionsResponseDto {
  items: AiConnectionItemDto[];
  scope: 'own' | 'all';
  page: number; totalItems: number; totalPages: number;
}

AiConnectionItemDto {
  id: string;
  kind: 'BRAND' | 'PLATFORM';
  clientName: string;           // «ChatGPT»
  redirectHost: string;         // «chatgpt.com»
  user: { id: string; name: string; email: string | null };   // кто подключил
  locations: Array<{ id: string; name: string }>;             // пусто у PLATFORM
  allLocations: boolean;        // покрывает все активные филиалы бренда: «Все филиалы»
  level: 'READ' | 'WRITE';
  createdAt: string;
  lastUsedAt: string | null;    // «Последний запрос»; null - «Ещё не было»
  disconnectsAt: string | null; // PLATFORM: когда отключится само; у BRAND null
}
```

Рабочее - не отключено и не прошло предел жизни.

### DELETE /brands/:brandId/ai-connections/:id

Своё - всегда, чужое - с `access.policy` (запись) в бренде. 204. 404 - нет такого рабочего подключения, которое
человек может отключить. Действует сразу: кеш подключения сбрасывается, следующий вызов программы получает 401.

### GET /admin/ai-connections, DELETE /admin/ai-connections/:id

`PlatformAdminGuard`. Список рабочих подключений `PLATFORM` (те же query и поля, `AdminAiConnectionsResponseDto`
без `scope`; `locations` пусто, `allLocations: false`). `disconnectsAt` - раньшее из «последний запрос (или
создание) + 30 дней» и предела жизни 90 дней: «отключится 21.01.2027». `DELETE` отключает любое подключение, 204.

### GET /admin/ai-usage

`PlatformAdminGuard`. Блок «Салоны за 30 дней» страницы админа.

```ts
AiUsageResponseDto {
  connectedBrands: number;   // бренды с рабочим подключением сейчас
  activeBrands: number;      // бренды с вызовами за 7 дней
  calls: number;             // вызовов за 30 полных дней
  programs: Array<{ clientName: string; brands: number; calls: number }>;
  tools: Array<{ tool: string; calls: number; errors: number }>;
}
```

Считается по дневным итогам `AiUsageDaily` (сегодня попадёт завтра). Подключения `PLATFORM` не считаются.

## Протокол MCP

`POST /mcp` с `Authorization: Bearer <access_token>`. Официальный SDK без сессий: на каждый запрос - свой сервер, и
для ревизии 2026-07-28, и для ревизий 2025 года (рукопожатие `initialize` отвечается, `Mcp-Session-Id` нет).

- **Токен** (`McpAuthGuard` через `OAuthConnectionsFacade.verifyAccessToken`): подпись `MCP_ACCESS_TOKEN_SECRET`,
  `HS256`, `aud` и `iss` = `MCP_PUBLIC_URL`, рабочее подключение. Ошибка - 401 с
  `WWW-Authenticate: Bearer resource_metadata="<MCP_PUBLIC_URL>/.well-known/oauth-protected-resource"`.
- **Кто действует:** живые права человека из кеша доступа (как у `SessionGuard`). Подключение бренда - права,
  урезанные `narrowClaims` по филиалам и уровню, роль `USER`. На уровне READ запись срезана, но кто читает клиентов
  бренда через запись (`canReadBrandClients`), получает `client: READ` бренда. Подключение платформы - живая роль: не `ADMIN` -
  инструментов нет.
- `tools/list` - инструменты, видимые контексту: `name`, `description`, `inputSchema` (JSON Schema из zod),
  `annotations.readOnlyHint` у чтения, `destructiveHint` у `cancel_booking`, `unblock_time` и `api_call`. Инструменты
  действий видны только подключению уровня WRITE.
- `tools/call` - `ToolExecutor.execute`, ответ `{ content: [{ type: "text", text }], isError }`. Ошибки инструмента
  (нет прав, лимит, филиал не подключён) - текст по-русски с `isError: true`, не ошибка протокола.
- **Остановленный бренд** (подписка не оплачена, при включённых ограничениях тарифа; на стейдже выключено): любой
  инструмент отвечает «Работа салона в Klendo остановлена: подписка не оплачена. Продлить можно в кабинете, раздел
  «Подписка».».

## Когда подключение перестаёт работать

| Событие                                      | Как                                                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Отключили на экране                          | `revokedAt`, сброс кеша `ai.connection:<id>`                                                                                                |
| Сброс пароля                                 | `User.sessionsRevokedAt` (до секунды). Подключение не работает, если его `createdAt`, округлённый вниз до секунды, `<=` `sessionsRevokedAt` |
| Потеря роли, права или филиала               | Права считаются заново при каждом вызове                                                                                                    |
| 90 дней без запросов (`PLATFORM` - 30)       | Ночная чистка `oauth-server.cleanup` (03:40) ставит `revokedAt`                                                                             |
| Предел жизни `PLATFORM` - 90 дней с создания | `expiresAt`                                                                                                                                 |
| Повтор кода или украденного refresh          | Отключение                                                                                                                                  |
| То же подключение снова                      | Прежнее отключается при обмене нового кода                                                                                                  |

Ночная чистка также удаляет истёкшие запросы, программы DCR без подключений старше 30 дней и отключённые подключения
старше 90 дней вместе с журналом вызовов. «Последний запрос» (`lastUsedAt`) пишется не чаще раза в 10 минут.

О каждом новом подключении ко всей платформе админу уходит письмо `ai-platform-connected`: «К Klendo подключён
ИИ-агент с доступом ко всей платформе: <программа>, <время по Минску>. Если это не вы, отключите его в Админке и
смените пароль.» Письмо ставится в очередь в транзакции создания подключения.

## Право `ai.connection`

Запись, область B/L. По умолчанию у владельца и управляющего, настраивается для управляющего и мастера в «Правах
ролей» (подпись «Подключать ИИ-агентов», группа «Бизнес и доступы»). Все подключения бренда видит и отключает тот,
у кого `access.policy` (запись). См. [rbac.md](./architecture/rbac.md),
[frontend-access-management.md](./frontend-access-management.md).

## Лимиты

- Протокол и OAuth - без лимита Nest по IP, кроме `register` (10 в минуту).
- Инструменты - лимиты по подключению в `ToolExecutor`: 60 вызовов в минуту у салона, 600 в час у админа платформы,
  дневные лимиты отдельных инструментов.
- Запрос подключения живёт 10 минут, код - 60 секунд.
