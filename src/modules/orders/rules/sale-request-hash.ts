import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { paymentIntent } from '../../payments/rules/payment-request-hash.js';
import { CreateOrderDto } from '../dto/create-order.dto.js';

/** Hash the customer's intent, before mutable catalog prices or default dates are resolved. */
export function saleRequestHash(
  locationId: string,
  dto: CreateOrderDto,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        locationId,
        clientId: dto.clientId ?? null,
        occurredAt: dto.occurredAt
          ? new Date(dto.occurredAt).toISOString()
          : null,
        note: dto.note?.trim() || null,
        promoCode: dto.promoCode?.trim().toUpperCase() || null,
        expectedTotal:
          dto.expectedTotal == null
            ? null
            : new Prisma.Decimal(dto.expectedTotal).toFixed(2),
        items: dto.items
          .map((item) => ({
            productId: item.productId,
            quantity: new Prisma.Decimal(item.quantity).toString(),
            customUnitPrice:
              item.customUnitPrice == null
                ? null
                : new Prisma.Decimal(item.customUnitPrice).toString(),
            sellerStaffId: item.sellerStaffId ?? null,
            promotion: item.promotion
              ? {
                  mode: item.promotion.mode,
                  ruleId: item.promotion.ruleId ?? null,
                }
              : null,
          }))
          .sort((left, right) => left.productId.localeCompare(right.productId)),
        // Only when present, so sales without certificates keep their earlier hash.
        ...(dto.certificates?.length
          ? {
              certificates: dto.certificates
                .map((item) => ({
                  templateId: item.templateId,
                  amount:
                    item.amount == null
                      ? null
                      : new Prisma.Decimal(item.amount).toFixed(2),
                  sellerStaffId: item.sellerStaffId ?? null,
                }))
                .sort((left, right) =>
                  JSON.stringify(left).localeCompare(JSON.stringify(right)),
                ),
            }
          : {}),
        // Only when present, so sales without abonements keep their earlier hash.
        ...(dto.abonements?.length
          ? {
              abonements: dto.abonements
                .map((item) => ({
                  templateId: item.templateId,
                  sellerStaffId: item.sellerStaffId ?? null,
                }))
                .sort((left, right) =>
                  JSON.stringify(left).localeCompare(JSON.stringify(right)),
                ),
            }
          : {}),
        // Only when present, so sales without a payment keep their earlier hash.
        ...(dto.payment ? { payment: paymentIntent(dto.payment) } : {}),
      }),
    )
    .digest('hex');
}
