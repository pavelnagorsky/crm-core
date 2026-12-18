import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { HoursOverrideInputDto } from '../../location/hours/dto/hours-override-input.dto.js';

/** Special hours being written: new without `id`. */
export class HoursConflictOverrideDto extends HoursOverrideInputDto {
  @ApiPropertyOptional({ type: String, format: 'uuid', description: 'The special hours being edited' })
  @IsOptional()
  @IsUUID()
  id?: string;
}
