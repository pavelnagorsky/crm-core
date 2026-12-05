import { certificateColumns } from '../../loyalty/rules/certificate-columns.rules.js';
import { ApiProperty } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import { CertificateDetailView } from '../interfaces/certificate-detail-view.interface.js';
import { CertificateIssuerDto } from './certificate-issuer.dto.js';
import { CertificateListItemDto } from './certificate-list-item.dto.js';
import { CertificateLocationDto } from './certificate-location.dto.js';

class CertificateTemplateRefDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;
}

class CertificateOrderRefDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: String, format: 'date-time' })
  occurredAt: Date;
}

class CertificateSellerDto {
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  staffId: string | null;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;
}

/** The card of a certificate. */
export class CertificateDto extends CertificateListItemDto {
  @ApiProperty({ type: String, description: '<frontend>/c/<publicToken>.' })
  publicUrl: string;

  @ApiProperty({ type: Boolean })
  allLocations: boolean;

  @ApiProperty({
    type: () => CertificateLocationDto,
    isArray: true,
    description:
      'Every location it is valid at now, for a certificate valid everywhere too (for the blank).',
  })
  locations: CertificateLocationDto[];

  @ApiProperty({
    type: String,
    description: 'How it is redeemed, printed on the blank.',
  })
  terms: string;

  @ApiProperty({ type: () => CertificateTemplateRefDto, nullable: true })
  template: CertificateTemplateRefDto | null;

  @ApiProperty({ type: () => CertificateOrderRefDto, description: 'The sale.' })
  order: CertificateOrderRefDto;

  @ApiProperty({ type: () => CertificateSellerDto })
  seller: CertificateSellerDto;

  @ApiProperty({
    enum: PaymentMethod,
    enumName: 'PaymentMethod',
    isArray: true,
    description: 'How the sale was paid.',
  })
  paymentMethods: PaymentMethod[];

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  voidedAt: Date | null;

  @ApiProperty({ type: String, nullable: true })
  voidReason: string | null;

  @ApiProperty({ type: () => CertificateIssuerDto })
  issuer: CertificateIssuerDto;

  static fromView(this: void, view: CertificateDetailView): CertificateDto {
    const { row } = view;
    const dto = CertificateListItemDto.fillListItem(
      new CertificateDto(),
      row,
      view.now,
    );
    dto.publicUrl = view.publicUrl;
    dto.allLocations = certificateColumns(row).allLocations;
    dto.locations = view.locations.map((location) => ({ ...location }));
    dto.terms = certificateColumns(row).terms;
    dto.template = row.template
      ? { id: row.template.id, name: row.template.name }
      : null;
    dto.order = {
      id: row.order.id,
      locationId: row.order.locationId,
      occurredAt: row.order.occurredAt,
    };
    dto.seller = {
      staffId: row.seller?.id ?? null,
      name: row.seller?.name ?? null,
    };
    dto.paymentMethods = view.paymentMethods;
    dto.voidedAt = row.voidedAt;
    dto.voidReason = row.voidReason;
    dto.issuer = CertificateIssuerDto.fromView(view.issuer);
    return dto;
  }
}
