import { certificateColumns } from '../../loyalty/rules/certificate-columns.rules.js';
import { ApiProperty } from '@nestjs/swagger';
import { LoyaltyAccountStatus } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { formatCertificateCode } from '../../loyalty/rules/certificate-code.rules.js';
import { isAccountExpiringSoon } from '../../loyalty/rules/certificate-validity.rules.js';
import { CertificateRow } from '../interfaces/certificate-row.interface.js';
import { CertificateClientDto } from './certificate-client.dto.js';

/** A certificate as the payment window, the lookup and the lists show it. */
export class CertificateBriefDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({
    type: String,
    example: 'K7M-4QX2',
    description: 'Displayed code.',
  })
  code: string;

  @ApiProperty({ type: Number, description: 'Number in the brand, from 1.' })
  serialNumber: number;

  @ApiProperty({
    type: String,
    description: 'Name of the template when it was sold.',
  })
  name: string;

  @ApiProperty({ enum: LoyaltyAccountStatus, enumName: 'LoyaltyAccountStatus' })
  status: LoyaltyAccountStatus;

  @ApiProperty({
    type: Boolean,
    description:
      'ACTIVE with at most 14 days left in the zone of the sale location.',
  })
  expiringSoon: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'The last reminder about the expiry sent by staff; null if none. Automatic notices are not counted.',
  })
  remindedAt: Date | null;

  @ApiProperty({ type: String, example: '50.00' })
  initialAmount: string;

  @ApiProperty({ type: String, example: '35.00' })
  balance: string;

  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({ type: String, format: 'date', description: 'Last valid day.' })
  validUntil: string;

  @ApiProperty({ type: Boolean })
  forServices: boolean;

  @ApiProperty({ type: Boolean })
  forProducts: boolean;

  @ApiProperty({ type: () => CertificateClientDto, nullable: true })
  client: CertificateClientDto | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  clientLinkedAt: Date | null;

  static fill<T extends CertificateBriefDto>(
    dto: T,
    row: CertificateRow,
    now: Date,
  ): T {
    dto.id = row.id;
    dto.code = formatCertificateCode(row.code ?? '');
    dto.serialNumber = row.serialNumber ?? 0;
    dto.name = row.name;
    dto.status = row.status;
    dto.expiringSoon = isAccountExpiringSoon(row, now);
    dto.remindedAt = row.expiryReminderSentAt;
    dto.initialAmount = MoneyUtils.format(row.initialAmount);
    dto.balance = MoneyUtils.format(row.balance);
    dto.currency = row.currency;
    const columns = certificateColumns(row);
    dto.validUntil = TimeUtils.dateOnlyStr(columns.validUntil);
    dto.forServices = columns.forServices;
    dto.forProducts = columns.forProducts;
    dto.client = row.client
      ? {
          id: row.client.id,
          firstName: row.client.firstName,
          lastName: row.client.lastName,
          phone: row.client.phone,
        }
      : null;
    dto.clientLinkedAt = row.clientLinkedAt;
    return dto;
  }

  static fromRow(
    this: void,
    row: CertificateRow,
    now: Date,
  ): CertificateBriefDto {
    return CertificateBriefDto.fill(new CertificateBriefDto(), row, now);
  }
}
