# Термины, ресурсы и почасовая аренда: техпроект

План: `crm-frontend/docs/verticals-plan/01-terminologiya.md`, `02-resursy-i-arenda.md`, `00-obzor.md`.
Опирается на этап 2 (`03-pary-i-gruppy.md`): `Booking.partySize`, `BookingItem.people`, `BookingItem.stage`,
настройка услуги «Несколько, каждому свой мастер». Имена полей этапа 2 сверены с `docs/companies-groups-tech.md`
(`partySize`, `BookingItem.people`/`clientShare`/`stage`, `Service.maxPartySize`, `seatPricing`). Этап 2 выходит раньше и меняет `executionMode` на этапы визита, поэтому перед реализацией этот документ
сверяется с его техпроектом: ссылки на строки кода (`slot-engine`, `booking-reschedule`, состав записи) и правило
«этап начинается после самой длинной строки» - длина строки там считается без обрезанной уборки.

Дата: 2026-12-15. Статус: сделано (этап 2 вертикалей, 2026-12-18). Ниже проект как он был; чем код от него
отличается - в разделе «Как сделано».

## Как сделано

Отличия кода от проекта:

- **Действующие смены** - не `StaffService.effectiveShifts`, а `StaffScheduleService.effectiveShifts` в том же модуле
  `staff` (там же `previewWorkShifts` и `listPeopleShifts`). Правило `resolveWorkShifts` строит только смены
  исполнителей; часы филиала на даты считает `location/hours/rules` (`locationHoursOn`, `hoursByDate`).
- **`WorkShift` без `source`**: потребителям не нужно знать, своя это смена или часы филиала.
- **Часы филиала** читает и пишет `LocationHoursService` (`location/hours`), а не `LocationService.workingHours`. У
  часов свой кэш `LOCATION_HOURS`; закрытые даты - `LocationHoursService.closedDates`.
- **«Филиал принимает запись»** - `LocationOpennessService` в `booking-channels`, а не `LocationReadinessService` в
  `OccupancyModule`: правило читает смены, услуги, часы и будущие занятия (`GroupSessionOccupancyService`). «Филиал
  работает» - одно правило `hasWork` (`booking-channels/rules/location-open.ts`) и для публикации, и для экрана
  запуска: тот берёт блокер публикации, «есть часы» и «есть занятия» у `LocationOpennessService.launchFacts`.
- **Обрезка уборки** концом смены - в `CalendarFacade.lineEnds` (по сменам исполнителя), правило `lineInterval` -
  в `calendar/rules`, а не в `bookings/rules`.
- **Cron «график заканчивается»** оставил свой запрос к `staff` с фильтром людей (`StaffScope.PEOPLE`) и не перешёл на
  `endingSchedules`.
- **`CreateStaffDto.kind` обязателен**, значения по умолчанию нет: список людей и список ресурсов - разные экраны.
  Несколько людей сразу (`count > 1`) - 400 `STAFF_PERSON_COUNT`.

## 0. Коротко

- **Ресурс** (стол, корт, сауна, бокс) - это `Staff` с `kind = RESOURCE`. Движок слотов, блокировки, календарь,
  уровни цены и подбор «любого» работают без второго пути.
- **Люди по умолчанию.** Чтения «про людей» (зарплата, продавцы, рассылки, отчёты, приглашения) берут только
  `PERSON` через один фильтр в `StaffService` и снимок `BookingItem.staffKind` в SQL-отчётах.
- **Часы филиала**: обычная неделя (`LocationHoursDay`) и особые часы на даты (`LocationHoursOverride`, без дней -
  закрыто). Решение владельца 2026-12-16 вместо версий часов и отдельных закрытий. Ресурс работает в часы филиала без своих
  смен. Все потребители смен читают одну функцию «действующие смены» (`WorkShift`).
- **Почасовая услуга** (`Service.durationMode = RANGE`): цена часа, длительность от-до с шагом, цена строки
  считается по отрезкам времени, а не по минуте начала.
- **Гости с доплатой** у ресурса: «до 8 гостей, 4 включено, +15,00 BYN за каждого».
- **Термины**: словарь форм слова на бэкенде, `personTerm` и `resourceTerm` у филиала.
- Основа под ночные часы: границы в минутах от полуночи даты до 2880, цена по моментам UTC, без «сутки = 1440» в
  новом коде (раздел 10).

## 1. Словарь терминов

### 1.1 Слова проекта

| Термин | Что значит | В коде |
| --- | --- | --- |
| Исполнитель | тот, кто занят строкой записи: человек или ресурс | `Staff` |
| Человек | исполнитель с зарплатой, входом и графиком | `StaffKind.PERSON` |
| Ресурс | стол, корт, сауна, бокс; без зарплаты, входа и отзывов | `StaffKind.RESOURCE` |
| Вид исполнителей услуги | кто делает услугу: люди или ресурсы, не смешиваются | `Service.performerKind` |
| Часы филиала | обычная неделя: когда работают ресурсы | `LocationHoursDay` |
| Особые часы | своя неделя на даты «с … по …», конец необязателен; без дней - закрыто | `LocationHoursOverride`, `LocationHoursOverrideDay` |
| Закрытие | особые часы без рабочих дней: филиал закрыт для всех | `LocationHoursOverride` без дней |
| Своя смена ресурса | часы ресурса на одну дату вместо часов филиала | `StaffShift` ресурса |
| Действующая смена | смена исполнителя на дату после всех правил | `WorkShift` |
| Почасовая услуга | цена часа, длительность выбирает гость | `DurationMode.RANGE` |
| Отрезок | часть строки между границами правил цены | `PriceSegment` (движок) |
| Гости на ресурсе | сколько человек на одной строке | `BookingItem.people` (этап 2) |
| Слово | как называть людей и ресурсы клиенту | `PersonTerm`, `ResourceTerm` |

В тексте для людей: кабинет говорит «сотрудник» во внутреннем функционале, «ресурсы» - в общих местах (вкладка в
смешанном филиале), а где вид известен, берёт слово из словаря («Столы», «Добавить стол»). Клиент всегда видит слово
из словаря.

### 1.2 Формы слова

Словарь живёт в `crm-core` (`location/terms/term-forms.constants.ts`), одна запись на значение enum. Формы со
строчной буквы, заглавную ставит текст.

| Поле | Падеж | Пример фразы |
| --- | --- | --- |
| `nom` | именительный ед. | «Стол: Стол 3», «Мастер: Анна» |
| `acc` | винительный ед. | «Выберите стол», «Добавить мастера» |
| `gen` | родительный ед. | «2 стола» (счёт 2-4) |
| `plural` | именительный мн. | «Наши столы», вкладка «Столы» |
| `accPlural` | винительный мн. | «Подобрать мастеров», «Подобрать столы» |
| `pluralGen` | родительный мн. | «5 столов», «Показывать выбор столов» |
| `gender` | `m`, `f`, `n` | род для готовых фраз |
| `any` | готовая фраза | «Любой стол», «Любая комната», «Любое поле» |
| `noFree` | готовая фраза | «Нет свободного стола», «Нет свободной комнаты» |

Люди (одушевлённые, `acc = gen`, `accPlural = pluralGen`):

| Значение | nom | acc | gen | plural | accPlural | pluralGen | род | any | noFree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `MASTER` | мастер | мастера | мастера | мастера | мастеров | мастеров | m | Любой мастер | Нет свободного мастера |
| `BARBER` | барбер | барбера | барбера | барберы | барберов | барберов | m | Любой барбер | Нет свободного барбера |
| `SPECIALIST` | специалист | специалиста | специалиста | специалисты | специалистов | специалистов | m | Любой специалист | Нет свободного специалиста |
| `TRAINER` | тренер | тренера | тренера | тренеры | тренеров | тренеров | m | Любой тренер | Нет свободного тренера |
| `INSTRUCTOR` | инструктор | инструктора | инструктора | инструкторы | инструкторов | инструкторов | m | Любой инструктор | Нет свободного инструктора |
| `TEACHER` | преподаватель | преподавателя | преподавателя | преподаватели | преподавателей | преподавателей | m | Любой преподаватель | Нет свободного преподавателя |
| `DOCTOR` | врач | врача | врача | врачи | врачей | врачей | m | Любой врач | Нет свободного врача |
| `PHOTOGRAPHER` | фотограф | фотографа | фотографа | фотографы | фотографов | фотографов | m | Любой фотограф | Нет свободного фотографа |

Ресурсы (неодушевлённые, `accPlural = plural`; у мужского и среднего рода `acc = nom`):

| Значение | nom | acc | gen | plural | accPlural | pluralGen | род | any | noFree |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `CABINET` | кабинет | кабинет | кабинета | кабинеты | кабинеты | кабинетов | m | Любой кабинет | Нет свободного кабинета |
| `TABLE` | стол | стол | стола | столы | столы | столов | m | Любой стол | Нет свободного стола |
| `ROOM` | комната | комнату | комнаты | комнаты | комнаты | комнат | f | Любая комната | Нет свободной комнаты |
| `HALL` | зал | зал | зала | залы | залы | залов | m | Любой зал | Нет свободного зала |
| `CABIN` | кабина | кабину | кабины | кабины | кабины | кабин | f | Любая кабина | Нет свободной кабины |
| `COURT` | корт | корт | корта | корты | корты | кортов | m | Любой корт | Нет свободного корта |
| `FIELD` | поле | поле | поля | поля | поля | полей | n | Любое поле | Нет свободного поля |
| `LANE` | дорожка | дорожку | дорожки | дорожки | дорожки | дорожек | f | Любая дорожка | Нет свободной дорожки |
| `BOX` | бокс | бокс | бокса | боксы | боксы | боксов | m | Любой бокс | Нет свободного бокса |
| `POST` | пост | пост | поста | посты | посты | постов | m | Любой пост | Нет свободного поста |
| `SAUNA` | сауна | сауну | сауны | сауны | сауны | саун | f | Любая сауна | Нет свободной сауны |
| `SEAT` | место | место | места | места | места | мест | n | Любое место | Нет свободного места |

- Род `n` добавлен к плану 01 (там были только `m` и `f`): «поле», «место».
- Счёт: если `n % 100` от 11 до 14 - `pluralGen`; иначе `n % 10 = 1` - `nom`, `n % 10` от 2 до 4 - `gen`,
  остальное - `pluralGen` («111 столов», «112 столов», «121 стол»). Фраза «нет свободных» на экранах берётся только
  из `noFree` («Нет свободного стола»), своей склейки во фронтах нет. Один помощник
  `pluralizeTerm(count, forms)` в бэкенде и та же функция в обоих фронтах (`shared/lib`), формы приходят из API.
- Тест словаря проверяет, что у каждого значения заполнены все поля, `any` и `noFree` согласованы с `gender`, и
  снимок фраз «Выберите {acc}», «Наши {plural}», «2 {gen}», «5 {pluralGen}», «111/112 {…}», «Подобрать {accPlural}» для всех 20 слов.
