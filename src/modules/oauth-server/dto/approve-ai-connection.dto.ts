import { ApiPropertyOptional } from '@nestjs/swagger';
import { AiAccessLevel } from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsEnum,
  IsOptional,
  IsUUID,
  ValidateIf,
} from 'class-validator';

/** «Разрешить»: a brand with locations and a level, or `{ platform: true }` for a platform admin. */
export class ApproveAiConnectionDto {
  @ApiPropertyOptional({
    description:
      '«Вся платформа»: only a platform admin; then the other fields are not sent',
    example: true,
  })
  @IsOptional()
  @Equals(true)
  platform?: true;

  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((dto: ApproveAiConnectionDto) => !dto.platform)
  @IsUUID()
  brandId?: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', isArray: true })
  @ValidateIf((dto: ApproveAiConnectionDto) => !dto.platform)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  locationIds?: string[];

  @ApiPropertyOptional({
    enum: AiAccessLevel,
    enumName: 'AiAccessLevel',
    description: 'READ - «Только смотреть», WRITE - «Смотреть и вести записи»',
  })
  @ValidateIf((dto: ApproveAiConnectionDto) => !dto.platform)
  @IsEnum(AiAccessLevel)
  level?: AiAccessLevel;
}
