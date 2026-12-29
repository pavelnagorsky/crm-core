import { ApiProperty } from '@nestjs/swagger';
import { ShownPhoneDto } from './shown-phone.dto.js';

export class FoundClientDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Анна Ковалёва' })
  name: string;

  @ApiProperty({ type: () => ShownPhoneDto })
  phone: ShownPhoneDto;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-11-12',
    description: 'Day of the last visit; null: no visits',
  })
  lastVisit: string | null;
}
