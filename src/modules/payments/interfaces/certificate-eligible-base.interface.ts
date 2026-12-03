import { Prisma } from '@prisma/client';

/**
 * What certificates may pay in an order (docs/loyalty-stage1-api.md, «На что можно тратить»):
 * the services (SERVICE, BUNDLE, CUSTOM lines; for a visit its booking services, like the amount
 * due) and the sold products net of returns. CERTIFICATE lines are never part of it.
 */
export interface CertificateEligibleBase {
  services: Prisma.Decimal;
  products: Prisma.Decimal;
}
