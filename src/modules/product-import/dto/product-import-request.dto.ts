import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';

export class ProductImportRequestDto {
  @ApiProperty({ type: String })
  @IsString()
  @Matches(regularExpressions.sha256)
  planHash: string;

  /** Excel row numbers of the similar rows to create, separated by commas. */
  @ApiProperty({ type: String, required: false, example: '31,77' })
  @IsOptional()
  @IsString()
  @MaxLength(50_000)
  @Matches(regularExpressions.rowNumbers)
  createRows?: string;

  static rows(dto: ProductImportRequestDto): ReadonlySet<number> {
    return new Set(dto.createRows ? dto.createRows.split(',').map(Number) : []);
  }
}
