import { ProductStatus, ProductUnit } from '@prisma/client';
import { ProductImportRef } from '../../products/interfaces/product-import-ref.interface.js';
import { PRODUCT_IMPORT_HEADERS } from '../constants/product-import.constants.js';
import { ProductImportColumn as C } from '../enums/product-import-column.enum.js';
import { isCorruptedBarcode, parseDecimalCell } from './product-import-cell.rules.js';
import { productImportHash } from './product-import-hash.rules.js';
import { planProductImport } from './product-import-plan.rules.js';

type Cells = Partial<Record<C, string>>;

const EMPTY = Object.fromEntries(
  Object.values(C).map((column) => [column, '']),
) as Record<C, string>;
const ref = (patch: Partial<ProductImportRef>): ProductImportRef => ({
  id: 'p1',
  name: 'Маска для волос',
  sku: 'MK-1',
  barcode: '4810000000011',
  unit: ProductUnit.PIECE,
  status: ProductStatus.ACTIVE,
  isForSale: true,
  isForInternalUse: false,
  categoryName: 'Уход',
  inLocation: false,
  ...patch,
});
const plan = (
  rows: Cells[],
  products: ProductImportRef[] = [],
  canReceive = true,
) =>
  planProductImport(
    {
      headers: PRODUCT_IMPORT_HEADERS,
      rows: rows.map((cells, index) => ({
        row: index + 2,
        cells: { ...EMPTY, NAME: 'Товар', PRICE: '10', SKU: `S${index}`, ...cells },
      })),
    },
    { products, categories: [{ id: 'c1', name: 'Уход' }] },
    canReceive,
  );
const codes = (cells: Cells, products?: ProductImportRef[]) =>
  plan([cells], products).rows[0].errors.map(({ code }) => code);

