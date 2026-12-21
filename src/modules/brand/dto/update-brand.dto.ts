import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class UpdateBrandDto {
  @ApiProperty({ type: String, maxLength: 255, required: false })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  name?: string;

  @ApiProperty({ type: String, required: false, nullable: true })
  @IsOptional()
  @IsUUID()
  logoFileId?: string | null;

  @ApiProperty({
    type: String,
    maxLength: 255,
    required: false,
    nullable: true,
    description:
      'Legal name printed on a certificate blank as the service provider. null or blank clears it.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  legalName?: string | null;

  @ApiProperty({
    type: String,
    maxLength: 20,
    required: false,
    nullable: true,
    description: 'Taxpayer number (UNP in Belarus). null or blank clears it.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  taxId?: string | null;

  @ApiProperty({
    type: String,
    maxLength: 255,
    required: false,
    nullable: true,
    description: 'Legal address. null or blank clears it.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  legalAddress?: string | null;
}
