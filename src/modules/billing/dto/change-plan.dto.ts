import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsOptional, ValidateNested } from 'class-validator';
import { PlanChangeRequestDto } from './plan-change-request.dto.js';
import { RenewalAgreementDto } from './renewal-agreement.dto.js';

export class ChangePlanDto extends PlanChangeRequestDto {
  @ApiPropertyOptional({
    type: () => RenewalAgreementDto,
    description:
      'Auto-renewal goes on with the new plan. Without it, it waits for the owner',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => RenewalAgreementDto)
  renewal?: RenewalAgreementDto;
}
