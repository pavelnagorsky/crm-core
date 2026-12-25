import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';

export class ConfirmActionDto {
  @ApiProperty({ type: Number, description: 'The place of the button' })
  @IsInt()
  @Min(0)
  @Max(2)
  index: number;
}
