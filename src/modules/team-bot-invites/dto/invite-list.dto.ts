import { ApiProperty } from '@nestjs/swagger';
import { InviteList } from '../interfaces/invite-list.interface.js';
import { InviteClientDto } from './invite-client.dto.js';
import { InviteStaffDto } from './invite-staff.dto.js';

export class InviteListDto {
  @ApiProperty({ format: 'date', description: 'Today for a past day' })
  day: string;

  @ApiProperty({ format: 'date' })
  today: string;

  @ApiProperty({
    type: () => InviteStaffDto,
    isArray: true,
    description: 'People with free time of at least 30 minutes',
  })
  staff: InviteStaffDto[];

  @ApiProperty({
    type: () => InviteClientDto,
    isArray: true,
    description: 'Up to 5 from `from`',
  })
  clients: InviteClientDto[];

  @ApiProperty()
  total: number;

  static from(list: InviteList): InviteListDto {
    const { day, today, staff, total } = list;
    return {
      day,
      today,
      staff,
      total,
      clients: list.clients.map(
        ({ id, name, staff: { name: staffName }, reason }) => ({
          id,
          name,
          staffName,
          reason,
        }),
      ),
    };
  }
}
