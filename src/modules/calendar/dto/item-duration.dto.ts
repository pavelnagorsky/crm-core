import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

/** A new length of a saved line of the booking being edited (docs/resources-rental-tech.md, 8.6). */
export class ItemDurationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  itemId: string;

  @ApiProperty({ type: Number, minimum: 5, maximum: 1440 })
  @IsInt()
  @Min(5)
  @Max(1440)
  minutes: number;
}
