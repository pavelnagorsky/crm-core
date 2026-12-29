import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsUUID } from 'class-validator';
import { TeamBotAttentionKind } from '../enums/team-bot-attention-kind.enum.js';

export class SendAttentionCardsDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  locationId: string;

  @ApiProperty({ enum: TeamBotAttentionKind, enumName: 'TeamBotAttentionKind' })
  @IsEnum(TeamBotAttentionKind)
  kind: TeamBotAttentionKind;
}
