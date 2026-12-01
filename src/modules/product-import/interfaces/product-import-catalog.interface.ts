import { ProductImportRef } from '../../products/interfaces/product-import-ref.interface.js';

export interface ProductImportCatalog {
  products: ProductImportRef[];
  categories: { id: string; name: string }[];
}