- Новое слово - одна строка в константах и строка в тесте.

### 1.3 Слово по типу бизнеса

| `BusinessType` | `personTerm` | `resourceTerm` |
| --- | --- | --- |
| `HAIR_SALON`, `NAIL_SALON`, `BEAUTY_SALON`, `BROWS_LASHES`, `TATTOO_PIERCING`, `PET_GROOMING` | `MASTER` | `CABINET` |
| `BARBERSHOP` | `BARBER` | `CABINET` |
| `SPA`, `MASSAGE`, `COSMETOLOGY` | `SPECIALIST` | `CABINET` |
| `MEDICAL_CLINIC` | `DOCTOR` | `CABINET` |
| `FITNESS`, `YOGA_STUDIO`, `DANCE_STUDIO` | `TRAINER` | `HALL` |
| `EDUCATION` | `TEACHER` | `CABINET` |
| `PHOTO_STUDIO` | `PHOTOGRAPHER` | `HALL` |
| `AUTO_SERVICE` | `MASTER` | `POST` |
| `BILLIARDS` | `TRAINER` | `TABLE` |
| `KARAOKE` | `MASTER` | `ROOM` |
| `SAUNA` | `MASTER` | `SAUNA` |
| `SPORTS_COURTS` | `TRAINER` | `COURT` |
| `GAMING_CLUB` | `MASTER` | `SEAT` |
| `CAR_WASH` | `MASTER` | `BOX` |
| `null` (тип не задан) | `MASTER` | `CABINET` |

- Новые значения `BusinessType`: `BILLIARDS`, `KARAOKE`, `SAUNA`, `SPORTS_COURTS`, `GAMING_CLUB`, `CAR_WASH`,
  `DANCE_STUDIO`.
- Слово людей у арендных типов (в плане 01 там «-») нужно на случай, когда клуб заведёт человека с онлайн-записью
  (тренер на корте, банщик); до этого гость его не видит. Поле «Людей» в
  кабинете видно, только когда в филиале есть человек с онлайн-записью.
- **Арендного типа как правила нет** (план 07, раздел 5). Таблица выше - начальное заполнение поля `terms`
  справочника `BUSINESS_TYPES`, а не отдельная константа. Вид деятельности задаёт только пресет возможностей,
  слова, стартовый каталог и SEO. Меню «{plural}», шаги «Добавьте {plural}» и «Часы работы» в запуске, часы в
  настройках решает возможность `RESOURCES` филиала; поведение записи - вид исполнителей услуги.

## 2. Модель данных

```prisma
enum StaffKind    { PERSON RESOURCE }
enum DurationMode { FIXED RANGE }
enum PersonTerm   { MASTER BARBER SPECIALIST TRAINER INSTRUCTOR TEACHER DOCTOR PHOTOGRAPHER }
enum ResourceTerm { CABINET TABLE ROOM HALL CABIN COURT FIELD LANE BOX POST SAUNA SEAT }

model Staff {
  kind StaffKind                                // без значения по умолчанию, не меняется
  @@unique([id, kind])                          // цель составного внешнего ключа BookingItem
  @@index([locationId, kind, status])
}

model Service {
  performerKind       StaffKind                 // без значения по умолчанию; не меняется после создания
  durationMode        DurationMode              // без значения по умолчанию; не меняется после создания
  @@unique([id, performerKind])                 // цель составного внешнего ключа StaffService
  durationMinMinutes  Int?         @db.SmallInt      // RANGE: от, кратно 5
  durationMaxMinutes  Int?         @db.SmallInt      // RANGE: до, не больше 1440
  durationStepMinutes Int?         @db.SmallInt      // RANGE: шаг: 15, 30 или 60
  // durationMinutes у RANGE - длительность по умолчанию, лежит на сетке от-до-шаг
  // price у RANGE - цена часа
  peopleMax           Int?         @db.SmallInt      // ресурс: гостей на одном ресурсе; null - один гость
  peopleIncluded      Int?         @db.SmallInt      // входит в цену; null - все до peopleMax
  extraPersonPrice    Decimal?     @db.Decimal(10, 2) // обязательна при peopleIncluded < peopleMax;
                                                    // RANGE - за гостя в час, FIXED - за гостя
}

model StaffService {
  kind    StaffKind                             // вид исполнителя и услуги, один на обе стороны
  staff   Staff   @relation(fields: [staffId, kind], references: [id, kind], onUpdate: Restrict, onDelete: Cascade)
  service Service @relation(fields: [serviceId, kind], references: [id, performerKind], onUpdate: Restrict, onDelete: Cascade)
}

model BookingItem {
  staffKind StaffKind                           // снимок вида исполнителя из той же строки Staff; вид не меняется
  // serviceDuration теперь выбранная длительность строки без перерыва (у FIXED - каталожная)
  // перерыв не хранится: endAt считает правило lineInterval (5.1) при каждом создании и переносе
  @@index([locationId, staffKind, startAt])
}

model Location {
  personTerm   PersonTerm?                      // null - по типу бизнеса
  resourceTerm ResourceTerm?                    // null - по типу бизнеса
}

model LocationHoursDay {                       // обычная неделя; нет строки дня - закрыто
  locationId  String
  weekday     Int      @db.SmallInt            // 1 - понедельник, 7 - воскресенье (ISO)
  openMinute  Int      @db.SmallInt            // минуты от полуночи, 0..1439
  closeMinute Int      @db.SmallInt            // openMinute < closeMinute <= 1440; позже до openMinute + 1440
  location    Location @relation(fields: [locationId], references: [id], onDelete: Cascade)
  @@id([locationId, weekday])
}

model LocationHoursOverride {                  // особые часы на даты
  id         String    @id @default(uuid())
  locationId String
  dateFrom   DateTime  @db.Date
  dateTo     DateTime? @db.Date                // включительно; пусто - бессрочно («новые часы с 12 января»)
  label      String?   @db.VarChar(120)        // «Новый год», «Зимние часы»
  createdAt  DateTime  @default(now())
  location   Location  @relation(fields: [locationId], references: [id], onDelete: Cascade)
  days       LocationHoursOverrideDay[]        // нет строки дня - в этот день закрыто; без дней - закрыто всё время
  @@index([locationId, dateFrom])
}

model LocationHoursOverrideDay {
  overrideId  String
  weekday     Int      @db.SmallInt
  openMinute  Int      @db.SmallInt
  closeMinute Int      @db.SmallInt
  override    LocationHoursOverride @relation(fields: [overrideId], references: [id], onDelete: Cascade)
  @@id([overrideId, weekday])
}
// Особые часы могут пересекаться: на дату действует одно правило выбора (4.1), ошибки пересечения нет.

model PriceRule {
  minDurationMinutes Int? @db.SmallInt         // только акции: строка не короче N минут
}

model BookingPage   { showResources Boolean @default(false) }
model BookingWidget { showResources Boolean @default(false) }
```

Проверки на уровне базы (raw SQL в миграции, как у `PriceRule`):

- `Service`: `durationMode = 'FIXED'` - поля `durationMin/Max/Step` пустые; `RANGE` - все три заданы,
  `min <= durationMinutes <= max`, `(durationMinutes - min) % step = 0`, `(max - min) % step = 0`.
- `Service`: `peopleIncluded <= peopleMax`, `extraPersonPrice >= 0`, поля гостей только при
  `performerKind = 'RESOURCE'`.
- `LocationHoursDay`, `LocationHoursOverrideDay`: `weekday BETWEEN 1 AND 7`, `0 <= openMinute < closeMinute <= 1440`.
  Ограничение на 1440 снимается миграцией этапа ночных часов.
- `LocationHoursOverride`: `dateTo IS NULL OR dateFrom <= dateTo`; не больше 50 будущих и текущих на филиал (сервис).
- `Service`: `durationMaxMinutes <= 1440`, `durationStepMinutes IN (15, 30, 60)`, `durationMinMinutes % 5 = 0`.
- `PriceRule`: `minDurationMinutes` только у `kind = 'PROMOTION'`, больше 0.
- `Staff`: `kind = 'PERSON' OR (userId IS NULL AND phone IS NULL AND email IS NULL AND roleTitle IS NULL AND
  employmentType IS NULL AND taxId IS NULL AND employeeNumber IS NULL AND payoutMethod IS NULL AND
  payoutNote IS NULL)`. Все чтения по `userId` (`isMaster`, получатели уведомлений, `accessProfilesForUser`,
  `findLinkedUserIds`) верны по построению, без фильтра вида.
- `StaffService (staffId, kind) → Staff (id, kind)` и `StaffService (serviceId, kind) → Service (id,
  performerKind)`, `ON UPDATE RESTRICT`, `ON DELETE CASCADE` (как сейчас): исполнитель услуги всегда того же вида,
  что услуга. Гонки «сменили вид, пока назначали» нет: вид не меняется, а назначение другого вида отвергает база.
- `BookingItem.staffKind` пишется из той же строки `Staff`, которую запись уже читает, а вид исполнителя не
  меняется (триггер ниже). Поэтому составной ключ на самой большой таблице не нужен; расхождение ловит e2e-тест
  инвариантов (раздел 9).
- `Staff.kind`, `Service.performerKind`, `Service.durationMode` не меняются после вставки (триггеры
  `BEFORE UPDATE`). Так у `price`, цен уровней, личных цен и плановых изменений цены всегда одна единица: «за визит»
  или «за час». Другой режим или вид - новая услуга.

Миграция данных. `scripts/deploy/deploy.sh:32-34` применяет миграции, пока старое приложение ещё отвечает, поэтому
схема меняется в два выпуска (расширение, затем сжатие):

1. **Выпуск N (расширение).** Новые колонки добавляются со значениями по умолчанию (`PERSON`, `FIXED`), старые
   `StaffShift.startTime/endTime` остаются рядом с новыми минутами. Старое приложение продолжает вставлять строки.
   - `StaffShift`: `startMinute = extract(hour) * 60 + extract(minute)` от `startTime`; `endMinute` так же, а `00:00`
     и `23:59` у конца дают 1440 (сегодня `23:59` - обходной способ записать «до конца дня»). Новый код пишет обе
     пары колонок.
   - `BookingItem.staffKind` заполняется пачками по 5000 строк отдельным скриптом, не одним `UPDATE`.
   - Индекс `BookingItem (locationId, staffKind, startAt)` - `CREATE INDEX CONCURRENTLY` единственной командой в
     своей миграции: Prisma отправляет файл одним скриптом, и в транзакции такая команда падает. Прецедента в
     `src/database/migrations` нет, он описывается в README миграций.
2. **Выпуск N+1 (сжатие).** Значения по умолчанию снимаются (тип создания Prisma требует поле, забытая вставка не
   скомпилируется), `@db.Time`-колонки смен удаляются, ставятся триггеры и CHECK-и.
