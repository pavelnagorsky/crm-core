import { ApiProperty } from '@nestjs/swagger';

export class DayBoardBookingDto {
  @ApiProperty({
    type: String,
    description:
      'The same in the day of every master of one visit: count visits by it',
  })
  visit: string;

  @ApiProperty({ type: String, example: '14:00' })
  time: string;

  @ApiProperty({ type: String, example: '15:30' })
  endTime: string;

  @ApiProperty({
    type: Boolean,
    description: 'A group class: `visit` is the class, not a booking',
  })
  group: boolean;

  @ApiProperty({
    type: String,
    example: 'Анна К.',
    description: 'The client, or the name of a group class',
  })
  title: string;

  @ApiProperty({
    type: String,
    example: 'Маникюр',
    description: 'The service, or the seats of a group class',
  })
  note: string;

  @ApiProperty({
    type: Boolean,
    description: 'A request without an answer that has not started',
  })
  waiting: boolean;

  @ApiProperty({ type: Boolean, description: 'The client did not come' })
  noShow: boolean;

  @ApiProperty({ type: Boolean, description: 'Already over' })
  past: boolean;
}
