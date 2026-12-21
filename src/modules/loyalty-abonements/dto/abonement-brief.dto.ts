import { ApiProperty } from '@nestjs/swagger';
import { LoyaltyAccountStatus } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import {
  certificateToday,
  isAccountExpiringSoon,
} from '../../loyalty/rules/certificate-validity.rules.js';
import { AbonementRowView } from '../interfaces/abonement-row-view.interface.js';
import { AbonementClientDto } from './abonement-client.dto.js';
import { AbonementCounterDto } from './abonement-counter.dto.js';

/** An abonement as the lists, the booking window and the client card show it. */
export class AbonementBriefDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: Number, description: 'Number in the brand, from 1, shown padded to six digits: 000031.' })
  serialNumber: number;

  @ApiProperty({ type: String, description: 'Name of the template when it was sold.' })
  name: string;

  @ApiProperty({ enum: LoyaltyAccountStatus, enumName: 'LoyaltyAccountStatus' })
  status: LoyaltyAccountStatus;

  @ApiProperty({ type: Number })
  initialVisits: number;

  @ApiProperty({ type: Number })
  balance: number;

  @ApiProperty({ type: Number, description: 'Held by bookings; free = balance - reserved.' })
  reserved: number;

  @ApiProperty({ type: () => AbonementCounterDto, isArray: true })
  counters: AbonementCounterDto[];

  @ApiProperty({ type: String, example: '450.00' })
  price: string;

  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({ type: Boolean, description: 'The term has not started (ON_FIRST_VISIT before the first visit).' })
  notStarted: boolean;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'ON_FIRST_VISIT: the last day before the term starts by itself.',
  })
  startDeadline: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  validFrom: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'Last valid day; null before the start.' })
  validUntil: string | null;

  @ApiProperty({ type: Boolean, description: 'ACTIVE with at most 14 days left in the zone of the sale location.' })
  expiringSoon: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'The last reminder about the expiry sent by staff; null if none. Automatic notices are not counted.',
  })
  remindedAt: Date | null;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'Last day of the freeze over today.' })
  frozenUntil: string | null;

  @ApiProperty({ type: () => AbonementClientDto, nullable: true })
  client: AbonementClientDto | null;

  static fill<T extends AbonementBriefDto>(dto: T, view: AbonementRowView): T {
    const { row, reserved, now } = view;
    const day = (date: Date | null | undefined) =>
      date ? TimeUtils.dateOnlyStr(date) : null;
    const today = certificateToday(now, row.timezone);
    const frozen = row.freezes.find(
      (freeze) =>
        freeze.days > 0 &&
        day(freeze.startDate)! <= today &&
        day(freeze.endDate)! >= today,
    );
    const active = row.status === LoyaltyAccountStatus.ACTIVE;
    dto.id = row.id;
    dto.serialNumber = row.serialNumber ?? 0;
    dto.name = row.name;
    dto.status = row.status;
    dto.initialVisits = row.initialAmount.toNumber();
    dto.balance = row.balance.toNumber();
    dto.counters = row.counters.map((counter) => ({
      id: counter.id,
      title: counter.title,
      initialVisits: counter.initialVisits,
      balance: counter.balance,
      reserved: active ? Math.min(counter.balance, reserved.get(counter.id) ?? 0) : 0,
      visitPrice: MoneyUtils.format(counter.visitPrice),
    }));
    dto.reserved = dto.counters.reduce((sum, counter) => sum + counter.reserved, 0);
    dto.price = MoneyUtils.format(row.abonement?.price ?? 0);
    dto.currency = row.currency;
    dto.notStarted = active && !row.abonement?.validFrom;
    dto.startDeadline = day(row.abonement?.startDeadline);
    dto.validFrom = day(row.abonement?.validFrom);
    dto.validUntil = day(row.validUntil);
    dto.expiringSoon = isAccountExpiringSoon(row, now);
    dto.remindedAt = row.expiryReminderSentAt;
    dto.frozenUntil = active && frozen ? day(frozen.endDate) : null;
    dto.client = row.client
      ? {
          id: row.client.id,
          firstName: row.client.firstName,
          lastName: row.client.lastName,
          phone: row.client.phone,
        }
      : null;
    return dto;
  }
}
