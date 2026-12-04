import { DomainEventType } from './interfaces/domain-event-type.interface.js';

/** `export const StockFell = defineDomainEvent<StockFellData>('inventory.stock-fell');` */
export function defineDomainEvent<TData>(
  type: string,
  version = 1,
): DomainEventType<TData> {
  return Object.freeze({ type, version });
}
