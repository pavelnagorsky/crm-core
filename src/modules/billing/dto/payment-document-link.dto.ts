import { ApiProperty } from '@nestjs/swagger';
import { SignedFileUrl } from '../../files/interfaces/signed-file-url.interface.js';

export class PaymentDocumentLinkDto {
  @ApiProperty({ description: 'Opens the file without a sign-in' })
  url: string;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt: Date;

  static of({ url, expiresAt }: SignedFileUrl): PaymentDocumentLinkDto {
    return Object.assign(new PaymentDocumentLinkDto(), { url, expiresAt });
  }
}
