import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

/** «Записать» a guest of the waitlist from the window of the session. */
export class EnrollWaitlistEntryDto {
  @ApiProperty({
    type: Boolean,
    required: false,
    description:
      'Book over the seats, after the staff member confirms going over the limit; without it 409 GROUP_SESSION_FULL',
  })
  @IsOptional()
  @IsBoolean()
  allowOverbook?: boolean;
}
