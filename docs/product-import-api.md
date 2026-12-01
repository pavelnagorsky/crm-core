# Импорт товаров из Excel: контракт

Статус: согласован и реализован 2026-12-01. Решения: [план](./product-import-plan.md). Макет: Figma, страница CRM, секция
«Импорт товаров» (`1430:712`). Деньги и количества в DTO - строки.

## Модуль

`ProductImportModule` поверх `ProductsModule` и `InventoryModule`. Новых прав нет, миграция добавляет событие журнала `PRODUCTS_IMPORTED`. Разбор и проверка строк -
чистые функции в `rules`, запись - отдельный сервис. Товары, подключения и категории пишет `ProductsService`, приход -
`InventoryFacade`, методами с `tx`; импорт не обращается к чужим таблицам.

## Эндпоинты

Все под `/locations/:locationId/product-import`, права `Write(PRODUCT_CATALOG)` и `Write(PRODUCT_LOCATION)` вместе.

| Метод | Путь | Тело | Ответ |
|---|---|---|---|
| GET | `/template` | - | `.xlsx`: «Товары» (заголовки) и «Подсказки» (колонки, допустимые значения, примеры) |
| POST | `/preview` | multipart `file` | `ProductImportPreviewDto`, ничего не пишет |
| POST | `/` | multipart `file`, `planHash`, `createRows` (номера строк через запятую) | `ProductImportResultDto` |
| POST | `/errors` | multipart `file` | `.xlsx`: строки с ошибками в колонках шаблона и колонка «Ошибка» |

Примеры в шаблоне стоят на листе «Подсказки», а не среди данных: иначе их загрузят как товары. Колонки «Артикул» и
«Штрихкод» в шаблоне и в файле ошибок текстовые.

## Файл

`.xlsx`, 5 МБ, 5000 непустых строк. Лист «Товары», иначе первый. Заголовки в первой строке, порядок любой, лишние
колонки игнорируются. Сравнение заголовков и названий: без регистра и лишних пробелов, `ё` = `е`.

| Колонка | Синонимы | Правило |
|---|---|---|
| Название* | Наименование, Товар, Name, Title | 1-150 |
| Категория | Группа, Category | до 150; нет в бренде - создаётся |
| Артикул | Код товара, SKU | до 80 |
| Штрихкод | Штрих-код, EAN, Barcode | до 80 |
| Единица | Ед., Ед. изм., Единица измерения, Unit | шт, г, кг, мл, л и полные названия; пусто - шт |
| Назначение | Purpose | «Для продажи», «Расходник», «Для продажи и расходник»; пусто - для продажи |
| Цена | Цена продажи, Розничная цена, Price | 0 и больше, 2 знака; обязательна, если товар продаётся |
| Остаток | Количество, Остаток на складе, Quantity | 0 и больше, 3 знака, для «шт» целое; пусто или 0 - без прихода |
| Закупочная цена | Себестоимость, Cost | за единицу, 0 и больше, 2 знака; обязательна при остатке больше 0 |
| Минимальный остаток | Критический остаток | 0 и больше, 3 знака; пусто - 0 |
| Описание | Комментарий, Description | до 2000 |

Числа принимаются с точкой, запятой и пробелами между разрядами.

## Сопоставление строки

1. Артикул и штрихкод ищутся в бренде, включая неактивные товары. Указали на разные товары - `MATCH_CONFLICT`.
2. Товар найден и настроен в филиале (в любом статусе) - `SKIPPED`, остальные поля не проверяются.
3. Товар найден, в филиале не настроен - `CONNECT`. Название, категория, описание и назначение из файла игнорируются:
   цена и остаток проверяются по карточке. Единица в файле заполнена и отличается от карточки - `UNIT_MISMATCH`
   (иначе 500 г станут 500 шт). Неактивная карточка - `PRODUCT_INACTIVE`.
4. Товар не найден, у строки нет ни артикула, ни штрихкода, а в бренде или выше в файле есть товар с тем же названием -
   `SIMILAR`. Не загружается, пока номер строки не в `createRows`. К филиалу по одному названию не подключается.
5. Иначе - `CREATE`.

Повтор артикула или штрихкода в файле - ошибка у всех этих строк. Неправильно заполненная строка - ошибка, даже если
она похожа на существующую.

## DTO

