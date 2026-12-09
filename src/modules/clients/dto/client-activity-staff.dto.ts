import { ApiProperty } from '@nestjs/swagger';

/** A master as the visit recorded them. */
export class ClientActivityStaffDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, description: 'The name on the visit' })
  name: string;
}
