import { ProductUnit } from '@prisma/client';
import { ProductImportColumn as C } from '../enums/product-import-column.enum.js';
import { ProductImportRowError as E } from '../enums/product-import-row-error.enum.js';

export const PRODUCT_IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const PRODUCT_IMPORT_MAX_ROWS = 5000;
export const PRODUCT_IMPORT_LISTED_ROWS = 50;
export const PRODUCT_IMPORT_LISTED_ERRORS = 200;
export const PRODUCT_IMPORT_TX_TIMEOUT_MS = 60_000;

export const PRODUCT_IMPORT_SHEET_NAME = 'Товары';
export const PRODUCT_IMPORT_HINTS_SHEET_NAME = 'Подсказки';
export const PRODUCT_IMPORT_TEMPLATE_FILE = 'products-import-template.xlsx';
export const PRODUCT_IMPORT_ERRORS_FILE = 'products-import-errors.xlsx';
export const PRODUCT_IMPORT_ERROR_HEADER = 'Ошибка';

export const PRODUCT_IMPORT_HEADERS: Record<C, string> = {
  [C.NAME]: 'Название',
  [C.CATEGORY]: 'Категория',
  [C.SKU]: 'Артикул',
  [C.BARCODE]: 'Штрихкод',
  [C.UNIT]: 'Единица',
  [C.PURPOSE]: 'Назначение',
  [C.PRICE]: 'Цена',
  [C.QUANTITY]: 'Остаток',
  [C.COST]: 'Закупочная цена',
  [C.REORDER_LEVEL]: 'Минимальный остаток',
  [C.DESCRIPTION]: 'Описание',
};

/** Header synonyms, already in the form `importKey` returns. */
export const PRODUCT_IMPORT_ALIASES: Record<C, readonly string[]> = {
  [C.NAME]: ['название', 'наименование', 'товар', 'name', 'title'],
  [C.CATEGORY]: ['категория', 'группа', 'category'],
  [C.SKU]: ['артикул', 'код товара', 'sku'],
  [C.BARCODE]: ['штрихкод', 'штрих-код', 'ean', 'barcode'],
  [C.UNIT]: ['единица', 'ед.', 'ед', 'ед. изм.', 'единица измерения', 'unit'],
  [C.PURPOSE]: ['назначение', 'purpose'],
  [C.PRICE]: ['цена', 'цена продажи', 'розничная цена', 'price'],
  [C.QUANTITY]: ['остаток', 'количество', 'остаток на складе', 'quantity'],
  [C.COST]: ['закупочная цена', 'себестоимость', 'cost'],
  [C.REORDER_LEVEL]: ['минимальный остаток', 'критический остаток'],
  [C.DESCRIPTION]: ['описание', 'комментарий', 'description'],
};

/** Cell values of the unit column, without trailing dots. */
export const PRODUCT_IMPORT_UNITS: Record<ProductUnit, readonly string[]> = {
  [ProductUnit.PIECE]: ['шт', 'штука', 'штуки', 'штук', 'piece', 'pcs'],
  [ProductUnit.GRAM]: ['г', 'гр', 'грамм', 'граммы', 'g'],
  [ProductUnit.KILOGRAM]: ['кг', 'килограмм', 'килограммы', 'kg'],
  [ProductUnit.MILLILITER]: ['мл', 'миллилитр', 'миллилитры', 'ml'],
  [ProductUnit.LITER]: ['л', 'литр', 'литры', 'l'],
};

export const PRODUCT_IMPORT_PURPOSES: readonly {
  names: readonly string[];
  isForSale: boolean;
  isForInternalUse: boolean;
}[] = [
  { names: ['', 'для продажи'], isForSale: true, isForInternalUse: false },
  { names: ['расходник'], isForSale: false, isForInternalUse: true },
  {
    names: ['для продажи и расходник'],
    isForSale: true,
    isForInternalUse: true,
  },
];

/** The "Ошибка" column of the file with the rows that were not imported. */
export const PRODUCT_IMPORT_ERROR_TEXTS: Record<E, string> = {
  [E.NAME_REQUIRED]: 'Нет названия',
  [E.NAME_TOO_LONG]: 'Название длиннее 150 символов',
  [E.CATEGORY_TOO_LONG]: 'Категория длиннее 150 символов',
  [E.SKU_TOO_LONG]: 'Артикул длиннее 80 символов',
  [E.BARCODE_TOO_LONG]: 'Штрихкод длиннее 80 символов',
  [E.BARCODE_CORRUPTED]: 'Неполный штрихкод. Введите его целиком',
  [E.CELL_ERROR]: 'Ошибка в формуле',
  [E.UNIT_INVALID]: 'Единица не подходит. Можно шт, г, кг, мл, л',
  [E.UNIT_MISMATCH]: 'Единица не такая, как в карточке товара',
  [E.PURPOSE_INVALID]:
    'Назначение не подходит. Можно: для продажи, расходник, для продажи и расходник',
  [E.PRICE_REQUIRED]: 'Нет цены',
  [E.PRICE_INVALID]: 'Цена - не сумма',
  [E.QUANTITY_INVALID]: 'Остаток - не количество',
  [E.QUANTITY_NOT_INTEGER]: 'Остаток в штуках должен быть целым',
  [E.COST_REQUIRED]: 'Нет закупочной цены. Если не знаете её, укажите 0',
  [E.COST_INVALID]: 'Закупочная цена - не сумма',
  [E.REORDER_LEVEL_INVALID]: 'Минимальный остаток - не количество',
  [E.DESCRIPTION_TOO_LONG]: 'Описание длиннее 2000 символов',
  [E.DUPLICATE_SKU]: 'Артикул повторяется в файле',
  [E.DUPLICATE_BARCODE]: 'Штрихкод повторяется в файле',
  [E.DUPLICATE_PRODUCT]: 'Этот товар уже есть в файле выше',
  [E.MATCH_CONFLICT]: 'Артикул и штрихкод принадлежат разным товарам',
  [E.PRODUCT_INACTIVE]: 'Товар неактивен в каталоге',
};

/** Rows of the hints sheet: column, how to fill it, example. */
export const PRODUCT_IMPORT_HINTS: readonly (readonly [C, string, string])[] = [
  [C.NAME, 'Обязательно', 'Шампунь увлажняющий 250 мл'],
  [C.CATEGORY, 'Новая категория создастся сама', 'Уход за волосами'],
  [C.SKU, 'Не повторяется у разных товаров', 'SH-250'],
  [C.BARCODE, 'Не повторяется у разных товаров', '4810000000011'],
  [C.UNIT, 'шт, г, кг, мл, л. Пусто - шт', 'шт'],
  [
    C.PURPOSE,
    'Для продажи, Расходник, Для продажи и расходник. Пусто - Для продажи',
    'Для продажи',
  ],
  [C.PRICE, 'Обязательно для товаров на продажу', '40,00'],
  [C.QUANTITY, 'Сколько товара сейчас на складе филиала', '12'],
  [
    C.COST,
    'За единицу товара. Обязательно, если указан остаток. Не знаете - 0',
    '18,50',
  ],
  [C.REORDER_LEVEL, 'Когда пора заказывать', '3'],
  [C.DESCRIPTION, 'До 2000 символов', 'Для сухих волос'],
];
