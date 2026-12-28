import { ApiProperty, PickType } from '@nestjs/swagger';
import { IsDateString } from 'class-validator';
import { CreateClientDto } from '../../clients/dto/create-client.dto.js';

export class HistoryClientDto extends PickType(CreateClientDto, [
  'firstName',
  'lastName',
  'phone',
  'birthDate',
  'gender',
  'notes',
] as const) {
  @ApiProperty({ type: String, format: 'date-time', description: 'When the salon got to know them.' })
  @IsDateString()
  at: string;
}
