import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { AiPackDto } from './ai-pack.dto.js';

export class UpdateAiPacksDto {
  @ApiProperty({
    type: () => AiPackDto,
    isArray: true,
    description: 'The whole list: a pack left out is deleted',
  })
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique(({ dialogs }: AiPackDto) => dialogs)
  @ValidateNested({ each: true })
  @Type(() => AiPackDto)
  packs: AiPackDto[];
}
