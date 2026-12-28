import { ApiPropertyOptional } from '@nestjs/swagger';
import { TrafficSource } from '@prisma/client';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';

/** What the link opens in the bot; nothing - just the bot. */
export class CreateClientBotLinkDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'With locationId' })
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'With locationId' })
  @IsOptional()
  @IsUUID()
  staffId?: string;

  @ApiPropertyOptional({
    enum: TrafficSource,
    enumName: 'TrafficSource',
    description: 'Where the link will stand: the source of the bookings',
  })
  @IsOptional()
  @IsEnum(TrafficSource)
  source?: TrafficSource;
}
