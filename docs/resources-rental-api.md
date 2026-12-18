# Термины, ресурсы и почасовая аренда: API

Техпроект: `docs/resources-rental-tech.md`. План: `crm-frontend/docs/verticals-plan/01-terminologiya.md`,
`02-resursy-i-arenda.md`. Документ растёт по шагам этапа.

## 1. Термины

Слово для людей и для ресурсов у филиала. Формы живут только на бэкенде
(`location/terms/constants/term-forms.constants.ts`), фронты получают готовые.

### `TermForms`

```ts
{
  nom: 'стол',          // «Стол: Стол 3»
  acc: 'стол',          // «Выберите стол», у людей «Выберите мастера»
  gen: 'стола',         // «2 стола»
  plural: 'столы',      // «Наши столы»
  accPlural: 'столы',   // «Подобрать мастеров», «Подобрать столы»
  pluralGen: 'столов',  // «5 столов»
  gender: 'm' | 'f' | 'n',
  any: 'Любой стол',
  noFree: 'Нет свободного стола',
}
```

- Формы со строчной буквы, заглавную ставит текст.
- Счёт: `n % 100` от 11 до 14 - `pluralGen`; `n % 10 = 1` - `nom`; 2-4 - `gen`; иначе `pluralGen`. Фронты держат
  ту же функцию `pluralizeTerm(count, forms)` в `shared/lib`.
- «Нет свободного …» и «Любой …» берутся только из `noFree` и `any`, своей склейки нет.

### Филиал

| Где | Поле |
| --- | --- |
| `GET/PUT locations/:id` (`LocationResponseDto`, `UpdateLocationDto`) | `personTerm: PersonTerm \| null`, `resourceTerm: ResourceTerm \| null` - своё слово, `null` - по виду деятельности; в ответе ещё `terms: { person: TermForms; resource: TermForms }` - действующие формы |
| `GET locations/business-types` | у вида `personTerm`, `resourceTerm` - слова по умолчанию; рядом списки `personTerms`, `resourceTerms`: `{ code, forms }` для выбора в форме |
| `GET public/locations/:id/booking-setup`, `GET locations/:id/booking-setup` | `terms` |
| Ответ страницы и виджета (`location: LocationPublicResponseDto`), публичный профиль филиала | `location.terms` |

`PersonTerm`: `MASTER BARBER SPECIALIST TRAINER INSTRUCTOR TEACHER DOCTOR PHOTOGRAPHER`.
`ResourceTerm`: `CABINET TABLE ROOM HALL CABIN COURT FIELD LANE BOX POST SAUNA SEAT`.

Аудит `LOCATION_UPDATED` показывает «Как называть людей» и «Как называть ресурсы» словом во множественном числе.

### Тексты

- Письмо клиенту о записи: строка «Мастер», «Тренер», «Врач» - слово филиала (`staffLabel`) вместо «Специалист».
  Письмо сотруднику о записи: «Сотрудник».
- Черновик страницы записи: «Выберите услугу, {acc} и удобное время», у филиала без людей - «Выберите услугу и
  удобное время». Фронт студии страницы ставит то же значение по умолчанию.
- Внутренние тексты (аудит, экспорт, рассылки, роль `STAFF`) говорят «сотрудник».
