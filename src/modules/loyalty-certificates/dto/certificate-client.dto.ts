import { ApiProperty } from '@nestjs/swagger';

/** The client a certificate is linked to. */
export class CertificateClientDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  firstName: string;

  @ApiProperty({ type: String })
  lastName: string;

  @ApiProperty({ type: String, example: '+375291112233' })
  phone: string;
}
