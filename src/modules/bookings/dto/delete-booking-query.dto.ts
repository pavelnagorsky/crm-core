import { PayrollNoteField } from '../../../shared/decorators/payroll-note-field.decorator.js';

export class DeleteBookingQueryDto {
  @PayrollNoteField()
  payrollNote?: string;
}
