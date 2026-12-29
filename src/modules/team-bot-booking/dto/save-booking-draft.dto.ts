import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsPositive } from 'class-validator';

export class SaveBookingDraftDto {
  @ApiProperty({
    description:
      'Of the check the person saw; an older one books nothing and shows the draft as it is',
  })
  @IsInt()
  @IsPositive()
  version: number;
}