3. **Порядок выката фронтов.** Кабинет первым начинает слать `kind: PERSON` в `POST /staff`: старый бэкенд его
   отбросит (`ValidationPipe` с `whitelist` без `forbidNonWhitelisted`, `main.ts:40`). Затем бэкенд N, затем виджет
   и страница записи, затем N+1.
4. Тест миграции на копии стенда: число строк, сумма длительностей смен до и после, смены с концом `00:00` и `23:59`.

После N+1 старых веток нет.

### 2.1 Почему так

- **Вид на услуге, а не по исполнителям.** Слово шага, переключатель «Давать выбрать {acc}», поля гостей и
  проверка назначения известны до загрузки исполнителей. Инвариант держит база (`StaffService.kind` с двумя
  составными ключами), код только переводит нарушение в 409 `SERVICE_PERFORMER_KIND_MISMATCH` заранее, без
  блокировок чужих строк.
- **Снимок `BookingItem.staffKind`.** SQL-отчёты группируют по `bi."staffId"` и не присоединяют `Staff` (правило
  владения доменами). Вид исполнителя не меняется (триггер), поэтому снимок не устаревает.
  Фильтр людей в отчёте - одно условие без чужой таблицы, из одного помощника (раздел 3.2).
- **Режим длительности не меняется.** Иначе плановое изменение «55,00 с 1 января», заданное за визит, стало бы
  ценой часа, а пересчёт старой записи прочитал бы цену визита как цену часа.
- **Минуты, а не `@db.Time`.** `00:00` как «до конца дня» - особый случай, который каждый потребитель читает
  по-своему (сейчас слоты, календарь, карта цен и зарплата расходятся). `closeMinute = 1440` однозначен, а для ночи
  станет `openMinute + N`.
- **Закрытие диапазоном.** «Отпуск клуба 1-7 января» - одна строка, а не семь.

## 3. Ресурс: вид исполнителя и фильтр людей

### 3.1 Создание и правка

- `CreateStaffDto.kind?: StaffKind` (по умолчанию `PERSON`). В `UpdateStaffDto` поля нет: вид не меняется.
- У ресурса запрещены `phone`, `email`, `employmentType`, `taxId`, `employeeNumber`, `payoutMethod`, `payoutNote`,
  `roleTitle`: 400 `STAFF_RESOURCE_FIELDS`. Остаются `name`, `description` («8 футов, у окна»), `avatarFileId`,
  `serviceIds`, `priceLevelId`, `onlineBooking`, `status`.
- `serviceIds` ресурса - только услуги с `performerKind = RESOURCE`, у человека - только `PERSON`: 409
  `SERVICE_PERFORMER_KIND_MISMATCH`. То же правило при назначении исполнителей из формы услуги.
- **Услуги нового ресурса по умолчанию** (если `serviceIds` не передан): как у последнего активного ресурса с тем
  же названием без номера («Пул 4» берёт услуги «Пул 3»), иначе как у последнего созданного ресурса, а первый ресурс
  филиала получает все активные услуги с `performerKind = RESOURCE`. Иначе пул-стол получил бы «Русский бильярд», и
  каждая запись на него требовала бы выбора услуги.
- **Создание нескольких ресурсов за раз.** `CreateStaffDto.count?: 1..50` только у ресурса: «Пул» и 6 создают «Пул 4» ... «Пул 9»,
  номера продолжают занятые. Одна транзакция, один аудит на каждый ресурс. Новая услуга с `performerKind = RESOURCE`, созданная без исполнителей, получает все активные ресурсы:
  `ServiceWriteService` вызывает `StaffService.assignAllResources(serviceId, tx)` в транзакции создания услуги.
  Строки `StaffService` пишет только их владелец. После коммита сбрасываются `staffDirectory` и `pricing`.
- Ресурсу нельзя выдать вход: `AccessManagementFacade` при приглашении на `staffId` ресурса - 409
  `STAFF_RESOURCE_NO_ACCESS`. Проверка в `StaffService.resolveInvitationProfile` и `bindAccessProfile`; база
  держит то же правило CHECK-ом.
- **Тариф** (решено 2026-12-17, для всех брендов). Место занимает активный `Staff` с хотя бы одной строкой
  `StaffService`, любого вида: `countActiveSeats` получает условие `staffServices: { some: {} }`, статус услуги не
  учитывается. Карточка без услуг (администратор, владелец, бухгалтер) места не занимает. `assertSeatAvailable`
  вызывается там, где у карточки появляется первая услуга: создание с услугами, замена услуг сотрудника, исполнители
  в форме услуги (по каждой карточке, у которой услуг не было), восстановление карточки с услугами. Все отвечают
  `PLAN_STAFF_LIMIT_REACHED`. Снятие последней услуги освобождает место. `StaffStatusImpact` и подсчёт для писем и
  заявок берут то же условие.
- Деактивация, удаление, восстановление работают как у людей. `StaffStatusImpact` считает ресурс с услугами в местах тарифа.
- `Service.performerKind` задаётся при создании и не меняется: «Пул» у людей и «Пул» у столов - разные услуги.
  Поле в `UpdateServiceDto` - 400 `SERVICE_PERFORMER_KIND_LOCKED`. Блокировок и правил в «Lock order» не нужно.
- Назначение услуг (`service-prices.service.ts:203-212` → `staff.service.ts:751 setServiceSetup`) проверяет вид
  услуг заранее ради понятной ошибки, а гонку закрывает внешний ключ: нарушение FK переводится в тот же 409.

### 3.2 Один фильтр в `StaffService`

Сейчас `status: ACTIVE` повторён в каждом запросе (около 20 мест). Вводим один помощник и один параметр:

```ts
// staff/enums/staff-scope.enum.ts
enum StaffScope { PEOPLE = 'PEOPLE', RESOURCES = 'RESOURCES', PERFORMERS = 'PERFORMERS' }

// staff/rules/staff-scope.rules.ts
function staffScopeWhere(scope: StaffScope): Prisma.StaffWhereInput
```

Каждый публичный метод `StaffService` попадает ровно в одну группу. Спек `staff-scope.spec.ts` перечисляет
публичные методы класса и падает, если метод не отнесён к группе: новый метод не пройдёт незамеченным.

- **«Про людей», `PEOPLE` внутри, параметра нет:** `countActiveSeats`, `countActiveSeatsByBrands`,
  `resolveForProductSale`, `matchActiveByNames`, `findActiveProfile`, `endingSchedules`, `listScheduleFlags`,
  `namesInLocations` (фильтр рассылок), `listPeopleShifts` (зарплата, раздел 4.2).
- **По `userId`, вид не нужен** (CHECK раздела 2 гарантирует, что у ресурса `userId` пуст): `accessProfilesForUser`,
  `resolveOwnProfile`, `resolveInvitationProfile`, `bindAccessProfile`, `releaseAccessProfile`,
  `findLinkedUserIds`, `createInitialOwner`.
- **Смешанные потребители, `scope` обязателен, значения по умолчанию нет:** `listInLocation`, `search`,
  `exportPage`, `getStatusCounts`, `setupFacts`, `countByPriceLevel`. Компилятор не даст забыть.
- **По id, вид в ответе:** `findById`, `findWithServiceCount`, `findWithServiceCountInLocation`, `namesByIds`
  (подписи), `listActiveAssignments`. Вызывающий видит `kind` и решает сам.
- **Запись по id, вид проверяется по строке:** `create`, `update`, `changeStatus`, `delete`, `setServiceSetup`,
  `assignAllResources`, `listServicePriceRows`, `listPersonalPriceRows`, `readServicePrices`, `setServicePrices`,
  `setPricesForService`, `resetPriceLevel`, `getShifts`, `replaceShifts`, `replaceStaffShifts` (последний отвергает
  ресурсы, раздел 8.1).
- **Запись и движок, `PERFORMERS`:** `listActiveWithServices`, `listOnlineWithServices`, `resolveStaffForService`,
  `resolveStaffingForServices`, `servicesPerformableBy`, `listPricingProfiles`, `effectiveShifts`.
- Прямые чтения `prisma.staff` вне `StaffService`: `staff-schedule-ending.cron.ts:37` переходит на
  `endingSchedules`. `access.service.ts:383` (`isMaster`) и `staff-notice-reader.service.ts:51` остаются как есть:
  они читают по `userId`, ресурс туда не попадёт. Вызов `StaffService` из Access дал бы цикл модулей (Staff
  импортирует Access).

**SQL-отчёты.** Один помощник `bookingItemKindSql(alias, kind)` в `bookings/aggregates/rules` для сырого SQL и
`staffKind` в `where` для чтений через ORM (`booking-price-analytics.service.ts`, `staff-booking-history.service.ts`,
`booking-occupancy.service.ts`). Проверяет это один табличный e2e «ресурс невидим» (раздел 9); сканер исходников не
нужен: он не видит ORM и SQL из чужого файла.

**HTTP.** `GET /staff`, `/staff/directory`, `/staff/status-counts`, `/staff/export` требуют `kind` (400 без него).
Выбор продавца, сотрудника в зарплате и в рассылках во фронтах не покажет столы случайно.

### 3.3 Решение по модулям

