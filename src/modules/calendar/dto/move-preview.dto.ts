import { ApiProperty } from '@nestjs/swagger';

export class MovePreviewDto {
  @ApiProperty({
    type: Boolean,
    description: 'The visit fits at the new time, as in the calendar',
  })
  available: boolean;

  @ApiProperty({
    type: Boolean,
    description: 'The client gets a message about the move',
  })
  notifiesClient: boolean;
}
