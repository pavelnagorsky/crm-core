import { ExpectedVersionField } from '../../../shared/decorators/expected-version-field.decorator.js';
import { PayrollNoteField } from '../../../shared/decorators/payroll-note-field.decorator.js';

export class DeleteBookingQueryDto {
  @ExpectedVersionField()
  expectedVersion: number;

  @PayrollNoteField()
  payrollNote?: string;
}
