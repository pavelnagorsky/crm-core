import { ApiProperty } from '@nestjs/swagger';
import { StaffKind } from '@prisma/client';
import { TelegramCardStaffDto } from './telegram-card-staff.dto.js';

export class TelegramCardPerformerDto extends TelegramCardStaffDto {
  @ApiProperty({ enum: StaffKind, enumName: 'StaffKind' })
  kind: StaffKind;
}