```ts
ProductImportPreviewDto {
  planHash: string
  counts: { rows; create; connect; similar; skipped; errors }  // rows - сумма остальных
  rows: ProductImportRowDto[]        // CREATE и CONNECT, первые 50
  similar: ProductImportSimilarDto[] // все: по ним ставят галочки
  errors: ProductImportErrorDto[]    // первые 200
  newCategories: string[]            // без нужных только строкам SIMILAR
  stock: { products: number; totalCost: string } | null  // без SIMILAR; null: остатков нет или stockSkipped
  stockSkipped: boolean              // остатки в файле есть, права Write(INVENTORY) нет
}
ProductImportRowDto { row; action: CREATE | CONNECT; name; categoryName; categoryIsNew; sku; unit;
  retailPrice: string | null; quantity: string | null; unitCost: string | null }
ProductImportSimilarDto { row; name; matchName; matchSku: string | null; matchRow: number | null;
  categoryName: string | null; categoryIsNew: boolean; quantity: string | null; totalCost: string | null }
ProductImportErrorDto { row; column: string | null; value: string | null; code: ProductImportRowError }
ProductImportResultDto { created; connected; similarSkipped; skipped; errors;
  receipts: { id: string; products: number; totalCost: string }[] }
```

`totalCost` у похожей строки - стоимость остатка: кабинет прибавляет отмеченные к итогу и к кнопке «Добавить N товаров».
Галочка «Добавить все» отмечает все похожие; список длиннее 5 строк прокручивается внутри блока.

## Коды строк `ProductImportRowError`

`NAME_REQUIRED`, `NAME_TOO_LONG`, `CATEGORY_TOO_LONG`, `SKU_TOO_LONG`, `BARCODE_TOO_LONG`, `BARCODE_CORRUPTED`
(экспоненциальная запись или число от 1e15: Excel хранит 15 значащих цифр), `CELL_ERROR` (`#N/A` и подобное),
`UNIT_INVALID`, `UNIT_MISMATCH`, `PURPOSE_INVALID`, `PRICE_REQUIRED`, `PRICE_INVALID`, `QUANTITY_INVALID`,
`QUANTITY_NOT_INTEGER`, `COST_REQUIRED`, `COST_INVALID`, `REORDER_LEVEL_INVALID`, `DESCRIPTION_TOO_LONG`,
`DUPLICATE_SKU`, `DUPLICATE_BARCODE`, `DUPLICATE_PRODUCT` (товар каталога уже занят
строкой выше), `MATCH_CONFLICT`, `PRODUCT_INACTIVE`.

Строка может дать несколько ошибок; `counts.errors` считает строки.

## Ошибки запроса

- `PRODUCT_IMPORT_FILE_INVALID` 400 `{ reason: MISSING | UNSUPPORTED_TYPE | CORRUPT | MISSING_COLUMNS | TOO_MANY_ROWS | EMPTY, columns? }`
- `PRODUCT_IMPORT_FILE_TOO_LARGE` 413
- `PRODUCT_IMPORT_NOTHING` 400: загружать нечего
- `PRODUCT_IMPORT_CHANGED` 409: `planHash` не совпал или номер из `createRows` не `SIMILAR`. Кабинет повторяет
  предпросмотр и просит проверить ещё раз

## Запись

- Подтверждение отправляет тот же файл. `planHash` - хеш решения по каждой строке вместе с id совпавших товаров, их
  подключениями и правом на склад. Под блокировкой план строится заново и хеш сверяется: записывается ровно то, что
  видел пользователь. Двойная отправка и параллельный импорт дают `PRODUCT_IMPORT_CHANGED`, хранить ключ не нужно.
- Одна транзакция, `pg_advisory_xact_lock` по бренду. Гонка с ручным созданием товара ловится уникальным индексом -
  тоже `PRODUCT_IMPORT_CHANGED`, ничего не записано.
- Запись пакетами (`createMany`), в том числе остатки и движения: у новых подключений остатка ещё нет.
- Подключение: `ACTIVE`, учёт остатков включён.
- Приход: до 500 позиций в документе, сразу `POSTED`, `occurredAt` - сейчас, `note` «Импорт товаров: <файл>». Нет
  `Write(INVENTORY)` - приход не создаётся.
- Кэши каталога бренда и товаров филиала сбрасываются после фиксации.
- Журнал: одно событие `PRODUCTS_IMPORTED` (файл, создано, подключено, приходы), а не тысячи `PRODUCT_CREATED`;
  по приходам - обычные события склада.
