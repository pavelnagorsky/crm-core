import { ApiProperty } from '@nestjs/swagger';
import { InviteReasonDto } from './invite-reason.dto.js';

export class InviteClientDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Анна Ковалёва' })
  name: string;

  @ApiProperty({ example: 'Ольга', description: 'Their master, free that day' })
  staffName: string;

  @ApiProperty({ type: () => InviteReasonDto })
  reason: InviteReasonDto;
}
