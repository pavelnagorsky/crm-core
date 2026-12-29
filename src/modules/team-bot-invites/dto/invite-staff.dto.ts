import { ApiProperty } from '@nestjs/swagger';
import { InviteWindowDto } from './invite-window.dto.js';

export class InviteStaffDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Ольга' })
  name: string;

  @ApiProperty({ type: () => InviteWindowDto, isArray: true })
  free: InviteWindowDto[];
}
