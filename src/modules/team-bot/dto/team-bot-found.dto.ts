import { ApiProperty } from '@nestjs/swagger';
import { FoundClientDto } from './found-client.dto.js';
import { FoundStaffDto } from './found-staff.dto.js';

export class TeamBotFoundDto {
  @ApiProperty({
    type: () => FoundClientDto,
    isArray: true,
    description: 'Up to five: those who come today first, then the latest ones',
  })
  clients: FoundClientDto[];

  @ApiProperty({ type: Number })
  totalClients: number;

  @ApiProperty({
    type: () => FoundStaffDto,
    isArray: true,
    description: 'Up to three people whose day the person may see',
  })
  staff: FoundStaffDto[];
}
