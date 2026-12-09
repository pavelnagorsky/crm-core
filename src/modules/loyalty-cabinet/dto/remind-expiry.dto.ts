import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';
import { LOYALTY_REMINDER_MAX_ACCOUNTS } from '../constants/loyalty-cabinet.constants.js';

export class RemindExpiryDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'Certificates and abonements of the brand together, 1 to 200.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(LOYALTY_REMINDER_MAX_ACCOUNTS)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  accountIds: string[];
}