| Модуль | Ресурс | Как |
| --- | --- | --- |
| Тариф, места сотрудников | считается, как человек, если есть услуги | `countActiveSeats*` без фильтра по виду, с условием на услуги |
| Доступ, приглашение, «Мои записи» | нет | методы доступа читают по `userId`, у ресурса он пуст (CHECK); привязка ресурса - 409 `STAFF_RESOURCE_NO_ACCESS` |
| Зарплата: расчёт периода | нет строки | `payroll-calculation.service.ts:61` - `listInLocation(PEOPLE)` |
| Зарплата: начисления по визиту | нет | схему оплаты ресурсу создать нельзя (409 `STAFF_RESOURCE_NO_PAYROLL`), без схемы ничего не начисляется; отдельный пропуск в синхронизации не нужен |
| Зарплата: начисление вручную | нет | `staff-earnings.service.ts:58` `createManual` - тот же 409 |
| Почасовая оплата по сменам | нет | `materializeHourly` читает сырые смены людей через `listPeopleShifts` |
| Продавец товаров, сертификатов, абонементов | нет | `resolveForProductSale` - `PEOPLE` |
| Продавец строки визита в заказе | нет | `order-booking-sync.service.ts:389` пишет `sellerStaffId = null` для строк `staffKind = RESOURCE`. Аналитика цен по продавцу (`order-price-analytics.service.ts:133,171`) их не покажет по столам - это верно: стол не продавец; цены по столам видны в аналитике ресурсов (8.7) |
| Рассылки: фильтр «Сотрудник» | нет в списке | `namesInLocations` - `PEOPLE`; аудитория по помощнику вида |
| Рассылки: `{staff}` и ссылка повтора | пустая, без мастера в ссылке | `client-visit-read.service.ts:36-70` `repeatOccasions` и путь `withVisitNames` (`mailing-scenario-pass.service.ts:119,146-156`) берут первую строку человека, иначе пусто; `mailing-test.service.ts:90` берёт пример среди людей; шаблоны переживают пустое значение (`mailing-campaign-sender.service.ts:85`) |
| SMS записи: `{staff}` | только люди | `sms-compose.rules.ts:20` склеивает имена строк людей; у записи только на ресурс значение пустое, шаблон SMS по умолчанию его не содержит |
| Последний мастер клиента (список клиентов, экспорт) | нет | `client-booking-stats.service.ts:49-58,88-89` `lastStaffId` берётся отдельным запросом по строкам: последняя завершённая строка человека по `startAt`, а не строка 0 последней записи. Иначе визит только на стол дал бы пустого мастера вместо прошлого; `ClientActivity` пересчитывается сверкой |
| Мастера клиента в карточке | нет | `client-booking-stats.service.ts:268` `topStaff` - помощник вида |
| Загрузка филиала (дашборд, неделя, занятость) | по видам | `OccupancyModule` принимает `scope`: дашборд показывает «Загрузку» людей и, если есть ресурсы, «Загрузку {pluralGen}» отдельно; 12 столов не смешиваются с мастерами |
| Акции «только у сотрудников» | **да** | `PriceRuleStaff` с ресурсом разрешён: «скидка на стол 3»; выбор в форме акции - `listInLocation(PERFORMERS)` с группировкой по виду |
| Уровни цены | да | «Пул VIP» на уровне «VIP»: ресурс как исполнитель в прайсе |
| Личные цены | нет | по плану 02: цена ресурса - цена услуги или уровня; `setServicePrices` с личной ценой у ресурса - 400 `STAFF_RESOURCE_FIELDS` |
| Отзывы | не связываются | `reviews.service.ts:114` строит `ReviewStaff` только из строк `staffKind = PERSON`; отзыв о визите остаётся |
| Публичные отзывы по исполнителю | нет | отзыв привязывается только к людям (`reviewedStaff`, импорт по именам людей), на `staffId` ресурса список пуст |
| Любимый мастер в карточке клиента | нет | `client-booking-stats.service.ts:116` - `AND bi."staffKind" = 'PERSON'` |
| Фильтр клиентов «Обслуживал» | нет | `clientIdsServedBySql` - то же условие |
| Аналитика сотрудников, экспорт | нет | `staffPerformance`, `countByStaff`, `serviceRevenueByStaff`, новые клиенты по сотруднику, `booking-history-read` - условие `PERSON`; имена - `listInLocation(PEOPLE)` |
| Аналитика ресурсов | **новая** | раздел 8.7: загрузка из `OccupancyModule` с `RESOURCES` и выручка |
| Тексты всей записи (письмо, просьба об отзыве) | смешанная запись | подпись строки берётся по её виду: «Мастер: Анна», «Сауна: Сауна 1»; просьба об отзыве называет только людей |
| Подбор «любого» (`booking-staff-load`) | да | без изменений: ресурсы подбираются среди ресурсов услуги |
| Уведомления сотрудникам | нет | получателей по `userId` у ресурса нет; «график заканчивается» берёт `PEOPLE` |
| Онбординг «Запуск салона» | шаг для арендных | раздел 3.4 |
| Напоминание «график заканчивается» | нет | `endingSchedules`, cron и `listScheduleFlags` - `PEOPLE` |
| Календарь | колонки | `calendar-view-builder` - `PERFORMERS`, у колонки `kind` |
| Самозапись «кто записал» (`createdByStaffId`) | нет | записывает только человек с входом |
| Аудит | да | `STAFF_CREATED` и остальные с полем `kind` в `STAFF_AUDIT_FIELDS` |

### 3.4 Запуск филиала

`StaffService.setupFacts(locationId)` отдаёт факты по видам:

```ts
interface StaffSetupFacts {
  people:    { count; withServices; withPhoto; lastShiftDate: string | null };
  resources: { count; withServices };
}
```

- `isLaunchReady`: есть услуга и хотя бы один исполнитель с услугой, и есть работа: у людей - `lastShiftDate`, у
  ресурсов - часы филиала (`LocationService.hasHours`). Арендный филиал без людей запускается без смен.
- Пункт «Фото сотрудников» считает только людей. У ресурсов фото не требуем.
- Филиал с `RESOURCES` получает шаг «Добавьте {plural}» (без `PEOPLE` - вместо «Добавьте сотрудников») и шаг «Часы работы». Шаг часов
  предлагает типичные часы типа (`BILLIARDS`: пн-вс 12:00-24:00, константа рядом со стартовым каталогом) и
  подтверждается одной кнопкой «Часы верны»: это обычный `PUT /hours`. Страница публикуется после подтверждения.

## 4. Часы филиала и действующие смены

### 4.1 Правило

Действующая смена исполнителя на дату `d`:

**Часы филиала на дату `d`:** из особых часов, которые покрывают `d` (`dateFrom <= d` и `dateTo` пусто или
`>= d`), берутся те, у которых самая поздняя `dateFrom`; при равенстве - с датой окончания, затем более новые по
`createdAt`. Нет таких - обычная неделя. Новые часы «с 12 января» - особые часы без даты окончания, декабрь они не
меняют. Праздник внутри них - особые часы с более поздней `dateFrom`, он перекрывает.

**Закрыто в `d`** - у выбранных особых часов нет строки дня недели `d`.

1. **Человек:** его `StaffShift` на `d`, иначе нет смены. Если филиал в `d` закрыт особыми часами - нет смены и
   у человека: закрытый филиал закрыт для всех (план 07, раздел 6). Остальные часы филиала людей не трогают.
   Групповые занятия смен не требуют, поэтому закрытие действует на них отдельно: серия и генератор пропускают
   закрытые даты, разовое занятие на закрытую дату - 409 `GROUP_SESSION_LOCATION_CLOSED`
   (`companies-groups-tech.md`, 6.1). Правило «закрыт ли филиал в `d`» - одно правило
   модуля филиала (`location/hours/rules/hours-on-date.rules.ts`): `resolveWorkShifts` получает часы по датам от
   `LocationHoursService.byDate`, генератор занятий - `LocationHoursService.closedDates(locationId, from, to)`.
2. **Ресурс:**
   - есть своя `StaffShift` на `d` - она (турнир до 23:00, короткий день стола);
   - иначе часы филиала на `d` - смена `[openMinute, closeMinute)`;
   - иначе нет смены.

Ремонт стола на вечер - обычная блокировка календаря, как сейчас. Короткий день всего филиала (31 декабря до 18:00) -
блокировка филиала (`CalendarEvent` без `staffId`), она уже действует на всех.

### 4.2 Тип и функция

```ts
// staff/interfaces/work-shift.interface.ts
interface WorkShift {
  staffId: string;
  date: string;        // YYYY-MM-DD, рабочий день филиала
  startMinute: number; // от полуночи date
  endMinute: number;   // от полуночи date; сейчас <= 1440, после ночного этапа <= startMinute + 1440
  source: 'SHIFT' | 'HOURS';
}

// StaffService
effectiveShifts(locationId, staffIds, from, to, opts?: { tx?; fresh? }): Promise<WorkShift[]>
```

- Владелец - `StaffService` (смены его). Неделю и особые часы он берёт у `LocationService.workingHours(locationId, tx?)`:
  `StaffModule` уже импортирует `LocationModule`, цикла нет.
- **Все потребители смен переходят на `WorkShift`** и перестают читать `StaffShift` с датой эпохи `1970-01-01`:
  `listShiftsForAvailability`, `listShiftsInRange`, `listShiftsForStaff`, `findShiftForDate` удаляются вместе с
  адаптерами. Остаются `getShifts` (сырые смены для редактора) и `listPeopleShifts` для зарплаты: он заменяет
  `listShiftsInRange` в `payroll-calculation.service.ts:63` и отдаёт минуты.
- **Чистое правило.** `resolveWorkShifts({ shifts, week, overrides, staff: { id, kind, status }[], from, to })` в
  `staff/rules` строит `WorkShift[]` без базы. `effectiveShifts` читает сырьё и вызывает его. Проверка конфликтов
  часов (4.3) вызывает `StaffService.previewWorkShifts(locationId, draft, from, to)`: то же правило, но часы или
  особые часы из черновика вместо базы.

| Потребитель | Сейчас | Станет |
| --- | --- | --- |
| `AvailabilityLoader` (слоты, `window.dates`) | `listShiftsForStaff` / кэш | `effectiveShifts`; даты окна - даты с `WorkShift` |
| `CalendarAvailabilityService.findUnavailableSlot` (проверка под блокировкой) | свежие смены в транзакции | `effectiveShifts({ tx, fresh: true })` |
| `WorkingTimeService` → занятость, дашборд, неделя, отчёт сотрудников, аналитика цен | смены по датам | `WorkShift` минус блокировки; список исполнителей берётся по `scope`, а не из найденных смен (`working-time.service.ts:37-48`), иначе ресурс без своих смен выпадет |
| `calendar-view-builder` + `CalendarCalculator.computeViewAndClosedTime` | `StaffShift[]` | `WorkShift[]`; закрытое время ресурса - вне часов |
| `BookingChannelPublishService` | `hasShiftsFrom` | `LocationOpennessService` с правилом `hasWork`: смена исполнителя, или ресурс с услугой при часах филиала, или будущее занятие `SCHEDULED`. Одно правило и для публикации, и для «Запуска филиала» (план 07, раздел 6; `launchFacts`) |
| `location-setup` | `lastShiftDate` | `setupFacts` (раздел 3.4) |
| `price-week-map.service.ts` | минимум и максимум смен | `WorkShift`; `endMinute` без `|| 1440` |
| `staff-schedule-ending.cron`, `endingSchedules`, `listScheduleFlags` | смены людей, cron читает `prisma.staff` сам | cron переходит на `endingSchedules`; все три - `PEOPLE` |
| `payroll` почасовая | сырые смены | без изменений, только люди |

- **Кэш.** `STAFF_SCHEDULE_CACHE` хранит сырьё: смены, неделю и особые часы. Вид и статус исполнителей
  `WorkShift` берёт из кэша справочника записи (`staffDirectory`, его уже читает `AvailabilityLoader`), без
  лишнего запроса на каждый слот. Архив исполнителя сбрасывает справочник, поэтому устаревшей смены не будет. Свежий
  путь (`fresh: true`) берёт только `ACTIVE` из базы.
- **Сброс кэшей после правки часов и закрытий:** `CacheDependency.staffSchedule(locationId)` и публичные кэши, где
  теперь лежат часы: `public-booking-page-list.cache.ts` и публичный DTO филиала.
