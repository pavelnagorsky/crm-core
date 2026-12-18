import { HttpStatus } from '@nestjs/common';
import { StaffKind } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

/** Fields only a person has: a resource keeps a name, a description, a photo, services and a level. */
const PERSON_ONLY_FIELDS = [
  'phone',
  'email',
  'roleTitle',
  'employmentType',
  'taxId',
  'employeeNumber',
  'payoutMethod',
  'payoutNote',
] as const;

type PersonOnlyFields = Partial<Record<(typeof PERSON_ONLY_FIELDS)[number], unknown>>;

/** 400 STAFF_RESOURCE_FIELDS when a resource gets a field of a person (an empty value is no value). */
export function assertKindFields(kind: StaffKind, fields: PersonOnlyFields): void {
  if (kind === StaffKind.PERSON) return;
  const filled = PERSON_ONLY_FIELDS.some((key) => {
    const value = fields[key];
    return value !== undefined && value !== null && value !== '';
  });
  if (filled)
    throw new AppException(ErrorCode.STAFF_RESOURCE_FIELDS, HttpStatus.BAD_REQUEST);
}

/** 400 STAFF_PERSON_COUNT: only resources are created several at once. */
export function assertKindCount(kind: StaffKind, count: number | undefined): void {
  if (kind === StaffKind.PERSON && (count ?? 1) > 1)
    throw new AppException(ErrorCode.STAFF_PERSON_COUNT, HttpStatus.BAD_REQUEST);
}

/** 409 STAFF_RESOURCE_NO_PAYROLL: a resource gets no pay plan and no earnings. */
export function assertStaffHasPayroll(kind: StaffKind): void {
  if (kind === StaffKind.RESOURCE)
    throw new AppException(ErrorCode.STAFF_RESOURCE_NO_PAYROLL, HttpStatus.CONFLICT);
}
