# Логи приложения

Все контейнеры стека (реплики `api`, `worker`, `lb`, `postgres`, `redis` и др.) пишут
только в stdout. **Alloy** читает stdout через `/var/run/docker.sock`, **Loki** хранит
строки 30 дней, **Grafana** — единственное место, где их читают и ищут.

```text
stdout контейнеров ──► alloy ──► loki ◄── grafana (127.0.0.1:3200)
```

## Как найти запрос или ошибку

1. Открыть Grafana: `http://127.0.0.1:3200` (локально) или через туннель/поддомен
   (см. ниже). Логин `admin`, пароль из `GRAFANA_ADMIN_PASSWORD` в `.env` (обязателен: без него не
   стартует контейнер `grafana`, остальной стек работает). `.env` — единственный источник
   пароля: при каждом старте контейнер сбрасывает пароль `admin` на значение из `.env`.
   Сменить пароль: поправить `.env` и `docker compose up -d grafana`; смена через интерфейс
   Grafana откатится при следующем перезапуске. Анонимный доступ выключен.
2. Дашборд **«Klendo — логи»** (готов сразу, настраивается provisioning-ом из
   `docker/grafana/provisioning/`).
3. Вставить `requestId` в поле **«Поиск»** — будут видны строки всех контейнеров, где он
   встречается: `lb` (access-лог), реплики `api` (сообщения сервисов и итог HTTP-запроса).
4. Фильтры: **«Контейнер»** (`service`: `api`, `worker`, `lb`, ...; все реплики API — это
   `service=api`, конкретную реплику показывает метка `container`, например `klendo-core-api-3`, —
   она видна в деталях строки и на графике ошибок) и
   **«Уровень»** (`level`: `ERROR`, `WARN`, `INFO`, ...), оба с выбором нескольких значений.
   Строки без уровня (nginx, postgres, redis) получают `level=UNKNOWN`.
5. Панели: график числа ошибок (`ERROR|FATAL`) по времени, список логов по фильтрам и
   отдельный список «Только ошибки». Время показывается в часовом поясе браузера.

`requestId` намеренно **не** метка Loki (высокая кардинальность), поэтому он ищется
текстом. Метки три: `service` (из `com.docker.compose.service`, все реплики API — `api`),
`container` (имя контейнера, различает реплики) и `level` (из префикса строки `[...] LEVEL:`).

HTTP-ответы содержат заголовок `X-Request-Id`, доступный фронтенду через CORS.
Корректный входящий ID (до 64 букв, цифр, `_`, `-`, `.`) сохраняется; при отсутствии или
некорректном значении генерируется UUID. `lb` передаёт ID дальше, так что он сквозной.
ID служит для поиска, а не для идентификации пользователя. Контекст запроса автоматически
доступен существующим NestJS-логгерам сервисов. Cron-задачи и сообщения вне HTTP-запроса
пишутся без `requestId`.

Формат строки однострочный; stack trace продолжается на следующих строках, Alloy склеивает
их с записью выше (`stage.multiline`):

```text
[2026-11-04 12:42:10.123 UTC] WARN: [YandexOAuthStrategy] requestId=abc oauth failed: provider=yandex reason=EMAIL_MISSING_OR_INVALID
[2026-11-04 12:42:10.125 UTC] WARN: [HTTP] requestId=abc POST /auth/yandex status=401 duration=142ms
```

Ожидаемые отказы (OAuth без email, недоступный слот) пишутся как `WARN`, а не `ERROR`.

## Без Grafana

Compose сам сводит все контейнеры в один поток:

```bash
docker compose logs -f --timestamps api worker lb | grep <requestId>
```

Docker хранит для каждого контейнера до трёх файлов по 20 МБ (`max-size: 20m`,
`max-file: 3`), то есть это короткая история, а не архив; архив — Loki.

## Доступ к Grafana на сервере

Порт Grafana слушает только `127.0.0.1:3200`. Два способа открыть её:

