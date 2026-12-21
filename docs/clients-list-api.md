# Список клиентов: активность, вкладки, импорт (API)

Контракт между crm-core и crm-frontend для пунктов K1-K3 редизайна (`crm-frontend/docs/ux-redesign-plan/06-07-klienty-sotrudniki.md`).
Деньги - десятичные строки с двумя знаками, моменты - UTC ISO, дни - `YYYY-MM-DD`. Во всех ответах обычная обёртка `BaseResponseDto`.

## Read model

`ClientActivity` (1:1 с клиентом) и `ClientSpend` (клиент x валюта) хранят то, что нужно колонкам и вкладкам списка.
Их пишет только `ClientActivitySubscriber` (очередь `clients.activity`) по событиям визитов и заказов, а ночная сверка
(03:00) догоняет клиентов, чья следующая запись уже началась, и бренды, где за сутки удалили или восстановили филиал.
Клиент всегда пересчитывается целиком, повтор события ничего не меняет. Первое заполнение после миграции:
`DATABASE_URL=<url> yarn client-activity:backfill [brandId]`. Клиент без строки в read model показывается как «без визитов».

Правила:

- Визит - `Booking` клиента, `COMPLETED`, не удалён, филиал активен. Траты - как `total` в карточке клиента
  ([client-card-api](./client-card-api.md)): услуги визитов + товары визитов + продажи, возвраты вычтены, валюты отдельно.
- Дни визитов считаются в зоне филиала последнего визита.
- Частота: дни между первым и последним визитом / (визиты - 1), целое; от двух визитов в разные дни.
- «Спит» с дня `последний визит + 2 x частота`, пока визитов один-два - не раньше `+ 60`. «Ушёл» с дня `последний визит + 180`.

## Сегменты

Один SQL CASE на день `today`, проверяется по порядку, первое совпадение:

| Сегмент | Условие |
| --- | --- |
| `NO_VISITS` | нет завершённых визитов |
| `GONE` | нет будущей записи и наступил день «ушёл» |
| `NEW` | клиент не из импорта и первый визит меньше 30 дней назад |
| `SLEEPING` | нет будущей записи и наступил день «спит» |
| `REGULAR` | 3 визита и больше |
| `ONE_TIME` | остальные |

Будущая запись - `PENDING` или `CONFIRMED`, не удалена, начинается позже текущего момента.

## GET /brands/:brandId/clients

Доступ: `client:read`. Новые query-параметры (все необязательные, старые без изменений):

| Параметр | Значение |
| --- | --- |
| `segment` | `ALL`, `NEW`, `REGULAR`, `SLEEPING`, `GONE`, `BIRTHDAYS`, `NO_VISITS`. Вкладки «Разовые» нет: такие клиенты видны в `ALL`. |
| `birthdayWindow` | с `segment=BIRTHDAYS`: `WEEK` (7 дней от `today`) или `MONTH` (30 дней, по умолчанию). 29 февраля в невисокосный год - 28-го. |
| `today` | день активного филиала. Обязателен с `segment`. От него считаются `segment`, `sleepingDays`, `nextBirthday`, `age` и сортировка по дню рождения. Без него - дата UTC. |
| `staffIds` | клиенты с завершённым визитом к любому из мастеров (повторяемый параметр). |
| `acquisitionSources` | как раньше: источники привлечения. |
| `currency` | валюта колонки «Потрачено». Без неё `activity.spend` равен null, а сортировка `spend` ничего не меняет (все значения пустые). |
| `orderBy` | к старым `firstName`, `lastName`, `createdAt` добавлены `visits`, `lastVisitAt`, `nextBookingAt`, `spend`, `birthday`. Пустые значения в конце при любом направлении; `birthday` asc - ближайший день рождения от `today` первым. |

Каждый элемент `items` - прежний `ClientResponseDto` плюс `activity`:

```ts
activity: {
  visitsCount: number;
  lastVisitAt: string | null;
  nextBookingAt: string | null;
  nextBookingId: string | null;
  nextBookingLocationId: string | null;
  lastStaff: { id: string; name: string } | null;  // мастер первой услуги последнего визита
  favouriteStaffId: string | null;                 // мастер с наибольшим числом визитов
  spend: { amount: string; currency: string } | null;
  segment: 'NEW' | 'REGULAR' | 'ONE_TIME' | 'SLEEPING' | 'GONE' | 'NO_VISITS';
  sleepingDays: number | null;                     // дни с последнего визита у SLEEPING и GONE
  nextBirthday: string | null;                     // YYYY-MM-DD, от today включительно
  age: number | null;                              // полных лет на today
}
```

`GET /brands/:brandId/clients/lookup` (окно записи) использует тот же поиск, ответ прежний.

## GET /brands/:brandId/clients/segment-counts

Доступ: `client:read`. Query: `today` (обязателен), `search`, `banned`, `acquisitionSources`, `staffIds`, `currency`.
Счётчики вкладок под теми же фильтрами, одним запросом:

```ts
{ all: number; new: number; regular: number; oneTime: number; sleeping: number; gone: number;
  birthdaysWeek: number; birthdaysMonth: number; noVisits: number }
```

## GET /brands/:brandId/clients/export

Те же фильтры, `segment`, `birthdayWindow`, `today`, `currency` и `orderBy`, что у списка (без `page`, `pageSize`, `phone`).
Новые колонки: «Визиты», «Последний визит», «Последний мастер», «Следующая запись», «Потрачено, <валюта>» (без `currency` колонка пустая и без валюты в заголовке).
Даты - в зоне филиала визита.

## POST /brands/:brandId/clients/import

Ответ дополнен, старые поля на месте:

```ts
{
  successCount: number;          // добавлено клиентов
  existingCount: number;         // телефон уже есть в бренде, строка ничего не добавила
  mergedCount: number;           // повтор телефона внутри файла, слит с первой строкой
  duplicateCount: number;        // deprecated: existingCount + mergedCount
  errorCount: number;            // пропущенные строки, все
  failedRows: Array<{ row: number; reason: ClientImportRowReason }>;  // первые 200
  failedRowsTruncated: boolean;  // пропущено больше 200
}
```

`row` - номер строки на листе (заголовок - строка 1). `reason` - первая проблема строки:

| reason | Текст для пользователя |
| --- | --- |
| `NAME_MISSING` | Нет имени или фамилии |
| `NAME_TOO_LONG` | Имя или фамилия длиннее 100 символов |
| `PHONE_MISSING` | Нет телефона |
| `PHONE_INVALID` | Телефон с ошибкой |
| `EMAIL_INVALID` | Email с ошибкой |
| `BIRTH_DATE_INVALID` | Дата рождения с ошибкой |
| `BIRTH_DATE_IN_FUTURE` | Дата рождения в будущем |
| `GENDER_INVALID` | Пол длиннее 20 символов |
| `DISCOUNT_INVALID` | Скидка должна быть больше 0 и не больше 100% |
| `NOTES_TOO_LONG` | Заметка длиннее 1000 символов |

Тексты - предложение для фронтенда; бэкенд отдаёт только код.

## Аналитика

Показатель `DORMANT_CLIENTS` в `POST /brands/:brandId/clients/analytics` теперь равен вкладке «Спят» на сегодня
(зона отчёта) и не имеет `previousValue`.
