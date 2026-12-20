# Возможности филиала и справочник видов деятельности: API

Дата: 2026-12-17. Продукт: `crm-frontend/docs/verticals-plan/07-vozmozhnosti-filiala.md`. Этап 1 плана
`08-realizaciya.md`.

## 1. Возможности

`Location.features: LocationFeature[]` - что есть в филиале:

| Значение | Что даёт |
| --- | --- |
| `PEOPLE` | Запись к сотрудникам |
| `RESOURCES` | Аренда мест (столы, залы, корты) |
| `GROUPS` | Групповые занятия |

- Правила (`validateFeatures`, `location/rules/location-features.rules.ts`, и `CHECK` в базе): включена хотя бы одна
  из `PEOPLE` и `RESOURCES`; `GROUPS` только вместе с `PEOPLE`. Иначе 400 `LOCATION_FEATURES_INVALID`.
- Набор хранится в порядке enum, без повторов. Это настройка филиала, а не флаг раскатки: ничего не удаляется,
  выключение прячет только входы.
- Создание филиала (`POST /brands/:brandId/locations`, первый филиал в `POST /brands`): `features` необязательно, без
  него - пресет вида деятельности (без вида - `[PEOPLE]`).
- Правка: `PUT /locations/:locationId { features }`, право `location.settings:write`. Смена вида деятельности набор
  не меняет: пресет подставляет форма на глазах у владельца.

### 1.1 Выключение

- Транзакция берёт только строку филиала `FOR UPDATE`. Создание записи держит ту же строку
  `FOR SHARE`, поэтому запись не проскочит между проверкой и выключением.
- Выключение `PEOPLE` или `RESOURCES` при открытых записях, которые ещё не закончились (`PENDING`, `CONFIRMED`,
  `endAt > now`): 409 `LOCATION_FEATURE_IN_USE`, `responseValue: { feature, count }`. Считаются только записи своего
  вида: к людям для `PEOPLE`, на места для `RESOURCES`; запись и к человеку, и на место держит обе возможности.
  Выключение `GROUPS` при будущих занятиях `SCHEDULED` - 409 `LOCATION_FEATURE_IN_USE`, `{ feature: 'GROUPS', count }` -
  число занятий.
- Каждое включение и выключение пишет аудит `LOCATION_FEATURE_ENABLED` / `LOCATION_FEATURE_DISABLED` с
  `payload: { feature }` («Возможность включена / выключена»).

### 1.1a Что даёт `GROUPS`

API занятий: `docs/group-sessions-api.md`.

- Эндпоинты `group-sessions` (создание, правка, отмена, предпросмотр, постоянные участники, лист ожидания) помечены
  `RequiresLocationFeature(GROUPS)`: выключено - 409 `LOCATION_FEATURE_DISABLED`. Окно занятия, места, перенос
  записи и массовые действия работают с уже существующими занятиями и возможности не требуют.
- Групповая услуга (`kind = GROUP`) и ставки занятия в схеме оплаты создаются только с `GROUPS`.
- Публичный каталог не отдаёт групповые услуги филиала без `GROUPS`; публичное расписание занятий пусто.
  `booking-setup.hasGroupSessions` = `GROUPS` и есть активная групповая услуга.
- Ночное задание не создаёт занятия серий филиала без `GROUPS`; включение продолжает с того же места.

### 1.1b Лист ожидания: `waitlistCutoffMinutes`

Настройка записи филиала (`LocationResponseDto`, `CreateLocationDto`, `UpdateLocationDto`, `PUT locations/:locationId`,
`location.settings:write`): за сколько минут до начала занятия лист ожидания перестаёт записывать гостей сам,
свободные места открываются всем. Целое 0..1440, по умолчанию 120. До отсечки свободные места закреплены за листом
(`heldForWaitlist`, `docs/group-sessions-api.md`, раздел 1).

### 1.2 Где фронтенд берёт набор

- `GET /users/me/access`: у каждого скоупа `features`. Скоуп филиала - набор филиала. Скоуп бренда - объединение по
  филиалам бренда, доступным пользователю. Права и возможности приходят одним ответом; смена набора меняет подпись
  доступа на фронтенде.
- `GET /locations/:locationId` (`LocationResponseDto.features`) - для формы филиала.
- Публичные ответы набор пока не отдают: первому публичному потребителю (шаг «Стол», расписание занятий) он придёт
  вместе с ним.

## 2. Справочник видов деятельности

Реестр `BUSINESS_TYPES` (`location/constants/business-types.constants.ts`) - одна запись на вид, порядок записей -
порядок в форме:

| Поле | Зачем |
| --- | --- |
| `code` | `BusinessType`, не меняется |
| `label` | подпись в форме филиала и в аудите |
| `venueLabel` | название места для гостя, `null` - не показывается |
| `features` | пресет возможностей нового филиала |
| `schemaOrgType` | тип schema.org страницы записи |
| `starterCatalog` | стартовые категории и услуги нового бренда; пусто - нет |

- `GET /locations/business-types` → `{ businessTypes: [{ code, label, features }] }`. Данные статичные.
- Публичный профиль филиала (`LocationPublicResponseDto`, страница записи и виджет) отдаёт `venueLabel` и
  `schemaOrgType` вместо `businessType`: публичные страницы реестр не грузят.
- Новые значения `BusinessType`: `DANCE_STUDIO`, `BILLIARDS`, `KARAOKE`, `SAUNA`, `SPORTS_COURTS`, `GAMING_CLUB`,
  `CAR_WASH`. Пресет арендных видов - `[RESOURCES]`, стартового каталога у них нет: первый сотрудник-владелец такого
  филиала не получает услуг.
- Подписи видов в аудите берутся из реестра, в `ru.json` их нет.
