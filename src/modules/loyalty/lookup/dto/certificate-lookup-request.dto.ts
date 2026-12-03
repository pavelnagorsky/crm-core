import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CertificateLookupRequestDto {
  @ApiProperty({
    type: String,
    description: 'Code as typed: case, spaces and the hyphen do not matter.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  code: string;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    description: 'The order to pay: gives maxAmount, WRONG_SCOPE and the client checks.',
  })
  @IsOptional()
  @IsUUID()
  orderId?: string;

  @ApiPropertyOptional({
    type: String,
    format: 'uuid',
    description: 'The visit to pay; wins over orderId.',
  })
  @IsOptional()
  @IsUUID()
  bookingId?: string;
}
