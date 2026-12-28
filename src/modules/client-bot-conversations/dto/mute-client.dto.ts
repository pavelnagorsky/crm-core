import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

/** «Не отвечать этому человеку». */
export class MuteClientDto {
  @ApiProperty({ type: Boolean })
  @IsBoolean()
  muted: boolean;
}