- **`WorkShift.date`** - рабочий день филиала. Сегодня он совпадает с календарной датой, поэтому
  `AvailabilityLoader` группирует по нему без изменений. Разделение рабочего дня и календарной даты - работа ночного
  этапа (раздел 10).
- **`StaffShift` переходит на минуты** (`startMinute`, `endMinute SmallInt`, `0 <= start < end <= 1440`) в этой же
  миграции, `@db.Time` удаляется. Так «до 24:00» у своей смены ресурса и у смены человека значит одно и то же, без
  особого `00:00`. Чтения идут через `WorkShift`, редактор смен получает `HH:mm` с концом до `24:00`.
  `ShiftTimesValid` сравнивает минуты, а не строки. Смена колонок задевает (каждое место - в той же задаче):
  - `staff-earnings.service.ts:132-140` (`timeToMinutes(shift.startTime)`), `payroll-calculation.service.ts:63`,
    `payroll-calculation-context.interface.ts:8`;
  - `staff-schedule-snapshot.interface.ts`, `staff-shift-audit-item.interface.ts`, аудит `publishShifts`
    (`staff.service.ts:1587-1591`), `parseTime` в `writeShifts` (`:1560`);
  - `calendar.calculator.ts` (16 мест), `price-week-map.service.ts:121`, `working-time.service.ts:37`;
  - `ShiftInputDto`: формат `HH:mm` с `24:00` как концом.

### 4.3 Изменение часов и записи

- Новые часы и закрытия не трогают существующие записи. Запись вне новых часов остаётся и видна в календаре на
  закрытом фоне, как сейчас запись вне смены.
- Перед сохранением кабинет спрашивает конфликты: `POST /locations/:id/hours/conflicts` (раздел 8.2) отдаёт число
  будущих записей, которые окажутся вне часов или в закрытии, и первые 20 из них. Для особых часов проверка идёт
  прямо в их диалоге, до сохранения: блок «3 записи окажутся вне часов работы», список, кнопка «Сохранить всё
  равно». Удаление особых часов проверяется так же. Отмены нет: часы не повод отменять гостей.
- **Что считается конфликтом.** Обычная неделя и рабочие дни особых часов задевают только строки ресурсов: люди
  работают по своим сменам. Закрытый день задевает всё: строки людей, строки ресурсов и занятия `SCHEDULED`
  (одной строкой на занятие, с числом участников).
- Проверка конфликтов читает и записи, и смены, поэтому живёт выше обоих модулей: `HoursConflictService` в
  `OccupancyModule`, который получает импорт `StaffModule` (цикла нет: Staff не знает про Occupancy). Он берёт
  `StaffService.previewWorkShifts` по черновику, будущие строки записей из `BookingOccupancyModule` и занятия из
  `group-session-occupancy`.
  `LocationModule` о записях не знает.
- **Сохранение часов** (решено 2026-12-17). Неделя правится формой филиала и сохраняется `PUT /hours` целиком.
  Особые часы правятся по одному из списка в карточке «Часы работы» через диалог и сохраняются сразу:
  `POST`, `PATCH`, `DELETE /hours/overrides`. Каждая запись берёт `Location` `FOR UPDATE` (в «Lock order» - перед
  строками записей, как остальные правки филиала). Две одновременные правки идут по очереди, без 500 на ключе.

### 4.4 Публичная часть

- Часы филиала отдаются в контактах страницы записи и виджета (`LocationPublicResponseDto.hours`).
- Человек с онлайн-записью и пустыми часами филиала ничего не теряет: его слоты по сменам.

## 5. Почасовая цена

### 5.1 Длительность строки

- `serviceDuration` становится выбранной длительностью строки без перерыва. У `FIXED` - каталожная, у `RANGE` -
  выбранная. Интервал строки - `serviceDuration` плюс перерыв услуги, обрезанный концом смены (ниже).
- **Одна функция длительности.** `lineDuration(service, requested, channel)` в `booking-composition`: `FIXED` -
  каталожная (запрос с другой длительностью - 400), `RANGE` онлайн - на сетке `min..max` с шагом `step`, кабинет -
  кратно 5 от 5 до 1440, без запроса - `Service.durationMinutes`. Ошибка - 400 `BOOKING_DURATION_INVALID`. Её
  вызывают создание, правка состава, добавление строки (`booking-composition.service.ts:76`), предпросмотр цены и
  подбора (`booking-setup.controller.ts:148`, `booking-staffing-preview.service.ts:98`), выбор слота
  (`booking-selection.service.ts:213,286`). Каталожную `service.durationMinutes` сейчас читают ещё
  `slot-selection.service.ts:125,158`, `booking-scheduling.service.ts:116,460,486`,
  `booking-composition.rules.ts:140,211`, `calendar-availability.service.ts:190`: все они переходят на длительность
  строки из `lineDuration`. Своей проверки длительности нигде больше нет.
- **Кабинет** задаёт любую длительность кратную 5: администратор продлевает игру на 20 минут, сетка гостя ему не
  мешает.
- **Граница смены и перерыв.** В смену (часы клуба) должна поместиться только услуга: `[start, start + serviceDuration)`.
  Перерыв после неё обрезается концом смены и проверяется против занятых интервалов. Иначе игра 22:00-24:00 с
  уборкой 10 минут не встанет в клуб до 24:00.
  - Элемент слота несёт две величины: `{ serviceMinutes, bufferMinutes }` вместо одной суммы
    (`slot-selection.service.ts:125,158`). Движок слотов (`slot-engine.ts:155-161`) проверяет смену по
    `serviceMinutes`, а занятость - по `serviceMinutes + обрезанный перерыв`.
  - Перерыв не хранится. Одно правило `lineInterval(start, serviceMinutes, service.bufferMinutes, shiftEnd)` в
    `bookings/rules` отдаёт `endAt = start + serviceMinutes + min(buffer, shiftEnd - (start + serviceMinutes))` и
    вызывается везде, где сейчас `endAt` строится сдвигом или суммой: создание и состав
    (`booking-composition.rules.ts:140`, `booking-scheduling.service.ts:460,486`), перенос в кабинете
    (`booking-reschedule.service.ts:258-268` `shiftItems`, `:351`), перенос гостем (`calendar-availability.service.ts:264`,
    `public-slot-pricing.service.ts:196-240`), `calendar.calculator.ts`. Игра 22:00-24:00 кончается в 24:00, а не в
    00:10; игра 18:00-20:00, перенесённая на 22:00, тоже встаёт до закрытия, а перенесённая обратно на 18:00 снова
    получает уборку. Строки своего времени (`isCustomTime`) хранят свой интервал, как сейчас.
  - Правило общее для людей и ресурсов: последний клиент мастера до конца смены тоже перестаёт терять слот из-за
    перерыва. Это изменение поведения для салонов, оно в заметке к выпуску.
  - Правило одно для списка слотов и проверки под блокировкой (`CalendarAvailabilityService`), его держит
    `slot-parity.e2e-spec.ts`.
- **Продление в кабинете** - смена `durationMinutes` строки (раздел 8.6). Перетаскивание конца почасовой строки в
  календаре тоже меняет её длительность. Интервал цены почасовой строки - `[startAt, startAt + serviceDuration)`.
- **Своё время у почасовой строки** остаётся: это единственный способ кабинета записать поверх конфликта или вне
  часов (`allowConflicts: isCustomTime`, `booking-create-preparation.service.ts:263-267`,
  `booking-selection.service.ts:450-453`). У почасовой строки своё время задаёт `serviceDuration = endAt - startAt`
  (кратно 5), и цена считается по этому интервалу. У `FIXED` своё время работает как сейчас и цену не меняет.
- **Правка длительности и гостей** (`UpdateBookingDto.items[]`):
  - отдельные поля `durationMinutes?`, `people?` без обязательного `customPrice` (сейчас
    `update-booking-item-price.dto.ts:13-14` его требует); если в том же запросе пришла `customPrice`, она
    побеждает сброс;
  - `expectedTotal` обязателен при смене длительности или гостей (`update-booking.dto.ts:240-244`), цена строки
    пересчитывается всегда; своя цена строки без новой `customPrice` сбрасывается, ответ несёт предупреждение
    `CUSTOM_PRICE_RESET`;
  - в визите строками по очереди следующие строки сдвигаются на разницу (как `closeUp` при удалении,
    `booking-composition.rules.ts:128-129`); не помещаются в смену или заняты - 409 `BOOKING_SLOT_UNAVAILABLE`;
  - у завершённой записи разрешено, как `addItems` (`booking-composition.rules.ts:69-80`): продление после игры -
    обычный случай. Цена пересчитывается этим действием явно, запрет авто-пересчёта завершённых
    (`booking-repricing.rules.ts:15-25`) его не касается. Строка заказа пересинхронизируется
    (`order-booking-sync.service.ts:365-395`);
  - `bookingChanges` (`booking-changes.rules.ts:81-104`) получает вид `DURATION` и учитывает `people`: каждое
    изменение визита публикует событие, даже если гости в пределах включённых и цена не изменилась.
- Перенос (`booking-reschedule`) сохраняет длительность строки и пересчитывает цену по новому времени, если
  включён пересчёт (как сейчас у правил по времени).
- **Перевод часов.** Длительность - реальные прошедшие минуты. Игра 02:00-04:00 в ночь перевода не бывает (клуб
  закрыт до 24:00), но правило задано: интервал строки - моменты UTC, конец = начало + длительность.

### 5.2 Цена строки по отрезкам

Движок (`pricing/engine`) получает у строки интервал:

```ts
interface QuoteLineRequest {
  serviceId; staffId; customPrice?; outsideBundle?;
  span?: { startMs: number; endMs: number };   // RANGE: момент начала и конца строки без перерыва, UTC
  people?: number;                              // гости на строке, по умолчанию 1
}
```

Для строки `RANGE`:

1. **Отрезки.** Интервал `[startMs, endMs)` переводится в местное время филиала и режется на отрезки по границам:
   полночь каждой местной даты и границы интервалов всех правил со временем, которые могут сработать
   (`CompiledRule.breakpoints`, уже есть для `priceRange`). Отрезок знает свою местную дату и минуты.
2. **Цена часа исполнителя** - как `staffLayer` сейчас: базовая на дату, личная цена, цена уровня. Плюс гости:
   `hourPrice = staffPrice + extraPersonPrice * max(0, people - peopleIncluded)`.
3. **Наценки на отрезке** - правила, активные на дате и минуте отрезка (день недели, сезон, праздник, эксклюзивный
   праздник - по дате отрезка). Процент - от `hourPrice`, сумма - за час.
4. **Сумма** = Σ по отрезкам `(hourPrice + наценки отрезка) × минуты / 60`, считается в долях копейки и
   **округляется один раз** до копейки (половина вверх).