**Поддомен** (`stage-grafana.klendo.by`, `grafana.klendo.by`): хостовый nginx с TLS проксирует на
`127.0.0.1:3200`. Пример конфига - [`docker/grafana/host-nginx.example.conf`](../docker/grafana/host-nginx.example.conf):
`Host`, `X-Forwarded-Proto`, websocket для `/api/live`, лимит запросов на `/login`, `X-Robots-Tag: noindex`.
Вход один - логин и пароль самой Grafana. Анонимный доступ и регистрация выключены.
Снаружи закрыты `/metrics` (404) и Basic Auth (403): им можно подбирать пароль в обход лимита. Скрипт токена и MCP
ходят на `127.0.0.1` или через туннель, их это не касается. Логи доменов Grafana Alloy не собирает.

1. До открытия адреса проверить, что `GRAFANA_ADMIN_PASSWORD` - длинный случайный пароль.
2. Завести DNS-запись и сертификат, подключить конфиг nginx.
3. В `.env` сервера: `GRAFANA_PUBLIC_URL=https://stage-grafana.klendo.by`, затем `docker compose up -d grafana api`.
   Compose передаёт адрес в `GF_SERVER_ROOT_URL` и включает `GF_SECURITY_COOKIE_SECURE`; api показывает по нему кнопку
   «Открыть Grafana» на странице «Состояние системы».

**SSH-туннель** (ничего не настраивать на сервере):

```bash
ssh -L 3200:127.0.0.1:3200 user@vps
# затем http://localhost:3200 на своей машине
```

## Страница «Состояние системы»

Api читает из Grafana тревоги, их историю, метрики и логи (`GET /admin/platform/health`). Нужен токен сервисной
учётной записи с ролью Viewer:

```bash
bash scripts/grafana-mcp-token.sh   # токен в stdout; пароль берёт из .env
```

Записать его в `GRAFANA_API_TOKEN` в `.env` и `docker compose up -d api`. Адрес внутри compose уже задан
(`GRAFANA_INTERNAL_URL=http://grafana:3000`). Без токена строки, которые зависят от Grafana, показывают «Нет данных».
Токен живёт в томе `grafana-data`: после его удаления выпустить новый. Отозвать: Administration → Service accounts →
`ai-agent`.

Какое правило тревоги относится к какой строке - `src/modules/platform-health/constants/alert-rows.constants.ts`.
Новое правило в `rules.yaml` добавить и туда, иначе упадёт тест.

## Логи через ИИ-агента (Grafana MCP)

