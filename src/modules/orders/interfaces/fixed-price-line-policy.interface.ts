import { OrderItemType, Prisma } from '@prisma/client';
import { FixedPriceLineIssue } from './fixed-price-line-issue.interface.js';
import { FixedPriceLineRequest } from './fixed-price-line-request.interface.js';
import { OrderWithItems } from './order-with-items.interface.js';

/** What differs between the fixed-price lines of a sale (FixedPriceLineSale). */
export interface FixedPriceLinePolicy<
  TRequest extends FixedPriceLineRequest,
  TTerms,
> {
  type: OrderItemType;
  /** The template terms the line copies; the template errors of its type. */
  resolveTerms(
    locationId: string,
    item: TRequest,
    tx?: Prisma.TransactionClient,
  ): Promise<TTerms>;
  templateId(terms: TTerms): string;
  name(terms: TTerms): string;
  price(terms: TTerms): Prisma.Decimal;
  /** Checked once per sale before anything is issued. */
  assertIssuable?(order: OrderWithItems): void;
  issue(
    tx: Prisma.TransactionClient,
    line: FixedPriceLineIssue<TTerms>,
  ): Promise<void>;
}
