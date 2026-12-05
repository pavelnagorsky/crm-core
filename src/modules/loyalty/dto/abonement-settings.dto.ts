import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

export class AbonementSettingsDto {
  @ApiProperty({
    type: Boolean,
    description:
      '«Неявка списывает визит»: applies to no-shows marked after the save.',
  })
  @IsBoolean()
  noShowWritesOff: boolean;
}
