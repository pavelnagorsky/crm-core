# Метрики

Логи (`docs/logging.md`) отвечают на вопрос «что случилось с этим запросом», метрики — на
«как система себя чувствует и когда стало хуже»; алерты (раздел ниже) присылают письмо, когда что-то
сломалось. План и решения - `docs/metrics-plan.md`.

```text
 api ×N ──:9464/metrics──┐
 worker ──:9464/metrics──┤
 postgres-exporter ──────┤
 redis-exporter ─────────┼──► prometheus (30 дней, ≤ 5 ГБ) ◄── grafana (127.0.0.1:3200) ──► письмо
 loki, alloy ────────────┤                                      ▲ дашборды и алерты
 node-exporter*, cadvisor*┘    * профиль host-metrics (сервер)    └── loki (логи, в том числе хостового nginx)
```

## Где смотреть

Grafana (`http://127.0.0.1:3200`, доступ как к логам — `docs/logging.md`):

- **«Klendo — API»**: запросы в секунду, доля 4xx/5xx, p50/p95/p99, самые медленные,
  самые нагруженные и падающие маршруты, event loop, CPU, память и heap по репликам, пул
  соединений БД. Фильтры «Сервис» и «Контейнер» — те же метки, что в логах; из панелей ошибок
  ссылка ведёт в «Klendo — логи» с тем же интервалом.
- **«Klendo — фоновые задачи»**: кроны (сколько прошло с последнего успешного запуска, ошибки,
  длительность), очередь писем pg-boss, отправки SMTP (успешные/неудачные, время), кэш
  (попадания по namespace, чтения без Redis), доступность Redis.
- **«Klendo — инфраструктура»**: Postgres (соединения из `max_connections`, транзакции,
  попадание в кэш, блокировки, размер), Redis (память из `maxmemory`, команды, hit ratio,
  вытеснения, клиенты), число неотвечающих целей Prometheus.

Prometheus напрямую — `http://127.0.0.1:9090` (только для отладки запросов; `/targets` —
кого и как он собирает).

## Метрики приложения

Отдельный HTTP-сервер (`src/shared/metrics/`) на `METRICS_HOST:METRICS_PORT`, не основной
порт: `/metrics` не проходит через `lb`, гарды и лимиты и не публикуется наружу. Локально
(`start:dev`) — `http://127.0.0.1:9464/metrics`. `METRICS_PORT=0` выключает сервер; занятый
порт (второй `start:dev`) — ошибка в логе, приложение работает дальше.

| Метрика | Что |
| --- | --- |
| `http_server_request_duration_seconds` | histogram; `method`, `route`, `status_class` (`2xx`…`5xx`) |
| `http_server_requests_in_flight` | запросы в обработке |
| `process_*`, `nodejs_*` | CPU, память, heap, GC, задержка event loop (`prom-client` по умолчанию) |
| `klendo_db_pool_connections` | gauge; `state` = `total`/`idle`/`waiting` — пул Prisma процесса; `waiting > 0` — пул исчерпан |
| `klendo_cron_runs_total` | counter; `cron` (`Class.method`), `result` = `success`/`error`/`skipped` (блокировку держит другой процесс) |
| `klendo_cron_duration_seconds` | histogram; `cron` |
| `klendo_cron_last_success_timestamp_seconds` | gauge; `cron` — когда крон последний раз завершился без ошибки |
| `klendo_job_queue_jobs` | gauge; `queue`, `state` = `ready`/`deferred`/`active`/`failed` — счётчики pg-boss (раз в минуту); только `worker`/`all` |
| `klendo_email_send_duration_seconds` | histogram; `result` = `sent`/`failed` — каждая отправка SMTP, из очереди и напрямую |
| `klendo_domain_events_lost_total` | counter; `queue`, `type` - события, чей обработчик упал на последней попытке: повторов больше нет, реакции на событие не было |
| `klendo_cache_reads_total` | counter; `namespace`, `result` = `hit`/`miss`/`bypass` (Redis недоступен)/`error` (Redis не ответил) |
| `klendo_redis_available` | gauge 0/1 — 0: кэш, лимиты и блокировки кронов работают без Redis |

`route` — шаблон маршрута (`/public/locations/:id/bookings`), никогда не реальный путь: id в
метках создавали бы новую серию на каждую сущность. Запросы, не дошедшие ни до одного
контроллера, — `route="unmatched"`. Ответы гардов (401, 403, 429) считаются под своим
маршрутом. Запросы, брошенные клиентом до ответа, в длительность не попадают.

### Как добавить метрику

