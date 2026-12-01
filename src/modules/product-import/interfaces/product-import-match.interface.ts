/** The product a row looks like: of the brand, or a row above in the file. */
export interface ProductImportMatch {
  name: string;
  sku: string | null;
  row: number | null;
}
