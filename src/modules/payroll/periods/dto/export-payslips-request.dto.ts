import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class ExportPayslipsRequestDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    description: 'Only the payslip of this staff member.',
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;
}
