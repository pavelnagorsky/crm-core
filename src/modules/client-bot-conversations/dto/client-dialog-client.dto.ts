import { ApiProperty } from '@nestjs/swagger';

/** The card of the person in the client base. */
export class ClientDialogClientDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: String })
  firstName: string;

  @ApiProperty({ type: String, nullable: true })
  lastName: string | null;

  @ApiProperty({
    type: Boolean,
    description: 'Tied by staff; false: found by the phone',
  })
  isLinked: boolean;
}
