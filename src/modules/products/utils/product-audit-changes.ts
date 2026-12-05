import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { QuantityUtils } from '../../../shared/quantity/quantity.utils.js';

function auditValue(field: string, value: unknown): unknown {
  if (value == null) return null;
  if (field === 'retailPrice') {
    return MoneyUtils.format(value as Prisma.Decimal);
  }
  if (field === 'reorderLevel') {
    return QuantityUtils.format(value as Prisma.Decimal);
  }
  return value;
}

export function productAuditChanges(
  oldValue: Record<string, unknown> | null,
  newValue: Record<string, unknown>,
  fields: string[],
): Array<{ field: string; from: unknown; to: unknown }> {
  return fields.flatMap((field) => {
    const from = oldValue?.[field] ?? null;
    const to = newValue[field] ?? null;
    return String(from) === String(to)
      ? []
      : [{ field, from: auditValue(field, from), to: auditValue(field, to) }];
  });
}
