import { XlsxFile } from '../../xlsx/interfaces/xlsx-file.interface.js';
import { XlsxUtils } from '../../xlsx/xlsx.utils.js';

/** Every row of an exported table as cell texts, as wide as the widest row. */
export async function readExportTable(file: XlsxFile): Promise<string[][]> {
  const chunks: Buffer[] = [];
  for await (const chunk of file.stream)
    chunks.push(Buffer.from(chunk as Buffer));
  const grid = await XlsxUtils.read(Buffer.concat(chunks));
  if (!grid) throw new Error('The export is not a workbook');
  let width = 0;
  for (let row = 1; row <= grid.rowCount; row++) {
    grid.row(row).each((_, column) => {
      width = Math.max(width, column);
    });
  }
  return Array.from({ length: grid.rowCount }, (_, index) =>
    Array.from({ length: width }, (__, column) =>
      grid.row(index + 1).text(column + 1),
    ),
  );
}

/** A keyset page function over fixtures: the items after `after` (by id), at most `take`. */
export function fixturePages<T extends { id: string }>(
  items: readonly T[],
): (after: T | null, take: number) => T[] {
  return (after, take) => {
    const start = after
      ? items.findIndex((item) => item.id === after.id) + 1
      : 0;
    return items.slice(start, start + take);
  };
}
