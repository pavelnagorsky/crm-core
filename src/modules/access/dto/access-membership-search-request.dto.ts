import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { ParseBoolean } from '../../../shared/transforms/parse-boolean.transform.js';
import { AccessSearchRequestDto } from './access-search-request.dto.js';

export class AccessMembershipSearchRequestDto extends AccessSearchRequestDto {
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
