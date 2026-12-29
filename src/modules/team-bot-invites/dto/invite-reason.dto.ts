import { ApiProperty } from '@nestjs/swagger';
import { InviteReasonKind } from '../enums/invite-reason-kind.enum.js';

export class InviteReasonDto {
  @ApiProperty({ enum: InviteReasonKind, enumName: 'InviteReasonKind' })
  kind: InviteReasonKind;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'The usual term in days; null for LONG_AGO',
  })
  everyDays: number | null;

  @ApiProperty({ description: 'Days from the last visit to the day' })
  passedDays: number;
}
