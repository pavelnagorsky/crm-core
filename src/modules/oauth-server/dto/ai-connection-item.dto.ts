import { ApiProperty } from '@nestjs/swagger';
import { AiAccessLevel, AiConnectionKind } from '@prisma/client';
import { AiConnectionListItem } from '../interfaces/ai-connection-list-item.interface.js';
import { AiConnectionLocationDto } from './ai-connection-location.dto.js';
import { AiConnectionUserDto } from './ai-connection-user.dto.js';

export class AiConnectionItemDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: AiConnectionKind, enumName: 'AiConnectionKind' })
  kind: AiConnectionKind;

  @ApiProperty({
    example: 'ChatGPT',
    description: 'Program name as it calls itself',
  })
  clientName: string;

  @ApiProperty({
    example: 'chatgpt.com',
    description: 'Checked host of its redirect address',
  })
  redirectHost: string;

  @ApiProperty({
    type: () => AiConnectionUserDto,
    description: 'Who connected it',
  })
  user: AiConnectionUserDto;

  @ApiProperty({
    type: () => AiConnectionLocationDto,
    isArray: true,
    description: 'Empty for PLATFORM',
  })
  locations: AiConnectionLocationDto[];

  @ApiProperty({
    description: 'Covers every active location of the brand: «Все филиалы»',
  })
  allLocations: boolean;

  @ApiProperty({ enum: AiAccessLevel, enumName: 'AiAccessLevel' })
  level: AiAccessLevel;

  @ApiProperty({ format: 'date-time' })
  createdAt: Date;

  @ApiProperty({
    format: 'date-time',
    type: String,
    nullable: true,
    description: 'Null - «Ещё не было»',
  })
  lastUsedAt: Date | null;

  @ApiProperty({
    format: 'date-time',
    type: String,
    nullable: true,
    description:
      'PLATFORM: when it stops by itself (30 idle days or its end of life); null for BRAND',
  })
  disconnectsAt: Date | null;

  static from(item: AiConnectionListItem): AiConnectionItemDto {
    const dto = new AiConnectionItemDto();
    dto.id = item.connection.id;
    dto.kind = item.connection.kind;
    dto.clientName = item.connection.clientName;
    dto.redirectHost = item.connection.redirectHost;
    dto.user = { ...item.user };
    dto.locations = item.locations.map((location) => ({ ...location }));
    dto.allLocations = item.allLocations;
    dto.level = item.connection.level;
    dto.createdAt = item.connection.createdAt;
    dto.lastUsedAt = item.connection.lastUsedAt;
    dto.disconnectsAt = item.disconnectsAt;
    return dto;
  }
}