5. **Слои строки** (`BookingItem` и `BookingItemPriceAdjustment`) в копейках. Счёт ведётся в целых
   «копейко-минутах» (`BigInt`, копейки × минуты, общий знаменатель 60; процент правила - в базисных пунктах,
   знаменатель 60 × 10000), без `float`. Три опорные суммы округляются по одному разу, половиной вверх:
   - `basePrice` = базовая цена часа × часы;
   - `staffPrice` = цена часа исполнителя × часы (`STAFF`/`LEVEL` = `staffPrice - basePrice`);
   - `listPrice` до шага = вся сумма шага 4.
   Разница `listPrice - staffPrice` делится между `PEOPLE` (новый вид `PriceAdjustmentKind`, доплата за гостей) и
   каждым `SURCHARGE` (по правилу, сумма его отрезков) методом наибольшего остатка. Слои всегда дают ровно
   `listPrice`;
   - `ROUNDING` - только шаг округления филиала. Шагом (`NEAREST`) строка округляется, только если цену изменили
     правило или гости, как `listPrice` сейчас. Игра 50 минут без правил стоит до копейки: 25,00 × 50/60 = 20,83.
   - `PEOPLE` получают все читатели слоёв (около 25 файлов: `order-price-adjustment.rules.ts`,
     `order-item-snapshot.ts`, `booking-price-analytics.service.ts`, `price-rule-preview.service.ts`,
     `promotion-product-stats.service.ts` и другие). Ветвления по `PriceAdjustmentKind` становятся исчерпывающими
     (`switch` с `assertNever`), и компилятор покажет каждое забытое место.
6. **Покрытие правилом.** Одна функция движка `coverage(rule, line)` отдаёт покрытые правилом отрезки строки и их
   сумму. Ей пользуются все места, где сейчас стоит проверка «правило по минуте начала визита»: наценки, кандидаты
   акций (`price-book.ts:949`), «Проверка цены» (`price-book.ts:347`), `promotionReason` (`:1045`),
   `promoCodeResult` (`:1105`), `priceRange`/`daySegments`, `candidatePrice`, проверка минимальной суммы,
   предпросмотр влияния акции (`promotion-matches.rules.ts:132` `coversMoment` → `price-rule-preview.service.ts:296`).
   `PricingContext`/`pricing-session.ts` несут у строки `span`, а не только `visitStartAt`. Проверка по началу визита
   (`timeReason`) остаётся только для `FIXED`.
7. **Акции.** Кандидат считается по отрезкам из `coverage`. **База скидки** - цена покрытых отрезков со всеми
   наценками и доплатой за гостей, то есть доля `listPrice` до шага, приходящаяся на покрытые минуты. Процент - от
   этой базы, сумма - за час × покрытые часы. Условия визита (канал, период записи, срок до визита, клиент,
   промокод, лимиты) проверяются как сейчас, по началу визита. Выбор лучшей скидки и округление вниз `chargedPrice` -
   без изменений.
8. **Условие «от N минут»** (`minDurationMinutes`) проверяется в `CompiledPromotion.conditionReason` по
   `serviceDuration` строки. Причина отказа `PriceRuleSkipReason.DURATION_TOO_SHORT` для «Проверки цены».

Пример: «Пул», 25,00 BYN/час, правило «пн-пт после 18:00 +30%», игра в среду 17:00-19:00. Отрезки 17:00-18:00
(25,00) и 18:00-19:00 (32,50). До шага 57,50 BYN, слой `SURCHARGE` 7,50. Правило изменило цену, поэтому с шагом
филиала 1,00 строка стоит 58,00 BYN, слой `ROUNDING` 0,50. На экранах гостя - «58 BYN».

- Время берётся из моментов UTC, а не минут суток: игра 23:00-01:00 после ночного этапа посчитается по двум датам,
  каждая со своим днём недели.
- У `FIXED` всё как сейчас: правило по минуте начала визита. Отрезки только у `RANGE`.

### 5.3 Где цена считается

Длительность и гости доходят до движка во всех местах цены услуги:

| Место | Что меняется |
| --- | --- |
| `booking-scheduling.service.ts` `priceItems` | `span` и `people` строки |
| `booking-repricing.service.ts` `reprice` | то же; повод пересчёта - смена длительности или гостей |
| `public-slot-pricing.service.ts` | цена слота для выбранной длительности и гостей: «18:00 · 65 BYN» |
| `booking-setup-prices.rules.ts` | «от» у `RANGE` - минимальная цена часа в окне записи |
| `booking-staff-price.rules.ts` | цена у исполнителя на шаге выбора ресурса - за выбранную длительность |
| `price-week-map.service.ts` | у `RANGE` отрезки показывают цену часа |
| `price-explain.service.ts` («Проверка цены») | длительность и гости во входе, отрезки в ответе |
| `price-rule-preview.service.ts` (влияние акции) | по `coverage` и с `minDurationMinutes`, иначе предпросмотр разойдётся с ценой |
| `bundle-metrics.ts` | не меняется: `RANGE` не входит в комплекс |
| `order-pricing-preview.service.ts` | не меняется: в заказе только товары |

### 5.4 Ограничения первой версии

- **Комплекс.** Почасовая услуга не входит в комплекс: 409 `SERVICE_BUNDLE_HOURLY`. Длительность комплекса и
  фиксированная цена за часы - отдельный вопрос, когда попросят.
- **Абонемент на услугу.** Строка шаблона абонемента не берёт `RANGE`: 409 `ABONEMENT_HOURLY_SERVICE`.
  `AbonementMatcher` пропускает строки `RANGE`. Абонемент в часах - позже.
- **Сертификат на сумму** работает как обычно: он платёж, а не цена строки.
- **Бонусы** считаются от итоговой цены строки, без изменений.
- **Своя цена строки** (`customPrice`) у `RANGE` - за всю строку, как у обычных; продление её сбрасывает (5.1).
- **Режим услуги не меняется** после создания (раздел 2.1): почасовая услуга - новая услуга. Поэтому комплексы,
  абонементы и записи не ловят смену смысла поля `price`.
- **Доплата за гостей** (`extraPersonPrice`) живёт в карточке услуги, вне плановых изменений цены, уровней и
  импорта. Правка действует сразу на новые расчёты, записи хранят свою цену. Плановая доплата - когда попросят.

### 5.5 Каталог, импорт, стартовые услуги

- `ServiceResponseDto`, позиции каталога и `booking-setup` получают `durationMode`, `durationMinMinutes`,
  `durationMaxMinutes`, `durationStepMinutes`, `performerKind`, `peopleMax`, `peopleIncluded`, `extraPersonPrice`.
  `priceFrom`/`priceTo` у `RANGE` - цена часа, `priceUnit: 'HOUR' | 'VISIT'`.
- **Импорт и экспорт цен.** Новые колонки «Почасовая» («да»/пусто), «От (мин)», «До (мин)», «Шаг (мин)». Колонка
  «Базовая цена» у почасовой - цена часа. Импорт задаёт режим только новой услуге; у существующей колонка сверяется,
  расхождение - ошибка строки «Почасовая услуга - отдельная услуга, создайте новую». `SERVICE_PRICE_DURATION_MAX`
  остаётся 1440.
- **Стартовый каталог** арендных типов: `StarterServiceTemplate` получает `hourly?: { min; max; step }` и
  `performerKind`. Пример `BILLIARDS`: «Русский бильярд», «Пул» - 60-240 мин, шаг 30, по умолчанию 120. Вместе
  с каталогом создаётся правило «Вечер» `SURCHARGE` пн-пт 18:00-24:00 +30% на эти услуги, выключенное, чтобы
  владелец включил его одной кнопкой в форме услуги.
- **«Вечером дороже» в форме услуги.** Форма показывает цену вечером числом («32,50 BYN») и пишет правило
  `SURCHARGE` этой услуги суммой за час (32,50 - 25,00 = 7,50), дни и время - из полей рядом. Отдельного экрана
  акций для этого не нужно; правило видно и в «Ценах и акциях».
- **Шаблон акции «Длинная игра»**: все дни, весь день, все почасовые услуги, «Игра не короче 3 ч». Владелец вводит
  процент и сохраняет. Шаблон - данные фронта, бэкенду нужен только `minDurationMinutes`.

## 6. Гости на ресурсе

Опирается на этап 2: `Booking.partySize`, `BookingItem.people` (`docs/companies-groups-tech.md`, 2.1).

- **Одна настройка:** `peopleMax > 1` - «Гостей до 8, в цене 4, доплата за гостя 5,00 BYN». Бронь - одна строка с
  `people = N`. Доступность от `people` не зависит: ресурс один.
- **Несколько ресурсов в одной записи** (решено 2026-12-17, план 02, 2.3-2.5). У услуги ресурса `maxPartySize` -
  «Несколько столов - до N»: `partySize` = числу мест, `buildLines` строит N строк этой услуги, каждой свой ресурс,
  как строки компании у мастеров (`assignStaff` с условием «разные»). Тот же поиск времени этапа 2: время есть, если
  на всю длительность свободны N ресурсов услуги. `maxPartySize > 1` и `peopleMax > 1` у одной услуги - 400
  `SERVICE_PARTY_MODE_CONFLICT` (CHECK в базе): у услуги один счётчик. Все строки - доля клиента
  (`clientShare = true`), людей в записи не считаем. Онлайн с `partySize > 1` шаг выбора ресурса пропускается,
  `staffId` в запросе - 400 `BOOKING_STAFF_PARTY_CONFLICT`. В кабинете `staffId` - ресурс первого места, остальные
  места названы в строках или любые свободные. Кабинет добавляет строку той же услуги на то же время
  («+ Ещё стол»), каждая строка переносится и продлевается отдельно. Тексты считают строки ресурсов словом места:
  «Пул · 2 ч · 2 стола» (`groupLinesForText`). Поля «количество» у ресурса нет: одинаковые места создаются разом
  (`CreateStaffDto.count`, раздел 3.1), тип места - это услуга.
- `people` у строки ресурса: от 1 до `peopleMax`, иначе 400 `BOOKING_PEOPLE_INVALID`. Онлайн и кабинет одинаково:
  вместимость - физика сауны.
- **Онлайн гость задаёт только `partySize`**, счётчик «Сколько вас» в карточке услуги (макет W2). Проверка
  `partySize` этапа 2 (`companies-groups-tech.md`, 5.1) получает вторую ветку: у услуги ресурса с гостями
  `partySize` ограничен `peopleMax`, а не `maxPartySize` и не `PUBLIC_PARTY_MAX`. `buildLines` (там же, 3.2) для такой
  услуги строит одну строку `people = partySize`, а не строку на человека. Кабинет задаёт `people` строки. У услуги
  ресурса с «Несколько столов» - обычная ветка компании: до `min(maxPartySize, PUBLIC_PARTY_MAX)`, строка на место.
