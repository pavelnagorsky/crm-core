import { ApiProperty } from '@nestjs/swagger';
import { FileResponseDto } from '../../../shared/dto/file-response.dto.js';
import { CertificateIssuerView } from '../interfaces/certificate-issuer-view.interface.js';

/** Who issued the certificate: the brand and its requisites for the blank. */
export class CertificateIssuerDto {
  @ApiProperty({ type: String })
  brandName: string;

  @ApiProperty({ type: () => FileResponseDto, nullable: true })
  logo: FileResponseDto | null;

  @ApiProperty({ type: String, nullable: true })
  legalName: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Taxpayer number (UNP in Belarus).' })
  taxId: string | null;

  @ApiProperty({ type: String, nullable: true })
  legalAddress: string | null;

  static fromView(this: void, view: CertificateIssuerView): CertificateIssuerDto {
    return {
      brandName: view.brandName,
      logo: view.logo ? FileResponseDto.fromEntity(view.logo) : null,
      legalName: view.legalName,
      taxId: view.taxId,
      legalAddress: view.legalAddress,
    };
  }
}
