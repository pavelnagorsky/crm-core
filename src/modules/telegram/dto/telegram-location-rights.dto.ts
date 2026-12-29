import { ApiProperty } from '@nestjs/swagger';

export class TelegramLocationRightsDto {
  @ApiProperty({
    type: String,
    enum: ['ALL', 'OWN'],
    nullable: true,
    description: 'All bookings, own ones, or none',
  })
  bookings: 'ALL' | 'OWN' | null;

  @ApiProperty({
    description: 'Has a staff card here and may close own time',
  })
  closeOwnTime: boolean;

  @ApiProperty({
    description:
      'calendar.blocks: closes the time of anyone and of the location',
  })
  closeAnyTime: boolean;

  @ApiProperty({ description: 'analytics.location' })
  revenue: boolean;

  @ApiProperty({ description: 'The list of clients' })
  clients: boolean;

  @ApiProperty({
    description: 'Creates and changes bookings, at least own ones',
  })
  book: boolean;

  @ApiProperty({ description: 'Books clients to any master' })
  bookAnyone: boolean;

  @ApiProperty({ description: '«Кого позвать»: all bookings and the clients' })
  invite: boolean;

  @ApiProperty({
    description: '«Мой заработок»: has a staff card here and sees own pay',
  })
  earnings: boolean;

  @ApiProperty({ description: '«Что заканчивается»: the stock' })
  stock: boolean;
}
