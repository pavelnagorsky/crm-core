import { ApiProperty } from '@nestjs/swagger';

export class WaitlistJoinedResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({
    type: String,
    description: 'Bearer token of GET public/waitlist/me',
  })
  token: string;

  @ApiProperty({
    type: String,
    description: 'The waitlist page of the guest: /booking/waitlist#token=',
  })
  statusUrl: string;

  @ApiProperty({ type: Number, description: 'Place in line, from 1' })
  position: number;
}
