import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

/** «Не отправлять рассылки» in the client card. */
export class SetClientMailingsOptOutDto {
  @ApiProperty({
    type: Boolean,
    description: 'True: no mailings of the brand reach the client; messages about bookings still go',
  })
  @IsBoolean()
  optedOut: boolean;
}
