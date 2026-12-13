import { ApiProperty } from '@nestjs/swagger';
import { BonusReach } from '../interfaces/bonus-reach.interface.js';

export class BonusReachDto {
  @ApiProperty({ type: Number, description: 'Clients of the brand with active purchases over 12 months.' })
  clients: number;

  @ApiProperty({ type: Number, description: 'Of them with an email.' })
  withEmail: number;

  @ApiProperty({ type: Number, description: 'Active locations of the brand.' })
  locations: number;

  @ApiProperty({
    type: Number,
    description: 'Locations with a connected SMS service and at least one SMS about bonuses and levels on.',
  })
  smsLocations: number;

  static from(reach: BonusReach): BonusReachDto {
    return { ...reach };
  }
}
