import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { ParseBoolean } from '../../../shared/transforms/parse-boolean.transform.js';
import { StaffFilterDto } from './staff-filter.dto.js';

export class StaffSearchRequestDto extends StaffFilterDto {
  /** Pickers load all rows at once. */
  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'All rows at once, ignoring the page',
  })
  @IsOptional()
  @IsBoolean()
  @ParseBoolean()
  isExport?: boolean;
}
