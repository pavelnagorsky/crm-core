import { ApiProperty } from '@nestjs/swagger';

export class TeamBotAttentionDto {
  @ApiProperty({ format: 'uuid' })
  locationId: string;

  @ApiProperty({
    type: Number,
    description: 'Requests of all days ahead the person may answer, up to 50',
  })
  requests: number;

  @ApiProperty({
    type: Number,
    description: 'Clients who wait for an answer of this person, up to 50',
  })
  questions: number;
}
