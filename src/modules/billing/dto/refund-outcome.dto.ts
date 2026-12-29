import { ApiProperty } from '@nestjs/swagger';
import { PaymentRefundAccess } from '@prisma/client';
import { RefundOutcome } from '../payments/refunds/interfaces/refund-outcome.interface.js';
import { RefundDialogsDto } from './refund-dialogs.dto.js';

/** What becomes of the access. */
export class RefundOutcomeDto {
  @ApiProperty({ enum: PaymentRefundAccess, enumName: 'PaymentRefundAccess' })
  access: PaymentRefundAccess;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Exclusive end of the plan or of the AI; null: it has no term',
  })
  endsBefore: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  endsAfter: Date | null;

  @ApiProperty({ type: () => RefundDialogsDto, nullable: true })
  dialogs: RefundDialogsDto | null;

  static of(outcome: RefundOutcome): RefundOutcomeDto {
    const { access, endsBefore, endsAfter, dialogs } = outcome;
    return Object.assign(new RefundOutcomeDto(), {
      access,
      endsBefore,
      endsAfter,
      dialogs,
    });
  }
}