describe('planProductImport', () => {
  it('creates a product with defaults, stock and an existing category', () => {
    const [row] = plan([
      { CATEGORY: ' УХОД ', PRICE: '1 200,5', QUANTITY: '3', COST: '2,5', SKU: 'ab-1' },
    ]).rows;
    expect(row).toMatchObject({
      action: 'CREATE',
      values: {
        sku: 'AB-1',
        categoryName: 'Уход',
        categoryIsNew: false,
        unit: 'PIECE',
        isForSale: true,
        retailPrice: '1200.50',
        quantity: '3.000',
        unitCost: '2.50',
        totalCost: '7.50',
        reorderLevel: '0.000',
      },
    });
  });

  it('writes a new category once, in its first spelling', () => {
    const { rows } = plan([{ CATEGORY: 'Стайлинг' }, { CATEGORY: 'стайлинг' }]);
    expect(rows.map(({ values }) => values?.categoryName)).toEqual([
      'Стайлинг',
      'Стайлинг',
    ]);
  });

  it('skips a product of the location without checking the rest of the row', () => {
    const [row] = plan([{ SKU: 'mk-1', PRICE: 'x' }], [ref({ inLocation: true })]).rows;
    expect(row).toMatchObject({ action: 'SKIPPED', productId: 'p1', errors: [] });
  });

  it('connects a brand product with the values of its card', () => {
    const [row] = plan(
      [{ SKU: '', BARCODE: '4810000000011', NAME: 'Другое', UNIT: 'шт.' }],
      [ref({})],
    ).rows;
    expect(row).toMatchObject({
      action: 'CONNECT',
      productId: 'p1',
      values: { name: 'Маска для волос', sku: 'MK-1', retailPrice: '10.00' },
    });
  });

  it('does not sell a connected consumable', () => {
    const [row] = plan(
      [{ SKU: 'MK-1', PRICE: 'x' }],
      [ref({ isForSale: false, isForInternalUse: true })],
    ).rows;
    expect(row).toMatchObject({ action: 'CONNECT', values: { retailPrice: null } });
  });

  it('asks about rows without codes whose name is taken', () => {
    const { rows } = plan(
      [
        { SKU: '', NAME: 'маска  для волос' },
        { SKU: '', NAME: 'Лак' },
        { SKU: '', NAME: 'лак' },
        { SKU: 'N1', NAME: 'Лак' },
      ],
      [ref({})],
    );
    expect(rows.map(({ action }) => action)).toEqual([
      'SIMILAR',
      'CREATE',
      'SIMILAR',
      'CREATE',
    ]);
    expect(rows[0].match).toEqual({ name: 'Маска для волос', sku: 'MK-1', row: null });
    expect(rows[2].match?.row).toBe(3);
  });

  const invalid: [Cells, string][] = [
    [{ NAME: '' }, 'NAME_REQUIRED'],
    [{ NAME: 'а'.repeat(151) }, 'NAME_TOO_LONG'],
    [{ NAME: '#N/A' }, 'CELL_ERROR'],
    [{ BARCODE: '4,81E+12' }, 'BARCODE_CORRUPTED'],
    [{ UNIT: 'упак' }, 'UNIT_INVALID'],
    [{ PURPOSE: 'подарок' }, 'PURPOSE_INVALID'],
    [{ PRICE: '' }, 'PRICE_REQUIRED'],
    [{ PRICE: '-1' }, 'PRICE_INVALID'],
    [{ QUANTITY: '1,5', COST: '1' }, 'QUANTITY_NOT_INTEGER'],
    [{ QUANTITY: 'много' }, 'QUANTITY_INVALID'],
    [{ QUANTITY: '1' }, 'COST_REQUIRED'],
    [{ COST: 'x' }, 'COST_INVALID'],
    [{ REORDER_LEVEL: '-' }, 'REORDER_LEVEL_INVALID'],
  ];
  it.each(invalid)('rejects %o', (cells, code) => {
    expect(codes(cells)).toEqual([code]);
  });

  it('accepts a zero cost, and a zero stock without a cost', () => {
    expect(codes({ QUANTITY: '1', COST: '0' })).toEqual([]);
    expect(codes({ QUANTITY: '0' })).toEqual([]);
  });

  it('rejects conflicts with the brand catalog', () => {
    const other = ref({ id: 'p2', sku: 'X', barcode: '999' });
    expect(codes({ SKU: 'MK-1', BARCODE: '999' }, [ref({}), other])).toEqual([
      'MATCH_CONFLICT',
    ]);
    expect(codes({ SKU: 'MK-1', UNIT: 'г' }, [ref({})])).toEqual(['UNIT_MISMATCH']);
    expect(
      codes({ SKU: 'MK-1' }, [ref({ status: ProductStatus.INACTIVE })]),
    ).toEqual(['PRODUCT_INACTIVE']);
  });

  it('rejects repeated codes in all rows and one product under two codes', () => {
    const repeated = plan([{ SKU: 'a' }, { SKU: 'A' }]).rows;
    expect(repeated.map(({ errors }) => errors[0].code)).toEqual([
      'DUPLICATE_SKU',
      'DUPLICATE_SKU',
    ]);
    const twice = plan(
      [{ SKU: 'MK-1' }, { SKU: '', BARCODE: '4810000000011' }],
      [ref({})],
    ).rows;
    expect(twice.map(({ action }) => action)).toEqual(['CONNECT', 'ERROR']);
    expect(twice[1].errors[0].code).toBe('DUPLICATE_PRODUCT');
  });

  it('ignores stock without inventory access and says so', () => {
    const result = plan([{ QUANTITY: '5' }], [], false);
    expect(result.stockSkipped).toBe(true);
    expect(result.rows[0]).toMatchObject({ action: 'CREATE', values: { quantity: null } });
  });

  it('changes the hash when the catalog or the access changes', () => {
    const before = plan([{ SKU: 'MK-1' }]);
    const after = plan([{ SKU: 'MK-1' }], [ref({})]);
    const hash = productImportHash('l', true, before);
    expect(productImportHash('l', true, after)).not.toBe(hash);
    expect(productImportHash('l', false, before)).not.toBe(hash);
  });
});

describe('cells', () => {
  it('reads numbers as people and spreadsheets write them', () => {
    expect(parseDecimalCell('55.00000000000001', 10, 2)).toBe('55.00');
    expect(parseDecimalCell('1 200', 10, 2)).toBe('1200.00');
    expect(parseDecimalCell('', 10, 2)).toBeNull();
    expect(parseDecimalCell('1.234', 10, 2)).toBeUndefined();
    expect(parseDecimalCell('100000000', 10, 2)).toBeUndefined();
  });

  it('tells a cut barcode from a full one', () => {
    expect(isCorruptedBarcode('4810000000011')).toBe(false);
    expect(isCorruptedBarcode('1234567890123450')).toBe(true);
  });
});
