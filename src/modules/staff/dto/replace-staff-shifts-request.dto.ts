import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsUUID,
} from 'class-validator';
import { ReplaceShiftsRequestDto } from './replace-shifts-request.dto.js';

/** The same shifts for several staff members of a location: the schedule template of the launch screen. */
export class ReplaceStaffShiftsRequestDto extends ReplaceShiftsRequestDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    isArray: true,
    minItems: 1,
    maxItems: 100,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  staffIds: string[];
}
