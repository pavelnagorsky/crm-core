import { ApiProperty } from '@nestjs/swagger';

export class ProductImportSimilarDto {
  @ApiProperty({ type: Number, description: 'Row number as in Excel.' })
  row: number;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String })
  matchName: string;

  @ApiProperty({ type: String, nullable: true })
  matchSku: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'The row above with the same name; null: a catalog product.',
  })
  matchRow: number | null;

  @ApiProperty({ type: String, nullable: true })
  categoryName: string | null;

  @ApiProperty({ type: Boolean })
  categoryIsNew: boolean;

  @ApiProperty({ type: String, nullable: true })
  quantity: string | null;

  @ApiProperty({ type: String, nullable: true })
  totalCost: string | null;
}
