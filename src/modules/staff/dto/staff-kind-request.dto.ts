import { ApiProperty } from '@nestjs/swagger';
import { StaffKind } from '@prisma/client';
import { IsEnum } from 'class-validator';

/** The kind a staff read is about: people or resources. */
export class StaffKindRequestDto {
  @ApiProperty({ enum: StaffKind, enumName: 'StaffKind' })
  @IsEnum(StaffKind)
  kind: StaffKind;
}
