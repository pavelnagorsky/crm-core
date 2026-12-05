import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import {
  CERTIFICATE_TEMPLATE_MAX_AMOUNT,
  CERTIFICATE_TEMPLATE_MIN_AMOUNT,
  CERTIFICATE_VALIDITY_MAX_DAYS,
  CERTIFICATE_VALIDITY_MAX_MONTHS,
} from '../constants/loyalty.constants.js';
import { CertificateAmountType } from '../enums/certificate-amount-type.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { CertificateTemplateData } from '../interfaces/certificate-template-data.interface.js';
import { CertificateTemplateInput } from '../interfaces/certificate-template-input.interface.js';

const MIN = new Prisma.Decimal(CERTIFICATE_TEMPLATE_MIN_AMOUNT);
const MAX = new Prisma.Decimal(CERTIFICATE_TEMPLATE_MAX_AMOUNT);

function invalid(field: string, error: string): never {
  throw new AppException(ErrorCode.VALIDATION_ERROR, HttpStatus.BAD_REQUEST, [
    { field, error },
  ]);
}

function requiredText(value: string, field: string): string {
  const text = value.trim();
  if (!text) invalid(field, `${field} must not be empty`);
  return text;
}

function amountInRange(
  value: string | null | undefined,
  field: string,
): Prisma.Decimal {
  if (value === null || value === undefined)
    invalid(field, `${field} is required`);
  const amount = new Prisma.Decimal(value);
  if (amount.lt(MIN) || amount.gt(MAX))
    invalid(
      field,
      `${field} must be within ${CERTIFICATE_TEMPLATE_MIN_AMOUNT}-${CERTIFICATE_TEMPLATE_MAX_AMOUNT}`,
    );
  return amount;
}

/**
 * Checks a template (docs/loyalty-stage1-api.md, section 2) and drops the fields of the other
 * amount type. Throws 400 CERTIFICATE_SCOPE_EMPTY without services and products, VALIDATION_ERROR
 * with `[{ field, error }]` otherwise. Whether the locations are active ones of the brand is
 * the service's check.
 */
export function certificateTemplateData(
  input: CertificateTemplateInput,
): CertificateTemplateData {
  const name = requiredText(input.name, 'name');
  const terms = requiredText(input.terms, 'terms');
  let amount: Prisma.Decimal | null = null;
  let minAmount: Prisma.Decimal | null = null;
  let maxAmount: Prisma.Decimal | null = null;
  if (input.amountType === CertificateAmountType.FIXED) {
    amount = amountInRange(input.amount, 'amount');
  } else {
    minAmount = amountInRange(input.minAmount, 'minAmount');
    // Without its own upper bound a sale is capped only by the platform maximum.
    if (input.maxAmount !== null && input.maxAmount !== undefined) {
      maxAmount = amountInRange(input.maxAmount, 'maxAmount');
      if (!minAmount.lt(maxAmount))
        invalid('maxAmount', 'maxAmount must be greater than minAmount');
    }
  }
  const maxValidity =
    input.validityUnit === ValidityUnit.MONTH
      ? CERTIFICATE_VALIDITY_MAX_MONTHS
      : CERTIFICATE_VALIDITY_MAX_DAYS;
  if (
    !Number.isInteger(input.validityValue) ||
    input.validityValue < 1 ||
    input.validityValue > maxValidity
  )
    invalid('validityValue', `validityValue must be within 1-${maxValidity}`);
  if (!input.forServices && !input.forProducts)
    throw new AppException(
      ErrorCode.CERTIFICATE_SCOPE_EMPTY,
      HttpStatus.BAD_REQUEST,
    );
  const locationIds = input.allLocations
    ? []
    : [...new Set(input.locationIds ?? [])];
  if (!input.allLocations && !locationIds.length)
    invalid('locationIds', 'locationIds must name at least one location');
  return {
    name,
    amountType: input.amountType,
    amount,
    minAmount,
    maxAmount,
    validityValue: input.validityValue,
    validityUnit: input.validityUnit,
    forServices: input.forServices,
    forProducts: input.forProducts,
    allLocations: input.allLocations,
    locationIds,
    terms,
    onSale: input.onSale,
  };
}

/**
 * The nominal of a sale: the FIXED amount, or the chosen RANGE amount from minAmount up to
 * maxAmount, or up to the platform maximum when the template has no maxAmount.
 */
export function certificateSaleAmount(
  template: {
    amountType: CertificateAmountType;
    amount: Prisma.Decimal | null;
    minAmount: Prisma.Decimal | null;
    maxAmount: Prisma.Decimal | null;
  },
  chosen: string | null | undefined,
): Prisma.Decimal {
  if (template.amountType === CertificateAmountType.FIXED && template.amount)
    return template.amount;
  if (chosen === null || chosen === undefined)
    invalid('amount', 'amount is required for a certificate with a range');
  const amount = new Prisma.Decimal(chosen);
  const max = template.maxAmount ?? MAX;
  if (!template.minAmount || amount.lt(template.minAmount) || amount.gt(max))
    invalid(
      'amount',
      `amount must be within ${template.minAmount?.toFixed(2)}-${max.toFixed(2)}`,
    );
  return amount;
}