Метрика живёт в модуле, который её считает, — `*.metrics.ts` рядом с сервисом (`AppCacheMetrics`,
`EmailMetrics`): инструменты `prom-client` регистрируются в `MetricsService.registry` (глобальный
`MetricsModule`), наружу — методы с доменным смыслом (`read(namespace, result)`, `track(send)`).
Состояние, которое и так есть в памяти (пул БД, Redis, очередь), читается при опросе через
`collect()` и в код сервиса не вставляется (`DatabaseMetrics`, `RedisMetrics`, `JobQueueMetrics`).

- В метках только ограниченные наборы значений: никаких id, email, `requestId`.
- Не называть метку `job` или `instance`: их ставит Prometheus, своя станет `exported_job`.
- В тестах — `new MetricsService()` (свой реестр на тест) и `metricValue()` из
  `src/shared/metrics/testing/`.

## Как Prometheus находит процессы

`docker_sd_configs` через `/var/run/docker.sock` (как Alloy): контейнеры проекта с лейблами
`prometheus.scrape=true` и `prometheus.port` (якорь `x-app` в `compose.yaml`). Реплики при
смене `API_REPLICAS` и после `rollout.sh` подхватываются сами; метки `service` и `container`
совпадают с Loki. Конфиг — `docker/prometheus/prometheus.yml`; после правки
`docker compose restart prometheus`.

## Алерты

Встроенные алерты Grafana (unified alerting), без Alertmanager. Правила, точка отправки и политика - файлы
в `docker/grafana/provisioning/alerting/`; Grafana читает их при старте (деплой перезапускает её, если они
изменились). Правила видны в Grafana: Alerting - Alert rules, папка «Klendo».

**Письма.** Адрес - `ALERT_EMAIL` в `.env` (несколько - через `;`). Отправляет Grafana через тот же SMTP, что и
приложение (`SMTP_HOST`, `SMTP_PORT`, `EMAIL`, `EMAIL_PW`; порт 465 - TLS сразу, как у приложения). Тема каждого письма
начинается с адреса сайта из `DOMAIN`: `[stage.klendo.by] Срочно: API недоступен`, дальше «Внимание» для
`warning` и «Починено» для письма о восстановлении. Локально (`DOMAIN` пуст или localhost) префикс `[local]`.
Политика: письма по одному на название алерта, первое через 30 секунд, добавления в группу не чаще раза в
5 минут, напоминание, пока не починено, раз в 4 часа.

**Telegram.** `ALERT_TELEGRAM_BOT_TOKEN` и `ALERT_TELEGRAM_CHAT_ID` в `.env`: те же тревоги приходят в чат. Нужен отдельный
бот, не бот команды: сломалась почта - письмо о поломке не дойдёт, а сообщение дойдёт. Создать бота в @BotFather,
написать ему любое сообщение, id чата взять из `https://api.telegram.org/bot<токен>/getUpdates`. Точка отправки одна
(`alerts`), entrypoint добавляет в неё получателей из `alerting-receivers/`: только тех, что заданы.

**Ничего не задано** (локально): правила вычисляются и видны, сообщения не уходят. Grafana не стартует с точкой
без получателя, поэтому entrypoint подставляет адрес-заглушку, подменяет политику на «всё в тишине» и выключает SMTP.

**Проверка доставки.** Alerting - Contact points - `alerts` - Test: письмо и сообщение должны прийти. Затем остановить реплику
(`docker compose stop api`): через 1-2 минуты письмо «Срочно: API недоступен», после запуска - «Починено».

Пороги стартовые, уточняются по месяцу реальных данных. «Нет данных» не считается тревогой, кроме правил, где пропажа
серии и есть поломка (`api`, `worker`). Сбой самого запроса молчит; об этом предупреждают правила «Grafana не видит
Prometheus» и «Grafana не видит Loki».

