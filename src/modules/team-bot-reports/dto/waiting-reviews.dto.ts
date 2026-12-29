import { ApiProperty } from '@nestjs/swagger';

export class WaitingReviewsDto {
  @ApiProperty({ format: 'uuid' })
  locationId: string;

  @ApiProperty()
  count: number;

  @ApiProperty({ description: 'The list in the cabinet' })
  url: string;
}
