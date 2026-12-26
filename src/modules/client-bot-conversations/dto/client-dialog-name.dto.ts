import { ApiProperty } from '@nestjs/swagger';

/** A location or a person of the salon. */
export class ClientDialogNameDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: String })
  name: string;
}
