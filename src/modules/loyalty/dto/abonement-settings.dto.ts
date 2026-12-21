import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class AbonementSettingsDto {
  @ApiProperty({
    type: Boolean,
    description:
      'A no-show writes off a visit: applies to no-shows marked after the save.',
  })
  @IsBoolean()
  noShowWritesOff: boolean;
}
