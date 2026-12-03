import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { CertificateEligibleBase } from '../interfaces/certificate-eligible-base.interface.js';
import { CertificateScopePart } from '../interfaces/certificate-scope-part.interface.js';

const zero = () => MoneyUtils.decimal(0);

/** Base of the lines a certificate may pay: services, products or both. */
export function certificateBase(
  part: Pick<CertificateScopePart, 'forServices' | 'forProducts'>,
  base: CertificateEligibleBase,
): Prisma.Decimal {
  return (part.forServices ? base.services : zero()).plus(
    part.forProducts ? base.products : zero(),
  );
}

function sum(parts: readonly CertificateScopePart[]): Prisma.Decimal {
  return parts.reduce((total, part) => total.plus(part.amount), zero());
}

/**
 * How much `part` may pay while the other certificates of the request pay theirs
 * (docs/loyalty-stage1-api.md, «На что можно тратить»): certificates only for services share the
 * services, only for products share the products, and all of them together share both. Not
 * below 0.
 */
export function certificateEligibleAmount(
  part: CertificateScopePart,
  parts: readonly CertificateScopePart[],
  base: CertificateEligibleBase,
): Prisma.Decimal {
  const others = parts.filter((other) => other.accountId !== part.accountId);
  const total = base.services.plus(base.products);
  let limit = total.minus(
    sum(others.filter((other) => other.forServices || other.forProducts)),
  );
  if (part.forServices !== part.forProducts) {
    const sameScope = others.filter(
      (other) =>
        other.forServices === part.forServices &&
        other.forProducts === part.forProducts,
    );
    limit = Prisma.Decimal.min(
      limit,
      certificateBase(part, base).minus(sum(sameScope)),
    );
  }
  return Prisma.Decimal.max(0, limit);
}

/**
 * 409 CERTIFICATE_SCOPE_EXCEEDED `{ accountId, eligibleAmount }` for the first certificate (in
 * the request order) that pays more than it may: services-only certificates together at most the
 * services, products-only at most the products, all together at most both. When these hold,
 * the certificates can be spread over the lines.
 */
export function assertCertificateScope(
  parts: readonly CertificateScopePart[],
  base: CertificateEligibleBase,
): void {
  for (const part of parts) {
    const eligibleAmount = certificateEligibleAmount(part, parts, base);
    if (part.amount.gt(eligibleAmount))
      throw new AppException(
        ErrorCode.CERTIFICATE_SCOPE_EXCEEDED,
        HttpStatus.CONFLICT,
        {
          accountId: part.accountId,
          eligibleAmount: MoneyUtils.format(eligibleAmount),
        },
      );
  }
}
