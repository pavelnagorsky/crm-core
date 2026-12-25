import { ApiProperty } from '@nestjs/swagger';
import { AiFeature } from '@prisma/client';
import { BrandAiSpending } from '../interfaces/ai-spending.interface.js';
import { AiSpendingDto } from './ai-spending.dto.js';

export class BrandAiSpendingDto extends AiSpendingDto {
  @ApiProperty({ format: 'uuid' })
  brandId: string;

  @ApiProperty()
  brandName: string;

  @ApiProperty({ enum: AiFeature, enumName: 'AiFeature' })
  feature: AiFeature;

  static ofBrand(spending: BrandAiSpending): BrandAiSpendingDto {
    const { brandId, brandName, feature } = spending;
    return Object.assign(
      AiSpendingDto.fill(new BrandAiSpendingDto(), spending),
      { brandId, brandName, feature },
    );
  }
}