- **Цена:** политика `INCLUDED_PLUS_EXTRA` в `QuoteLineRequest.seatPricing` (`companies-groups-tech.md`, 7.1).
  Доплата за гостей сверх `peopleIncluded` входит в цену часа (раздел 5.2, шаг 2), поэтому процентная вечерняя
  наценка и акции действуют и на неё. Строка ресурса не делится на места: `PER_SEAT` с округлением места к ней не
  применяется. У `FIXED` - доплата за гостя на визит.
- **Личное на долю клиента.** Строка ресурса целиком - доля клиента (`clientShare = true`, все места): акции «день
  рождения», «первый визит» и лимит на клиента считаются на всю строку. Бронь стола или сауны покупает клиент, гостей
  он приводит сам. Абонементов на `RANGE` нет.
- **Слова:** «Сауна · 2 ч · 6 человек» в SMS, письмах, календаре и сводке онлайн, как «Маникюр · 2 человека» у
  компании (`groupLinesForText` этапа 2 получает длительность почасовой строки). «Гость» - только в доплате:
  «4 в цене, доплата за 2 гостей 20,00 BYN».

## 7. Термины в API и текстах

- `LocationResponseDto`, `UpdateLocationDto`: `personTerm`, `resourceTerm` (`null` - по типу). Ответ отдаёт и
  итоговые формы: `terms: { person: TermFormsDto; resource: TermFormsDto }`.
- `booking-setup` (кабинет и публичный), ответы страницы и виджета: тот же `terms`.
- `TermFormsDto`: `nom, acc, gen, plural, accPlural, pluralGen, gender, any, noFree`.
- **Шаблоны бэкенда.** `booking-details.hbs:30` «Специалист» → `{{terms.<вид строки>.nom}}` с заглавной;
  `review-request.hbs:5` `{service} · {staffName}` - имя только у людей, у ресурса «{service} · {nom}: {staffName}»
  не нужен: просьба об отзыве у ресурса без имени исполнителя («Пул, 17 декабря»); черновик страницы
  (`booking-page-draft.constants.ts:7`, `booking-page-seo.ts:34`) - «Выберите услугу, {acc} и удобное время», у
  арендного без людей - «Выберите услугу и удобное время». Перед реализацией - `grep -ri "мастер\|специалист"` по
  `src` с решением по каждому месту.
- Ошибки записи (`BOOKING_*STAFF*`) не меняют коды; тексты для клиента берёт фронт по словарю.
- `i18n/ru.json` бэкенда не получает форм: они в одном словаре.

## 8. API

Все ответы - `BaseResponseDto`, ошибки - `AppException` + `ErrorCode`.

### 8.1 Сотрудники и ресурсы `locations/:locationId/staff`

| Что | Изменение | Право |
| --- | --- | --- |
| `GET /staff` (список) | `StaffFilterDto.kind: StaffKind` обязателен, без него 400; ответ `kind` | `Read(STAFF)` |
| `GET /staff/status-counts` | `kind` обязателен | `Read(STAFF)` |
| `GET /staff/directory` | `kind` обязателен; ответ `kind` | как сейчас |
| `GET /staff/export` | `kind` обязателен; у ресурсов свой набор колонок (без контактов и выплат) | `Read(STAFF_EXPORT)` |
| `POST /staff` | `kind` обязателен; у ресурса `count?` (1..50) - несколько с номерами, ответ - список | `Write(STAFF)` |
| `PUT /staff/:id` | поля по виду; `kind` нельзя | `Write(STAFF)` |
| `GET /staff/:id/shifts` | время `HH:mm`, конец до `24:00` | как сейчас: `Read(STAFF)` или `Read(STAFF_OWN)` (`staff.controller.ts:291`) |
| `PUT /staff/:id/shifts` | то же; у ресурса - «свои часы на дату» | `Write(STAFF)` |
| `PUT /staff-shifts` (многим) | только люди: ресурс в списке - 400 `STAFF_SHIFTS_RESOURCE` | `Write(STAFF)` |

### 8.2 Часы филиала `locations/:locationId`

| Метод | Тело / ответ | Право |
| --- | --- | --- |
| `GET /hours` | `{ week: [{ weekday: 1..7, open: "12:00", close: "24:00" }], overrides: [{ id, dateFrom, dateTo \| null, label \| null, days }] }`; дня нет - закрыто; особые часы все, по `dateFrom`, кабинет сворачивает прошедшие | `Read(LOCATION)` |
| `PUT /hours` | `{ week }`, неделя целиком | `Write(LOCATION_SETTINGS)` |
| `POST /hours/overrides` | `{ dateFrom, dateTo?, label?, days }` → созданные особые часы | `Write(LOCATION_SETTINGS)` |
| `PATCH /hours/overrides/:overrideId` | то же тело, целиком | `Write(LOCATION_SETTINGS)` |
| `DELETE /hours/overrides/:overrideId` | - | `Write(LOCATION_SETTINGS)` |
| `POST /hours/conflicts` | черновик одной правки: `{ week }`, `{ override: { id?, dateFrom, dateTo?, days } }` или `{ deleteOverrideId }`; ответ `{ total: number, items: [{ kind: 'BOOKING' \| 'GROUP_SESSION', id, date, start, end, performerName, title }] }` (`title` - клиент или «Хатха-йога · 8 человек»), первые 20 по времени. POST, потому что тело - черновик, а не фильтр | `Write(LOCATION_SETTINGS)` |

Ошибки:

- 400 `LOCATION_HOURS_INVALID` - формат, повтор дня недели, `close <= open`, `close > 24:00`, `dateTo < dateFrom`,
  `dateTo` в прошлом, больше 50 особых часов. Формат `HH:mm` окончательный: после ночного этапа `close <= open`
  будет значить «до следующего дня» без смены API, сегодня такой ответ - 400.

Правки пишут аудит `LOCATION_HOURS_UPDATED` (до и после) и сбрасывают кэш расписания. Публичный
`LocationPublicResponseDto` получает `hours` (неделя) и особые часы в окне записи
(`overrides: [{ dateFrom, dateTo, closed }]`), чтобы страница написала «31 декабря - 1 января закрыто».

### 8.3 Услуги `locations/:locationId/services`

`CreateServiceDto`, `UpdateServiceDto`, ответы: поля раздела 2. Ошибки:

- 400 `SERVICE_DURATION_RANGE_INVALID` - нарушены правила `min/max/step/default`;
- 400 `SERVICE_PEOPLE_INVALID` - `peopleIncluded > peopleMax`, гости у услуги людей;
- 400 `SERVICE_PERFORMER_KIND_LOCKED` - `performerKind` в `UpdateServiceDto`;
- 409 `SERVICE_PERFORMER_KIND_MISMATCH` - исполнитель другого вида;
- 400 `SERVICE_DURATION_MODE_LOCKED` - `durationMode` в `UpdateServiceDto`;
- 409 `SERVICE_BUNDLE_HOURLY` - `RANGE` в комплексе;
- 409 `ABONEMENT_HOURLY_SERVICE` - `RANGE` в шаблоне абонемента;
- 400 `SERVICE_PARTY_MODE_CONFLICT` - у услуги ресурса `maxPartySize > 1` вместе с `peopleMax > 1`, или поля гостей
  у услуги людей.

Права прежние: `Write(SERVICE)`, цена - `Write(PRICING)` по текущим правилам формы услуги.

### 8.4 Акции

`PriceRule` DTO: `minDurationMinutes?: number` (только `PROMOTION`, иначе 400 `PRICE_RULE_INVALID`). Ответ «Проверки
цены» объясняет отказ `DURATION_TOO_SHORT`.

### 8.5 Каналы записи

`BookingPage`, `BookingWidget`: `showResources: boolean` в сохранении и ответе. Форма записи (`BookingFormConfigDto`)
отдаёт `showResources`. Шаг выбора исполнителя показывается для услуги людей по `showStaff`, для услуги ресурсов -
по `showResources`.

### 8.6 Запись: слоты, цена, создание

Новая запись адресует длительность по услуге (строк ещё нет), существующая - по id строки. Тело создания уже
содержит строки по услугам (`public-create-booking.dto.ts:45`, `public-booking-item.dto.ts`), длительность ложится в
них, второй формы рядом нет.

| Где | Новое поле | Смысл |
| --- | --- | --- |
| `GET .../calendar/public/available-slots`, `available-days` | `durations`, `partySize` | `serviceId:minutes` через запятую, только для почасовых: `durations=abc:120`; `partySize` - для цены с гостями |
| `GET .../calendar/available-slots`, `slot-check` (кабинет, новая запись) | `durations`, `people` | то же |
| `GET .../calendar/available-slots` для записи (`bookingId`, `addServiceIds`, `removeItemIds`, `manual-available-slots-request.dto.ts:65-94`) | `itemDurations` | `itemId:minutes` для строк записи, `durations` для добавляемых услуг: предпросмотр продления |
| Перенос гостем (`getRescheduleSlots`, `planClientMove`, `public-slot-pricing.service.ts:232-239`) | - | строки несут свою длительность и гостей из записи, а не из каталога |
| `POST public/locations/:id/pricing` | `durations: [{ serviceId, minutes }]` | цена с длительностью; гости - из `partySize` |
| `POST` публичное создание | `items[].durationMinutes` | гости - `partySize` этапа 2 (раздел 6) |
| `BookingPricingRequestDto` (кабинет, `booking-setup.controller.ts:148`) | `lines[].durationMinutes?`, `lines[].people?` | предпросмотр цены в окне записи |
| `ManualBookingItemDto` (кабинет) | `durationMinutes?`, `people?` | длительность строки и гости |
| `AddBookingItemDto` (кабинет) | `durationMinutes?`, `people?` | добавление строки в запись |
| `UpdateBookingDto` / правка состава | `items[].durationMinutes?`, `items[].people?` | продление и гости; `expectedVersion` как сейчас |

- В новой записи длительность адресуется по `serviceId`: все строки одной услуги (строки компании этапа 2) получают
  одну длительность, визит у компании общий. Повтор `serviceId` в `durations` - 400
  `BOOKING_DURATION_INVALID`. Строка `durations` в GET разбирается `@Transform` в массив пар, так один элемент
  не ломает разбор; DTO-тест на один элемент. Длительность для услуги не из `serviceIds` или для `FIXED` - 400.
  Значение проверяет `lineDuration` (раздел 5.1). Пустого «0 для фиксированной» нет.
- Ответ записи с продлением несёт `warnings: ['CUSTOM_PRICE_RESET']`, если своя цена строки сброшена.

- Ответ слотов не меняется: цена слота уже есть (`price`), она считается за выбранную длительность.
- `BookingItemResponseDto`: `serviceDuration` (выбранная), `people`, `staffKind`.
- Ошибки: 400 `BOOKING_DURATION_INVALID`, 400 `BOOKING_PEOPLE_INVALID`, 400 `BOOKING_STAFF_PARTY_CONFLICT`
  (выбран ресурс при `partySize > 1` у услуги ресурса). Время,
  после которого строка не помещается до конца смены, движок не предлагает: подписи «только до 23:00» нет.
