import { ApiProperty } from '@nestjs/swagger';
import { CertificateRow } from '../interfaces/certificate-row.interface.js';
import { CertificateBriefDto } from './certificate-brief.dto.js';
import { CertificateLocationRefDto } from './certificate-location-ref.dto.js';

/** A row of the certificate list and of the client card. */
export class CertificateListItemDto extends CertificateBriefDto {
  @ApiProperty({ type: String, format: 'date-time', description: 'When it was sold.' })
  issuedAt: Date;

  @ApiProperty({ type: () => CertificateLocationRefDto })
  soldLocation: CertificateLocationRefDto;

  static fillListItem<T extends CertificateListItemDto>(
    dto: T,
    row: CertificateRow,
    now: Date,
  ): T {
    CertificateBriefDto.fill(dto, row, now);
    dto.issuedAt = row.issuedAt;
    dto.soldLocation = { id: row.soldLocation.id, name: row.soldLocation.name };
    return dto;
  }

  static fromRow(
    this: void,
    row: CertificateRow,
    now: Date,
  ): CertificateListItemDto {
    return CertificateListItemDto.fillListItem(new CertificateListItemDto(), row, now);
  }
}
