# Rate limiting и защита от DDoS

Защита в три слоя. Приложение — последний слой: от объёмной атаки оно не спасёт,
его задача — не дать одному клиенту выжечь CPU, БД и почтовые квоты.

| Слой                         | Что отсекает                                        |
| ---------------------------- | --------------------------------------------------- |
| Cloudflare / DDoS-Guard      | L3/L4 флуд, ботнеты, большая часть L7               |
| nginx (хостовый + `lb`)      | лимиты по IP, slowloris, большие тела запросов      |
| NestJS (`@nestjs/throttler`) | лимиты по IP на endpoint, brute force логина и т.п. |

## Приложение

Глобальный `AppThrottlerGuard` (`src/shared/guards/app-throttler.guard.ts`)
применяется ко всем маршрутам. Конфиг — `src/config/throttler.config.ts`.

| Лимитер     | Ключ          | По умолчанию  |
| ----------- | ------------- | ------------- |
| `sustained` | IP + endpoint | 300 req / мин |

Запросы бота команды идут с одного IP, поэтому с верным `X-Bot-Key` ключ - человек (`X-Bot-User`),
а не IP. С неверным ключом заголовок `X-Bot-User` ничего не меняет.

Общего лимита по IP на весь API в приложении нет: его держит `lb` (см. [nginx](#lb-лимиты-по-ip)).

Переопределение — декораторами на методе или контроллере:

```ts
@StrictRateLimit()  // 10 req / мин: login, register, reset-password, OAuth, смена пароля и почты,
                    // invitations preview/accept, public feedback/support,
                    // POST /mcp/oauth/register (DCR программ ИИ-агентов),
                    // GET /mcp/oauth/authorize (скачивает документ программы)
@PublicRateLimit()  // 120 req / мин: публичные события каналов бронирования
@SkipRateLimit()    // без лимитов: /health, маршруты хоста MCP (/mcp и
                    // его OAuth и описания, кроме register и authorize)
```

Новые пресеты добавлять в `src/shared/decorators/*-rate-limit.decorator.ts`.
`@SkipThrottle()` из пакета напрямую не использовать: без аргументов он
отключает только лимитер `default`, которого у нас нет.

Превышение — `429` с кодом `TOO_MANY_REQUESTS` и заголовками
`Retry-After-<name>`, `X-RateLimit-*-<name>`.

### Хранилище счётчиков: Redis или память процесса

Хранилище выбирает `ThrottlerStorageModule` (`src/shared/throttling/`) по единому
переключателю `state.backend` (см. `docs/replication-plan.md`, раздел 2.0): задан
`REDIS_URL` — Redis, иначе память процесса. `AppModule` подключает его через
`ThrottlerModule.forRootAsync({ imports: [ThrottlerStorageModule], inject: [THROTTLER_STORAGE] })`.

- **`redis`** — `RedisThrottlerStorage` (`src/shared/throttling/stores/redis-throttler.storage.ts`).
  Счётчики общие для всех реплик: лимит считается суммарно по всем процессам, а не отдельно в
  каждом.
- **`memory`** — встроенный `ThrottlerStorageService` из `@nestjs/throttler`: полностью
  рабочий, но только в пределах одного процесса (локальный `start:dev` без `REDIS_URL`,
  тесты). Таймер очистки у него `unref` и останавливается на shutdown.

Redis-хранилище:

- Один Lua-скрипт (`stores/redis-throttler.script.ts`) атомарно: если ключ блокировки есть —
  «заблокировано»; иначе хит добавляется в sorted set со временем своего истечения (истёкшие
  удаляются на каждом хите); хит сверх лимита ставит блокировку на `blockDuration` и обнуляет
  счёт. Без `blockDuration` хит сверх лимита отклоняется и не считается, пока не истечёт самый
  старый хит.
- Ключи: `klendo:throttle:<лимитер>:<ключ>` (sorted set хитов, TTL = `ttl` последнего хита) и
  `klendo:throttle:<лимитер>:<ключ>:block`.
- Окно скользящее по каждому хиту, как у встроенного хранилища: фиксированных окон нет, и на их
  границе 2× лимита не проходит (это проверяет общий контракт).
- Нужен один узел Redis (или primary с репликами): два ключа счётчика лежат в разных hash slot,
  Redis Cluster не поддерживается.
- `Retry-After-*` и `X-RateLimit-Reset-*` — в секундах с округлением вверх, как у
  встроенного `ThrottlerStorageService`.

Общее поведение обоих хранилищ (счёт, блокировка, отказ без `blockDuration`, единицы времени)
описано одним контрактом `src/shared/throttling/testing/throttler-storage.contract.ts`: он
гоняется юнит-тестом против `ThrottlerStorageService` и e2e-тестом против Redis.

**Fail-open** (только `redis`). Если Redis недоступен или команда упала, запрос пропускается
без лимита (`{ totalHits: 0, isBlocked: false }`). На память при этом не переключаемся. Смену
состояния соединения логирует `RedisService`, ошибки команд — предупреждение не чаще раза в
минуту. Лимиты на хостовом nginx в это время продолжают работать.

Декораторы при смене хранилища не менялись. В юнит-тестах (`ThrottlerModule.forRoot`)
используется встроенное хранилище в памяти.

### Онлайн-запись: `PublicBookingRateLimiter`

Доменный лимит публичной записи, отдельно от `@nestjs/throttler`
(`src/modules/bookings/services/public-booking-rate-limiter.ts`): не больше 10 попыток с
одного телефона и 30 с одного IP за скользящие 10 минут, превышение — `429`
`BOOKING_RATE_LIMITED`. Сначала проверяется телефон, потом IP; отклонённая попытка не
считается.

Лимитер знает только доменное: ключи (`booking-rate:phone:<телефон>`,
`booking-rate:ip:<ip>`), лимиты и окно. Счёт ведёт порт `SlidingWindowStore`
(`tryAcquire(key, limit, windowMs)`, токен `SLIDING_WINDOW_STORE`) из `RateLimitModule`
(`src/shared/rate-limit/`), адаптер выбирается тем же `state.backend`:

- **`redis`** — `RedisSlidingWindowStore`: sorted set (`klendo:booking-rate:phone:<телефон>`,
  `klendo:booking-rate:ip:<ip>`), один Lua-скрипт: `ZREMRANGEBYSCORE` старше окна → `ZCARD` →
  при достижении лимита отказ → иначе `ZADD now <uuid>` и `PEXPIRE` на окно. Ошибка или
  недоступность Redis — попытка пропускается (fail-open), предупреждение не чаще раза в минуту.
- **`memory`** — `MemorySlidingWindowStore`: те же правила в `Map` процесса; старые отметки
  отрезаются на каждой попытке, пустые ключи удаляются, раз в минуту `unref`-таймер чистит
  ключи с истёкшим окном, не больше 100 000 ключей.

Одинаковость адаптеров проверяет общий контракт
`src/shared/rate-limit/testing/sliding-window-store.contract.ts`.

Скрипты обоих лимитов проверяются против настоящего Redis:
`REDIS_URL=redis://localhost:6379 npm run test:e2e` (`*.e2e-spec.ts` рядом с кодом,
без `REDIS_URL` пропускаются).

### ИИ-агенты: лимиты по подключению

Маршруты хоста MCP (`POST /mcp`, `/mcp/oauth/token`, описания `/.well-known/*`) идут без лимита Nest по IP:
ChatGPT и Claude ходят с общих адресов, и лимит одной программы бил бы по всем салонам. Защита на
этих маршрутах:

- `lb` держит для хоста MCP свою зону по IP, мягче `req_api`: старт с 30 r/s и burst 60, появляется вместе с блоком
  хоста MCP в `docker/nginx/lb.conf` (раздел [nginx](#lb-лимиты-по-ip));
- `POST /mcp` без токена MCP получает 401 до любой работы;
- каждый вызов инструмента проходит лимиты по подключению в `ToolExecutor` (`ToolRateLimiter`, порт
  `SlidingWindowStore`, `src/modules/assistant-tools/constants/tool-limits.ts`): 60 вызовов в минуту на подключение
  салона, 600 в час на подключение админа платформы, 100 действий в сутки на подключение салона, из них не больше
  30 отмен и переносов, дневные лимиты отдельных инструментов. Попытка считается до запуска инструмента, отказ домена
  (старая версия, занятое время, повтор) тоже: это защита от зацикленного агента. Превышение - ответ инструмента с
  текстом ошибки, не HTTP 429;
- `POST /mcp/oauth/register` оставляет `@StrictRateLimit()`: регистрация создаёт строку в базе;
- `GET /mcp/oauth/authorize` тоже под `@StrictRateLimit()`: он без входа, каждый новый `client_id` скачивает документ
  программы и создаёт запрос. Его открывает браузер человека, общих адресов облака здесь нет.

API - [mcp-api.md](./mcp-api.md).

### IP клиента

`app.set('trust proxy', ...)` берётся из `TRUST_PROXY`. По умолчанию доверяем
частным сетям (`loopback, linklocal, uniquelocal`) — так работает nginx на хосте
и в Docker-сети. Без этого все запросы приходят с IP прокси, и лимит становится
общим для всех клиентов. Порт приложения не должен быть доступен снаружи напрямую,
иначе `X-Forwarded-For` можно подделать.

## nginx

Запрос проходит два nginx: хостовый (TLS, таймауты клиента) и `lb` в compose (лимиты, балансировка).

### `lb`: лимиты по IP

Лимиты задаются в `docker/nginx/lb.conf`. Файл лежит в репозитории и раскатывается деплоем:
после `up` workflow выполняет `nginx -t` и `nginx -s reload`. Если конфиг битый, деплой
падает, а `lb` продолжает работать со старым. Каталог `docker/nginx` монтируется целиком:
если монтировать один файл, после `git checkout` контейнер продолжит видеть старую версию.

| Зона       | Ключ | Лимит                       | Что покрывает                                     |
| ---------- | ---- | --------------------------- | ------------------------------------------------- |
| `req_api`  | IP   | 30 r/s, burst 60            | все запросы                                       |
| `req_auth` | IP   | 10 r/min, burst 10          | `/auth/*`, кроме `/auth/refresh`, `/auth/logout` и `GET /auth/sessions` |
| `conn_ip`  | IP   | 50 одновременных соединений | все запросы                                       |

`refresh`, `logout` и список входов исключены, потому что это обычная работа в кабинете: офис за одним NAT
упёрся бы в 10/мин. При превышении nginx отвечает `429` без тела `BaseResponseDto` и без
`Retry-After`. Это единственный общий лимит по IP на весь API: в приложении его нет. Точные
лимиты по endpoint и по телефону есть только в приложении.

IP клиента `lb` восстанавливает сам (`real_ip_header X-Forwarded-For`, `real_ip_recursive`).
Доверенные адреса — loopback и частные сети: хостовый nginx приходит через docker-прокси с
адреса шлюза, k6 и другие контейнеры — из сети compose. Клиентом считается самый правый
недоверенный адрес в `X-Forwarded-For`; подделанные адреса левее игнорируются. `lb` дописывает
этот адрес в `X-Forwarded-For`, и `trust proxy` в приложении получает тот же IP.

### Хостовый nginx

Лимитов в нём нет. Он отвечает только за TLS и защиту от медленных клиентов:

```nginx
# server {}
client_max_body_size   30m;
client_body_timeout    10s;
client_header_timeout  10s;
send_timeout           15s;
keepalive_timeout      15s;

location / {
    proxy_pass http://127.0.0.1:3000;
    include proxy_params;
}
```

`proxy_params` должен передавать `X-Forwarded-For $proxy_add_x_forwarded_for`
и `X-Forwarded-Proto $scheme`. Без XFF `lb` видит всех клиентов как один адрес шлюза
docker, и лимит становится общим. `client_max_body_size` должен быть не меньше лимита
на загрузку файлов импорта (импорт отзывов — 25 МБ).

## Cloudflare

1. Перенести DNS в Cloudflare, включить проксирование (оранжевое облако).
2. SSL/TLS: Full (strict).
3. На VPS разрешить 80/443 только с [IP Cloudflare](https://www.cloudflare.com/ips/),
   SSH — только со своих адресов.
4. В nginx восстановить реальный IP:
   ```nginx
   # set_real_ip_from для каждого диапазона Cloudflare
   real_ip_header CF-Connecting-IP;
   ```
   Тогда `$binary_remote_addr` и `X-Forwarded-For` содержат IP клиента. Без этого `lb` и
   приложение считают клиентом адрес узла Cloudflare, и все пользователи одного региона
   делят один лимит.
5. Security → WAF: rate limiting rule на `/auth/*`; при атаке — режим
   «Under Attack».
