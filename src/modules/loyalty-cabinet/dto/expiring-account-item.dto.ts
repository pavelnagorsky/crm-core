import { ApiProperty } from '@nestjs/swagger';
import { LoyaltyAccountType } from '@prisma/client';
import { ExpiringAccountRow } from '../interfaces/expiring-account-row.interface.js';

export class ExpiringAccountItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  accountId: string;

  @ApiProperty({ enum: LoyaltyAccountType, enumName: 'LoyaltyAccountType' })
  type: LoyaltyAccountType;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  clientId: string | null;

  @ApiProperty({ type: String, nullable: true })
  clientName: string | null;

  @ApiProperty({ type: String, nullable: true })
  clientPhone: string | null;

  @ApiProperty({ type: String, description: 'The name of an abonement; the code of a certificate.' })
  title: string;

  @ApiProperty({ type: Number, nullable: true, description: 'Abonement only.' })
  visitsLeft: number | null;

  @ApiProperty({ type: Number, description: 'Money of a certificate; visits of an abonement.' })
  balance: number;

  @ApiProperty({ type: String, example: '2026-12-20', description: 'The last valid day.' })
  validUntil: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'The last manual reminder. Automatic notices are not counted.',
  })
  remindedAt: string | null;

  @ApiProperty({ type: Boolean })
  hasPhone: boolean;

  static fromRow(row: ExpiringAccountRow): ExpiringAccountItemDto {
    return {
      accountId: row.accountId,
      type: row.type,
      clientId: row.clientId,
      clientName: row.clientName,
      clientPhone: row.clientPhone,
      title: row.title,
      visitsLeft: row.visitsLeft,
      balance: row.balance.toNumber(),
      validUntil: row.validUntil,
      remindedAt: row.remindedAt?.toISOString() ?? null,
      hasPhone: row.hasPhone,
    };
  }
}
