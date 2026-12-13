import { ApiProperty } from '@nestjs/swagger';
import { BonusProgramView } from '../interfaces/bonus-program-view.interface.js';
import { BonusProgramDto } from './bonus-program.dto.js';

export class BonusProgramResponseDto {
  @ApiProperty({
    type: BonusProgramDto,
    nullable: true,
    description: 'null - the program was never set up.',
  })
  program: BonusProgramDto | null;

  static from(view: BonusProgramView): BonusProgramResponseDto {
    const dto = new BonusProgramResponseDto();
    dto.program = view.program ? BonusProgramDto.from(view.program, view) : null;
    return dto;
  }
}
