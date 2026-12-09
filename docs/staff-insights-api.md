# Staff insights API

Модуль `src/modules/staff-insights/`: чтение по сотрудникам, которому нужны чужие домены. Данные не меняет.

## Показатели мастера

`GET /locations/:locationId/staff-insights/performance?from&to&staffIds&compare`, право `analytics.location:read`.

- `from`, `to` - дни филиала `YYYY-MM-DD`, оба включительно, не больше 366 дней.
- `staffIds` - нужные мастера, по строке на каждого, нули тоже. Без него - все, у кого в периоде был визит или продажа, и поле `withoutStaffRevenue`.
- `compare=true` - в `previous` те же показатели за период той же длины прямо перед `from`.

Определения (R9 плана редизайна):

- **Визит** - запись COMPLETED, не удалена, с услугой мастера. Визит двух мастеров считается у каждого.
- **Выручка** - цены услуг мастера в его визитах (`customPrice`, иначе `chargedPrice`) + проданные им товары за вычетом возвратов (правило `orders/sql/sold-product-line.sql.ts`).
- **Клиенты** - разные клиенты визитов мастера.
- **Повторный клиент** - до начала периода у клиента был завершённый визит к этому мастеру (`bookings/aggregates/rules/staff-performance.rules.ts`).
- `repeatClientsPercent` - целый процент повторных среди клиентов, 0 без клиентов.
- `withoutStaffRevenue` - товары без продавца и поправка лояльности. Сумма строк + это поле = выручка аналитики филиала (`AnalyticsRevenueService`), проверяет `test/staff-performance.e2e-spec.ts`.

Ответ:

```json
{
  "items": [
    {
      "staffId": "…",
      "currency": "BYN",
      "revenue": "540.50",
      "visits": 10,
      "clients": 8,
      "repeatClients": 3,
      "repeatClientsPercent": 38,
      "previous": { "revenue": "480.00", "visits": 9, "clients": 7, "repeatClients": 2, "repeatClientsPercent": 29 }
    }
  ],
  "withoutStaffRevenue": null
}
```

Загрузку мастера этот модуль не считает: её отдаёт `GET /locations/:locationId/calendar/load` (модуль `occupancy`).

## Последствия смены статуса

`GET /locations/:locationId/staff-insights/:id/status-impact`, право `staff:write`: будущие записи, день, с которого удалятся смены, вход в кабинет, можно ли удалить карточку, места тарифа.
