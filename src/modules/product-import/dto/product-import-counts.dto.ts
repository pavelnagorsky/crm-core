import { ApiProperty } from '@nestjs/swagger';

export class ProductImportCountsDto {
  @ApiProperty({ type: Number })
  rows: number;

  @ApiProperty({ type: Number })
  create: number;

  @ApiProperty({ type: Number })
  connect: number;

  @ApiProperty({ type: Number })
  similar: number;

  @ApiProperty({ type: Number })
  skipped: number;

  @ApiProperty({ type: Number })
  errors: number;
}
