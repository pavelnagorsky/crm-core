import { ApiProperty } from '@nestjs/swagger';

/** A master, a category or a location on a button. */
export class DraftNamedDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  name: string;
}
