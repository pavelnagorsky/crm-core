import { ApiProperty } from '@nestjs/swagger';
import { SoldCertificate } from '../../loyalty/interfaces/sold-certificate.interface.js';

/** The certificate a CERTIFICATE line sold. */
export class OrderItemCertificateDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, example: 'K7M-4QX2' })
  code: string;

  @ApiProperty({ type: Number, example: 124 })
  serialNumber: number;

  @ApiProperty({ type: String, description: 'Public page: <frontend>/c/<token>.' })
  publicUrl: string;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2027-05-24',
    description: 'Last valid day, inclusive.',
  })
  validUntil: string;

  static from(certificate: SoldCertificate): OrderItemCertificateDto {
    return Object.assign(new OrderItemCertificateDto(), {
      id: certificate.id,
      code: certificate.code,
      serialNumber: certificate.serialNumber,
      publicUrl: certificate.publicUrl,
      validUntil: certificate.validUntil,
    });
  }
}
