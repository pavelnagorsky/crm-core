# Карточка клиента: статистика и история (API)

Контракт между crm-core и crm-frontend. Макет: Figma `MkKdfodEyjoE1UryUQ6PbC`, страница CRM, секция `1411:712`.

Деньги - десятичные строки с двумя знаками, даты - UTC ISO. Данные по всем активным филиалам бренда.
Клиент не из бренда - 404. Во всех ответах обычная обёртка `BaseResponseDto`.

## Правила расчёта

- Визит - `Booking` клиента (`clientId`), `COMPLETED`, не удалён, филиал активен.
- Сумма услуг визита: `customPrice ?? chargedPrice` позиций.
- Товары визита: проведённые (`CONFIRMED`) товарные строки его заказа минус проведённые (`POSTED`) возвраты.
- Продажа - заказ клиента (`Order.clientId`) с товарными строками `CONFIRMED`, который не относится к завершённому неудалённому визиту: без записи либо запись не `COMPLETED` или удалена. Так товар учитывается ровно один раз. Аннулированная продажа (`VOIDED`) видна в списке с суммой `0.00` и не входит в итоги.
- `total = услуги + товары визитов + продажи`, возвраты вычтены. Каждый завершённый визит и каждая продажа оплачены на всю сумму: отметки оплаты на итоги не влияют.
- Средний чек визита: (услуги + товары визитов) / число визитов, округление до копеек; без визитов - null.
- Долга клиента нет. Отметка наличных и карты нужна только для сверки с кассой салона; в списках записей и продаж видно, где способ оплаты не отмечен (`payment.status`) и сколько отмечено (`payment.paidAmount`).
- Скидки: сумма `discountTotal` позиций завершённых визитов и проведённых товарных строк, у которых нет своей цены; возвраты не вычитаются.
- Разные валюты не складываются: отдельный элемент массива на каждую.
- Доля неявок: `noShows / (completed + noShows)`, целые проценты; при нуле в знаменателе - null.
- Частота: дни между первым и последним визитом / (визиты - 1), целое, от двух визитов в разные дни; иначе null.

## GET /brands/:brandId/clients/:clientId/stats

Доступ как у карточки клиента (`canReadBrandClients`). Без `client:read` поля `money`, `monthly`, `top` и `nextBooking.total` равны null.
Query: `timezone?` (IANA, по умолчанию зона первого филиала бренда) - границы месяцев.

```ts
ClientStatsResponseDto {
  visits: { completed: number; cancelled: number; cancelledByClient: number; cancelledByStaff: number;
            noShows: number; noShowPercent: number | null;
            firstAt: string | null; lastAt: string | null; averageIntervalDays: number | null };
  reviews: { count: number; average: number | null };   // опубликованные, один знак
  locationsCount: number;                               // филиалы с записями или продажами клиента
  nextBooking: { id: string; locationId: string; locationName: string; timezone: string;
                 startAt: string; services: string[]; staff: string[];
                 total: string | null; currency: string; canOpen: boolean } | null;
  money: Array<{ currency: string; total: string; services: string; products: string;
                 averageVisit: string | null; discounts: string; discountedVisits: number; discountedSales: number;
                 returns: string; returnsCount: number }> | null;
  monthly: Array<{ month: string /* yyyy-MM */; visits: number;
                   money: Array<{ currency: string; amount: string }> }> | null; // ровно 12, последний - текущий
  top: { services: ClientTopItemDto[]; staff: ClientTopItemDto[]; products: ClientTopItemDto[] } | null; // до 5
}
ClientTopItemDto { id: string | null; title: string; count: string; unit: ProductUnit | null; amount: string; currency: string }
```

`count`: услуги - сколько раз, мастера - сколько визитов, товары - количество за вычетом возвратов. Сортировка по `amount` по убыванию.
`money` в месяце: услуги и товары визита по `startAt`, продажи по `occurredAt` заказа, за вычетом возвратов этого заказа.
`returns` - товарные возвраты, `returnsCount` - число возвращённых позиций.

## Списки

`GET /brands/:brandId/clients/:clientId/history/{bookings|sales|products|payments}`. Доступ `client:read`.
Общие query: `page`, `pageSize`, `orderDirection`, `orderBy` (`DATE` по умолчанию, `AMOUNT`), `locationId?`, `dateFrom?`, `dateTo?` (`yyyy-MM-dd`, оба включительно, в зоне `timezone`), `timezone?`. У `bookings` ещё `status?: BookingStatus`.
Ответ: пагинация + `items` + `totals: Array<{ currency: string; count: number; amount: string }>` по фильтру (для записей - только завершённые).

Общее в строках: `locationId`, `locationName`, `timezone`, `currency`, `canOpen`. `canOpen` - вызывающий может открыть документ (`booking:read`, или `booking.own:read` и он исполнитель; для продаж `order:read` этого филиала). Строки недоступных филиалов отдаются, `canOpen: false`.

```ts
bookings: { id; startAt; endAt; status: BookingStatus; services: string[]; staff: string[];
            payment: ClientPaymentDto | null /* только завершённые */;
            amount: string /* услуги + товары */; products: string /* в том числе товары */ }
sales:    { id; occurredAt; status: OrderStatus; items: Array<{ title; quantity: string; returnedQuantity: string; unit: ProductUnit | null }>;
            sellers: string[]; payment: ClientPaymentDto | null; amount: string /* минус возвраты */; returned: string }
products: { id /* OrderItem */; occurredAt; title; quantity: string; unit: ProductUnit | null;
            returnedQuantity: string; returned: string; amount: string /* минус возвраты */;
            bookingId: string | null /* товар завершённого визита */; orderId: string }
payments: { id /* Payment */; occurredAt; type: PaymentType; method: PaymentMethod;
            amount: string /* положительная */; bookingId: string | null; bookingStartAt: string | null;
            orderId: string; orderOccurredAt: string; titles: string[] }
ClientPaymentDto { status: PaymentStatus; methods: PaymentMethod[];
                   paidAmount: string /* отмечено наличными, картой и сертификатами за вычетом возвратов; сверка с кассой, не долг */ }
```

В `payments` только неаннулированные записи заказов клиента; `totals.amount` - оплаты минус возвраты денег.
Отметки визита или продажи сравниваются с суммой строки: «Указано 30,00 из 45,00» - это `payment.paidAmount` из `amount`.

`GET .../history/summary` - `{ bookings: number; sales: number; products: number; payments: number;
locations: Array<{ id: string; name: string }> }` без фильтров: счётчики переключателя и варианты фильтра филиала.
