import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { CancellationInitiator } from '../../bookings/enums/cancellation-initiator.enum.js';

export class HistoryCancelStepDto {
  @ApiProperty({
    type: Boolean,
    required: false,
    description: 'Cancelled by the client with their link; otherwise by the owner in the cabinet.',
  })
  @IsOptional()
  @IsBoolean()
  online?: boolean;

  @ApiProperty({
    enum: CancellationInitiator,
    enumName: 'CancellationInitiator',
    required: false,
    default: CancellationInitiator.CLIENT,
  })
  @IsOptional()
  @IsEnum(CancellationInitiator)
  initiator?: CancellationInitiator;

  @ApiProperty({ type: String, maxLength: 1000, required: false })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
