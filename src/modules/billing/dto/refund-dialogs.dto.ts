import { ApiProperty } from '@nestjs/swagger';

/** A bigger pack of the AI is taken back. */
export class RefundDialogsDto {
  @ApiProperty({ description: 'Dialogues a month before the refund' })
  before: number;

  @ApiProperty()
  after: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'The first month with the former size',
  })
  from: Date;
}
