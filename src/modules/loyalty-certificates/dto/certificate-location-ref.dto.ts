import { ApiProperty } from '@nestjs/swagger';

/** A location by id and name. */
export class CertificateLocationRefDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;
}
