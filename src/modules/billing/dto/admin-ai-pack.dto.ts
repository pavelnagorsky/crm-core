import { ApiProperty } from '@nestjs/swagger';
import { AiPackInUse } from '../interfaces/ai-pack-in-use.interface.js';
import { AiPackDto } from './ai-pack.dto.js';

export class AdminAiPackDto extends AiPackDto {
  @ApiProperty({
    description:
      'Businesses with an unfinished month of this size. While there are any, the pack cannot be deleted',
  })
  activeCount: number;

  static fromPack(pack: AiPackInUse): AdminAiPackDto {
    return Object.assign(new AdminAiPackDto(), AiPackDto.fromEntity(pack), {
      activeCount: pack.activeCount,
    });
  }
}