| Алерт | Условие | Важность |
| --- | --- | --- |
| API недоступен | `sum(up{service="api"}) < 1` 1 мин (нет серий - тоже тревога) | critical |
| Реплика api не отвечает | `up == 0` у одной реплики 3 мин | warning |
| Много ошибок 5xx | доля 5xx > 2% за 5 мин при > 0,2 запроса/с, 2 мин | critical |
| Онлайн-запись медленная | p95 слотов и создания записи > 1 с за 10 мин, при > 0,02 запроса/с, 10 мин | warning |
| Приложение подвисает | p99 event loop lag > 0,5 с, 5 мин | warning |
| Пул соединений БД исчерпан | `klendo_db_pool_connections{state="waiting"} > 0` 5 мин | warning |
| Worker недоступен | `up == 0` у `worker` 5 мин (нет серий - тоже тревога) | critical |
| Письма не уходят | доля `failed` > 20% за 15 мин при ≥ 5 отправках, 5 мин | critical |
| Событие потеряно | `increase(klendo_domain_events_lost_total[15m]) > 0` по очереди и типу, 1 мин | critical |
| Крон не отработал | с последнего успешного запуска больше, чем: 5 мин у минутных, 30 мин у раз в 10 минут, 45 мин у раз в 15 минут, 3 ч у почасовых; 2 мин. Суточные не отслеживаются: метрика появляется после первого запуска, а рестарт worker её сбрасывает | warning |
| Redis недоступен | `klendo_redis_available < 1` 5 мин (приложение работает без кэша и лимитов) | warning |
| Postgres: почти все соединения заняты | > 80% от `max_connections` 10 мин | warning |
| Контейнеру не хватает памяти | > 90% `mem_limit` 10 мин (только контейнеры с лимитом; у `api` и `worker` лимита нет) | warning |
| Диск сервера заполняется | свободно от 5% до 15%, 15 мин | warning |
| Диск сервера почти заполнен | свободно < 5%, 5 мин | critical |
| Prometheus не собирает метрики | `up == 0` у любого задания, кроме `app`, 15 мин | warning |
| Grafana не видит Prometheus | запрос к Prometheus не проходит 5 мин | critical |
| Grafana не видит Loki | запрос к Loki не проходит 5 мин | warning |
| Логи не поступают | реплики api живы, а строк `service="api"` в Loki нет 15 мин, 5 мин (Alloy завис) | warning |
| Хостовый nginx: всплеск 5xx | > 10 ответов 5xx (в том числе 502, 504) за 5 мин, 1 мин | critical |
| Хостовый nginx: всплеск 400 и 413 | > 20 ответов 400 или 413 за 5 мин, 1 мин | warning |
| Бэкап не сделан | нет строки `[Backup] completed` 26 ч (проверка раз в 10 минут), см. ниже | critical |
| Бэкап завершился ошибкой | строка `ERROR: [Backup]` за последние 3 часа | critical |

**«Бэкап не сделан» на сервере без бэкапов.** Контейнер `backup` включается только профилем `backup`. Правило
срабатывает, лишь если в Loki есть строки `service="backup"` старше 26 часов, то есть контейнер уже давно работает.
Без профиля (локально, сервер без бэкапов) строк нет, и правило молчит. Первые сутки после включения профиля правило молчит: строк старше 26 часов ещё нет, так что
ложного письма до первого бэкапа не будет.

### Что делать по каждому алерту

Первый шаг - смотреть Grafana (SSH-туннель, `docs/logging.md`) и `docker compose ps` в `/opt/klendo-core`.

- **API недоступен.** `docker compose ps api`, `docker compose logs --tail 100 api`. Контейнер упал: причина в логах,
  затем `docker compose up -d api` (или `bash scripts/deploy/rollout.sh api`). Контейнер жив, цель не отвечает: порт
  метрик 9464 (`/targets` в Prometheus).
- **Реплика api не отвечает.** Логи этой реплики; нет ли рестартов в `docker compose ps`. Остальные обслуживают сайт.
- **Много ошибок 5xx.** «Klendo - API»: панель «Маршруты с 5xx», затем логи `api` с уровнем ERROR. Частые причины:
  база (соединения, пул), Redis, свежий деплой (откат - `docs/deployment.md`).
- **Онлайн-запись медленная.** «Klendo - API»: самые медленные маршруты; пул БД, соединения Postgres, нагрузка на CPU.
- **Приложение подвисает.** CPU и память реплики; тяжёлый маршрут в списке самых медленных; перезапуск реплики снимает
  симптом, но не причину.
- **Пул соединений БД исчерпан.** Медленные запросы и блокировки в «Klendo - инфраструктура»; не слишком ли мал
  `DATABASE_POOL_SIZE` для нагрузки (`docs/deployment.md`).
- **Worker недоступен.** `docker compose logs --tail 100 worker`, `docker compose up -d worker`. Пока он стоит, не уходят
  письма и SMS, не идут напоминания и кроны.
- **Письма не уходят.** Логи `worker` с ERROR по отправке; `SMTP_HOST`, `EMAIL`, `EMAIL_PW` в `.env`; почтовый сервер
  доступен с хоста. Письма остаются в очереди и уйдут повторно, после починки их можно повторить в админке.
- **Событие потеряно.** Строка `domain event lost` в логах `worker`: очередь, тип, `eventId`, `locationId` и причина.
  Событие лежит в таблице `DomainEvent` 30 дней, его задача - в `<queue>.dead-letter`. Повтор автоматический
  (`DomainEventDeadLetters`): при старте приложения и каждый час все задачи из dead-letter очередей подписчиков уходят в
  свою очередь снова. Достаточно исправить причину и задеплоить. Если упадёт опять, задача вернётся в dead-letter, и алерт
  сработает снова. Обработчики идемпотентны. Ручной повтор одного события: `yarn events:replay <eventId> <queue>`.
  Строка `domain event lost for good`: событие уже удалено из `DomainEvent`, повторить его нельзя.
