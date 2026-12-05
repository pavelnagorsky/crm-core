import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { TrimString } from '../transforms/trim-string.transform.js';

/** Longest note for the masters on a commission correction. */
export const PAYROLL_NOTE_MAX_LENGTH = 500;

/**
 * Optional note for the masters whose commission a change corrects (docs/refactoring-plan.md, D3):
 * goes on their correction rows in payroll.
 */
export const PayrollNoteField = (): PropertyDecorator =>
  applyDecorators(
    ApiProperty({
      type: String,
      maxLength: PAYROLL_NOTE_MAX_LENGTH,
      required: false,
      description:
        'Note for the masters whose commission the change corrects, for example when the visit is in a closed payroll period. Goes on their correction rows in payroll.',
    }),
    IsOptional(),
    IsString(),
    TrimString(),
    MaxLength(PAYROLL_NOTE_MAX_LENGTH),
  );