- Конфликт под блокировкой проверяет интервал строки по правилу раздела 5.1: услуга внутри смены, перерыв только
  против занятых интервалов. `lockSlots` берёт блокировку
  на каждую местную дату, которую строка задевает (сейчас только дату начала): основа под ночь, а сегодня строка
  до `24:00` задевает одну дату.

### 8.7 Аналитика ресурсов

`GET locations/:locationId/staff-insights/resources?from&to` - `Read(ANALYTICS_LOCATION)`:

```ts
{ items: [{ staffId, name, bookedMinutes, openMinutes, load: number /* 0..100, округлено */, revenue: string, visits }] }
```

- Загрузка берётся из `OccupancyReadService` со `scope: RESOURCES`: тот же расчёт, что у дашборда, без второй
  формулы. `openMinutes` - `WorkShift` минус блокировки, `bookedMinutes` - строки `staffKind = RESOURCE`.
- Выручка группирует строки по `bi."staffId"` через `bookingItemKindSql`, без соединения со `Staff`.
- Экспорт - как отчёты аналитики: `ResourceExportFactory` и `reportSheetFile`, лист «Отчёт» с периодом и блоком «Ресурсы».

## 9. Тесты

Юнит (чистые правила и движок):

1. Словарь: все поля, род, счёт `1/2/5/11/21/22`, снимок фраз для 20 слов.
2. `effectiveShifts`: человек (смена или ничего; закрытый филиал - ничего), ресурс (своя смена > особые часы > неделя >
   ничего), день без часов, закрытие диапазоном, `close = 24:00`, переход на летнее время в дне (часы - местные).
3. Цена по отрезкам: без правил; наценка процентом через границу (17-19, вечер с 18 - 57,50); наценка суммой за
   час; две наценки; эксклюзивный праздник на дате отрезка; акция «до 16:00 -20%» на части строки; акция
   «от 180 минут»; гости сверх включённых с вечерней наценкой; округление один раз на строке (три отрезка по 20
   минут не дают лишнюю копейку); уровень и личная цена ресурса; `FIXED` не изменился (снимок прежних цен).
4. Отрезки по моментам UTC: строка в день перевода часов (длительность - реальные минуты); строка 23:00-24:00 с
   правилом по дню недели.
5. `lineDuration`: сетка онлайн, кабинет кратно 5, по умолчанию, `FIXED` с чужой длительностью - 400.
6. Слои: сумма слоёв равна `listPrice` до шага на 1000 случайных строк (наибольший остаток); 50 минут без правил -
   20,83 без шага; пример 17-19 - 57,50 и `ROUNDING` 0,50 при шаге 1,00.
7. `coverage`: правило покрывает часть строки - наценка, акция, «Проверка цены», промокод и минимальная сумма
   видят одни и те же отрезки.
8. Слоты у закрытия: игра 22:00-24:00 с уборкой 10 минут предлагается и проходит под блокировкой; 22:30-24:30 нет.
9. Выбор особых часов: бессрочные «с 12 января» действуют с даты; праздник с поздней `dateFrom` внутри них перекрывает; при равной `dateFrom` побеждают ограниченные; кэш собирает смену по текущему виду и статусу.
10. Спеки-сторожа: `staff-scope.spec.ts` (каждый публичный метод `StaffService` в группе) и
    табличный e2e 11.

e2e (`TEST_DATABASE_URL`):

11. **Ресурс невидим в отчётах о людях:** общий набор данных (человек и ресурс с завершёнными записями и
    продажами) и табличный тест: один случай на каждое место раздела 3.3 (зарплата периода, ручное
    начисление, продавцы, фильтр рассылки, `{staff}` в рассылке и SMS, ссылка повтора, последний и любимый мастер,
    «Обслуживал», аналитика сотрудников и экспорт, загрузка дашборда, отзывы, «график заканчивается»). Упавший
    случай называет место; новый отчёт добавляется строкой таблицы.
12. Публикация страницы клуба из одних ресурсов с часами и без смен; запуск филиала без людей; создание ресурса при
    исчерпанном тарифе мест отвечает `PLAN_STAFF_LIMIT_REACHED`; карточка без услуг создаётся при исчерпанном тарифе,
    первая услуга ей - `PLAN_STAFF_LIMIT_REACHED`.
13. Слоты ресурса по часам филиала, закрытие убирает дни, пересекающиеся закрытия, своя смена ресурса перекрывает
    часы, блокировка филиала.
14. `slot-parity.e2e-spec.ts` расширяется ресурсами, длительностями и перерывом у закрытия: список слотов и проверка
    под блокировкой согласны.
15. Создание онлайн с длительностью и `partySize`; гонка двух броней одного стола (`lock-order.e2e-spec.ts`); назначение
    исполнителя другого вида отвергает внешний ключ.
16. Продление в кабинете пересчитывает цену, сбрасывает `customPrice` с предупреждением; `isCustomTime` с
    почасовой строкой - 400; перенос сохраняет длительность.
17. Ошибки разделов 8.1-8.6, `kind` обязателен в списках, права (`Write(LOCATION_SETTINGS)` на часы,
    `Write(STAFF)` на ресурс).
18. Кэш: правка часов сразу меняет слоты и публичные часы страницы записи.
19. Миграция: перенос смен в минуты (концы `00:00` и `23:59` дают 1440), `bufferMinutes` старых строк.
20. Инварианты базы: смена `Staff.kind`, `performerKind`, `durationMode` - ошибка триггера; назначение услуги
    другого вида - ошибка внешнего ключа, сервис переводит её в 409; CHECK-и часов, закрытий и полей ресурса.
21. Две одновременные `PUT /hours` - обе проходят по очереди; поздняя версия заменяется и есть в `replaced`.
23. Перенос почасовой строки к закрытию и обратно: `endAt` по `lineInterval`, уборка обрезается и возвращается.
24. Продление: без `customPrice` в запросе; без `expectedTotal` - 400; сдвиг следующих строк; завершённая запись с
    пересинхронизацией заказа; событие изменения при смене гостей в пределах включённых.
25. Своё время у почасовой строки: запись поверх конфликта, цена по интервалу.
22. Предпросмотр влияния акции на почасовой строке совпадает с ценой записи.

Новых доменных событий нет: ресурс, часы и закрытия меняются синхронно, подписчиков у них нет. Поэтому проверка
независимости от порядка событий (`expectOrderIndependent`) этому этапу не нужна.

### 9.1 Права и наблюдаемость

- Новые маршруты (`/hours`, `/hours/conflicts`, `/staff-insights/resources`) вносятся в
  `permission-registry` и в `docs/architecture/rbac-permissions-map.md` (рядом со `staff-insights`, `:757-764`);
  спек реестра падает без них.
- Публичные ответы не отдают у ресурса ничего, кроме `id`, имени, описания и фото: полей людей у ресурса нет по
  CHECK, а DTO публичного исполнителя не меняется.
- Логи и метрики:
  - `PRICE_CHANGED` при создании почасовой строки (цена слота разошлась с ценой записи) - счётчик с услугой;
  - отказ проверки под блокировкой для времени, которое список слотов предложил, - счётчик: рост значит, что
    правило `lineInterval` разошлось в двух местах;
  - число конфликтов при сохранении часов и закрытий - в аудит события.

## 10. Основа под ночные часы

Ночь не делаем (решение 2026-12-15). Чтобы потом не переписывать:

1. **Цена** считается по моментам UTC и местной дате каждого отрезка (раздел 5.2).
2. **Границы** - минуты от полуночи рабочего дня (`WorkShift.endMinute`, `LocationHoursDay.closeMinute`), тип
   допускает больше 1440. Сегодня их ограничивает только проверка `<= 1440`.
3. **Блокировки слотов** берутся по каждой задетой дате (раздел 8.6).
4. Новый код не пишет `1440` как «конец суток»: константа `MINUTES_PER_DAY` только в `WorkShift`-адаптерах и
   `DayBounds`.

Что останется ночному этапу: `slot-engine.ts` (`isFree` отказывает визиту через полночь, цикл `starts` до конца смены
одной даты), `calendar.calculator.ts` (обрезка визита в 23:59), сетка календаря, `ShiftTimesValid`, зарплата по
сменам людей, «рабочий день» в SMS и `.ics`.

## 11. Порядок

1. **Термины:** enum и словарь, `personTerm`/`resourceTerm`, `terms` в ответах, шаблоны писем и SMS, новые
   `BusinessType`. Отдельный проход «мастер» → «сотрудник» в кабинете - во фронте.
2. **Вид исполнителя:** `Staff.kind`, `Service.performerKind`, `BookingItem.staffKind`, `StaffScope` и фильтр людей
   во всех модулях раздела 3.3, тест «ресурс невидим», запрет входа, зарплаты и продавца.
3. **Часы:** неделя и особые часы, `StaffShift` на минутах, `WorkShift` и `effectiveShifts`, перевод
   всех потребителей, публикация и запуск, кэш, конфликты.
4. **Почасовая цена:** поля услуги, длительность в API, отрезки в движке, `minDurationMinutes`, запреты комплекса и
   абонемента, импорт, стартовый каталог.
5. **Гости на ресурсе:** после этапа 2 (`BookingItem.people`).
6. **Кабинет, страница записи, виджет:** по макетам раздела «Ресурсы и аренда».

Каждый шаг: миграция, бэкенд с тестами, затем фронты. Шаги 2-4 независимы по данным, но фронт удобнее делать после 4.

## 12. Вопросы владельцу продукта

1. ~~Лимит ресурсов в тарифе~~ - решено 2026-12-17: ресурс занимает место тарифа, как человек; много мелких мест -
   индивидуальный тариф.
2. **Наценка и акция суммой у почасовой услуги** считаются за час: «+5,00 BYN вечером» к игре на 2 часа даёт
   +10,00 BYN. Альтернатива - на всю бронь.
3. **Доплата за гостей сверх включённых** растёт вечером вместе с ценой часа. Альтернатива - фиксированная доплата
   без наценки.

## 13. Решения проекта

- Ресурс занимает место тарифа, если у него есть услуга (как человек).
- Сумма наценки и акции у почасовой услуги - за час.
- Доплата за гостей - в цене часа, на неё действуют наценки и акции.
- Почасовая услуга вне комплексов и абонементов на услугу.
- Кабинет задаёт любую длительность кратную 5, гость - по сетке.
- Закрытие не отменяет записи, кабинет показывает конфликты. Закрытия могут пересекаться.
- Режим длительности услуги задаётся при создании и не меняется.
- Продление почасовой строки сбрасывает её свою цену с предупреждением.
- Часы филиала: обычная неделя и особые часы на даты; закрытый день закрыт для всех, включая занятия.
- Бронь ресурса с гостями - одна строка, вся строка - доля клиента.