- **Крон не отработал.** Логи `worker` по имени крона из письма; панель «С последнего успешного запуска» в «Klendo - фоновые
  задачи». Чаще всего крон падает с ошибкой или завис `worker`.
- **Redis недоступен.** `docker compose ps redis`, логи; пока Redis стоит, лимиты запросов и кэш не действуют, кроны
  работают без блокировок.
- **Postgres: почти все соединения заняты.** «Klendo - инфраструктура»: соединения по состоянию; сумма пулов реплик и
  `worker` против `max_connections` (`docs/deployment.md`).
- **Контейнеру не хватает памяти.** `docker stats`; растёт ли память без остановки (утечка); `mem_limit` в `compose.yaml`.
- **Диск заполняется / почти заполнен.** `df -h`, `du -sh /var/lib/docker /var/log`, `docker system df`. Том `loki-data`
  и `prometheus-data` ограничены сроком хранения. Хост общий: чужие каталоги и `docker system prune` не трогать.
- **Prometheus не собирает метрики.** `/targets` в Prometheus (`127.0.0.1:9090`): какая цель и какая ошибка; контейнер этой
  цели. `postgres` с ошибкой при `up = 1` - не этот алерт, смотреть `pg_up` (роль `pg_monitor`, раздел «Сервер»).
- **Grafana не видит Prometheus / Loki.** `docker compose ps` и логи `prometheus` или `loki`; `docker compose up -d` этого
  сервиса. Пока Prometheus недоступен, остальные алерты по метрикам не работают.
- **Логи не поступают.** `docker compose logs --tail 50 alloy`, затем `docker compose restart alloy`. Позиции чтения хранит
  том `alloy-data`, дублей не будет.
- **Хостовый nginx: всплеск 5xx.** «Klendo - логи», раздел «Хостовый nginx»: какие коды и с какого домена. 502 и 504 -
  `lb` или `api` не отвечают (`docker compose ps lb api`); 500 - ошибка самого хостового nginx или сайта на нём.
- **Хостовый nginx: всплеск 400 и 413.** Строки `error.log` в том же разделе. 413 - файл больше
  `client_max_body_size` хостового nginx (в `lb` лимит 30 МБ, на хосте он должен быть не меньше); 400 - слишком большие
  заголовки или мусорные запросы (боты). Если это один узел, сеть или бот, достаточно понаблюдать.
- **Бэкап не сделан / завершился ошибкой.** `docker compose logs --tail 50 backup`, затем
  `docker compose run --rm backup now`. Ключ `secrets/backup-gcs.json`, `BACKUP_BUCKET`, место в бакете - `docs/backups.md`.

### Как изменить правило

Правила описывают `docker/grafana/provisioning/alerting/rules.yaml` (запрос - свёртка - порог; несколько запросов - Math).
Порог или период - прямо в файле; Grafana читает файл при старте (`docker compose restart grafana`, деплой делает это
сам). Правка в интерфейсе у провиженных правил запрещена. `$` в правилах пишется как есть (`$C == 0`): Grafana не подставляет туда
переменные окружения и `$$` в `$` не превращает. Метка в тексте - `{{ .Labels.name }}`.

## Сервер

- `ALERT_EMAIL` в `.env` сервера - адрес для писем-алертов, `ALERT_TELEGRAM_BOT_TOKEN` и `ALERT_TELEGRAM_CHAT_ID` - чат для них же. `DOMAIN` и SMTP (`EMAIL`, `EMAIL_PW`) там уже есть.
- `COMPOSE_PROFILES=host-metrics` (через запятую с `backup`, если он включён) запускает `node-exporter` (процессор, память и
  диск сервера) и `cadvisor` (память контейнеров). Без профиля алерты диска и памяти молчат, остальные работают.
  Prometheus находит их через docker socket, поэтому без профиля это не «цель не отвечает». Оба с `mem_limit`
  (64 МБ и 256 МБ); `node-exporter` монтирует `/` хоста только на чтение. На Docker Desktop не запускаются.
- `postgres-exporter` по умолчанию ходит в локальный `postgres`. На сервере задать
  `POSTGRES_EXPORTER_DSN` в `.env` — отдельная роль только для чтения статистики:

  ```sql
  CREATE ROLE monitor LOGIN PASSWORD '...';
  GRANT pg_monitor TO monitor;
  ```

  Без неё панели Postgres пустые, `pg_up = 0`; остальное работает.
- Память `api`, `worker` и инфраструктуры не ограничена, при нехватке памяти на хосте они завершаются первыми
  (`oom_score_adj`); `mem_limit` только у `node-exporter` и `cadvisor`.
- Деплой (`scripts/deploy/deploy.sh`) поднимает `prometheus`, экспортеры (с профилем `host-metrics` - и `node-exporter`
  с `cadvisor`), Loki, Alloy и Grafana и перезапускает те из них, у которых изменился конфиг в `docker/`.