Claude Code читает Loki через Grafana официальным MCP-сервером
[`mcp-grafana`](https://github.com/grafana/mcp-grafana) (образ `mcp/grafana`): LogQL-запросы,
метки, дашборды. Доступ — service account `ai-agent` с ролью **Viewer** плюс `--disable-write`:
агент ничего не меняет. Строки логов попадают в контекст модели — это ещё одна причина не писать
в логи секреты и персональные данные.

Подключение (один раз на машину, токен хранится только в `~/.claude.json`, не в репозитории):

```bash
token="$(bash scripts/grafana-mcp-token.sh)"   # создаёт ai-agent (если нет) и новый токен; пароль из .env
claude mcp add grafana -s local \
  -e GRAFANA_URL=http://host.docker.internal:3200 \
  -e GRAFANA_SERVICE_ACCOUNT_TOKEN="$token" \
  -- docker run --rm -i -e GRAFANA_URL -e GRAFANA_SERVICE_ACCOUNT_TOKEN mcp/grafana \
  -t stdio --enabled-tools loki,datasource,dashboard,search --disable-write --max-loki-log-limit 500
```

После этого новая сессия Claude Code видит инструменты `query_loki_logs`, `list_loki_label_values`
и др.; достаточно спросить, например, «ошибки api за последний час» или «всё по requestId=…».
Отозвать доступ: Grafana → Administration → Service accounts → `ai-agent`, и
`claude mcp remove grafana -s local`.

Прод: тот же скрипт и та же команда через SSH-туннель на другом порту, чтобы не конфликтовать с
локальной Grafana (`ssh -L 3201:127.0.0.1:3200 user@vps`), с
`GRAFANA_URL=http://127.0.0.1:3201 GRAFANA_ADMIN_PASSWORD=<с сервера>` для скрипта,
`GRAFANA_URL=http://host.docker.internal:3201` и именем сервера `grafana-prod`.

## Логи хостового nginx

Перед `lb` стоит nginx хоста (ISPmanager, общий с другими проектами). Его логи по доменам Klendo тоже идут в Loki:
по ним видно, что отвечает хост, когда `lb` или `api` недоступны.

```text
/var/www/httpd-logs/<домен>.access.log, <домен>.error.log ──► alloy ──► loki
```

- Каталог ISPmanager `/var/www/httpd-logs` смонтирован в `alloy` только на чтение (`compose.yaml`). Локально его нет,
  Docker создаёт пустой, и ничего не читается.
- Читаются только файлы нашего домена: маска `*klendo.by.*.log` в `docker/alloy/config.alloy`. Логи других проектов на
  этом хосте не читаются; маску не расширять.
- Формат access-лога - `combined` (по умолчанию в nginx), error-лог - уровня `notice`. Файлы ротируются в полночь с
  новым inode, `alloy` подхватывает новый файл сам. Время access-строки берётся из строки; в error-логе времени без
  часового пояса нет, поэтому строка хранится со временем чтения.
- Метки: `service="nginx-host"`, `domain` (из имени файла), `log_type` (`access` или `error`), `level` и для access
  ещё `status` (код ответа: меток немного). Пути, IP и URL в метках нет. `level`: 5xx - `ERROR`, 4xx - `WARN`, остальное
  `INFO`; в error-логе `emerg`, `alert`, `crit`, `error` - `ERROR`, `warn` - `WARN`, `notice` и `info` - `INFO`.
- В «Klendo - логи» внизу раздел «Хостовый nginx»: ответы 4xx и 5xx по времени, счётчик 400, 413, 502, 504 и последние строки
  `error.log`. Запросы по тексту: `{service="nginx-host", log_type="access", status="502"}`.
- Алерты «Хостовый nginx: всплеск 5xx» и «всплеск 400 и 413» - `docs/metrics.md`.

## Хранение

- Loki: 30 дней (`limits_config.retention_period: 720h`, компактор с
  `retention_enabled`), том `loki-data`. Конфиг — `docker/loki/loki.yaml`.
- Сбор — `docker/alloy/config.alloy` (только контейнеры проекта `klendo-core`).
  Том `alloy-data` хранит позиции чтения, поэтому после перезапуска Alloy строки не
  дублируются.
- Лимитов памяти в compose нет; при нехватке памяти на хосте контейнеры завершаются первыми (`oom_score_adj`).

## Логи в файлах — только локальный `npm run start:dev`

Без Docker приложение пишет файлы в `logs/` (`LOG_DIRECTORY=logs` по умолчанию):

- `app.log` — все сообщения; `errors.log` — только `ERROR` и `FATAL` со stack trace;
- `archive/` — предыдущие файлы в gzip. Время в файлах — **UTC**;
- ротация приложением: ежедневно в 00:00 UTC и при 20 МБ, до 14 архивов на файл; файлы
  `*.history` служебные.

В контейнерах compose `LOG_DIRECTORY` пустой: файлов нет, только stdout.

## Настройки

- `LOG_LEVEL=info` — также `trace`, `debug`, `warn`, `error`, `fatal`, `silent`.
- `LOG_DIRECTORY=logs` — локальная директория; пустое значение отключает файлы.
- `GRAFANA_ADMIN_PASSWORD` — пароль администратора Grafana (только compose).
- `GRAFANA_PUBLIC_URL` — адрес Grafana снаружи; пустой - только SSH-туннель.
- `GRAFANA_API_TOKEN` — токен Viewer для страницы «Состояние системы».

HTTP-логгер не записывает заголовки, тела запросов и query-параметры. Ошибка выводится с
сообщением и stack trace, без дополнительных полей HTTP-клиента. В сообщениях сервисов
нельзя помещать пароли, OAuth-коды, токены или тела запросов: они попадают в Loki на 30 дней.
