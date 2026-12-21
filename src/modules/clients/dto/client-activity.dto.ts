import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientActivitySegment } from '../enums/client-activity-segment.enum.js';
import { ClientListEntry } from '../interfaces/client-list-entry.interface.js';
import { ageOn, nextBirthday } from '../rules/birth-month-day.rules.js';
import { sleepingDays } from '../rules/client-segment.rules.js';
import { ClientActivityStaffDto } from './client-activity-staff.dto.js';
import { ClientSpendDto } from './client-spend.dto.js';

/** Visits, money and birthday of a client for the list columns, counted on `today`. */
export class ClientActivityDto {
  @ApiProperty({ type: Number, description: 'Completed visits in the active locations' })
  visitsCount: number;

  @ApiProperty({ type: Date, nullable: true })
  lastVisitAt: Date | null;

  @ApiProperty({
    type: Date,
    nullable: true,
    description: 'Start of the nearest PENDING or CONFIRMED booking',
  })
  nextBookingAt: Date | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  nextBookingId: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  nextBookingLocationId: string | null;

  @ApiProperty({
    type: () => ClientActivityStaffDto,
    nullable: true,
    description: 'The master of the first service of the last visit',
  })
  lastStaff: ClientActivityStaffDto | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The master with the most completed visits; on a tie the one seen later',
  })
  favouriteStaffId: string | null;

  @ApiProperty({
    type: () => ClientSpendDto,
    nullable: true,
    description: 'Spent in the requested currency; null without currency or without money in it',
  })
  spend: ClientSpendDto | null;

  @ApiProperty({
    enum: ClientActivitySegment,
    enumName: 'ClientActivitySegment',
    description:
      'One segment, checked in this order: GONE (no future booking, last visit 180 days ago or earlier), NEW (first visit in the last 30 days, never for imported clients), SLEEPING (no future booking, two own intervals since the last visit; with one or two visits 60 days at least), REGULAR (3 visits or more), ONE_TIME (1-2 visits). NO_VISITS - no completed visit',
  })
  segment: ClientActivitySegment;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Days since the last visit of a SLEEPING or GONE client; null for the others',
  })
  sleepingDays: number | null;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description:
      'The next birthday from today, today included, YYYY-MM-DD; 29 February is the 28th in other years',
  })
  nextBirthday: string | null;

  @ApiProperty({ type: Number, nullable: true, description: 'Full years on today' })
  age: number | null;

  static fromEntry(entry: ClientListEntry, today: string): ClientActivityDto {
    const { activity, client } = entry;
    const dto = new ClientActivityDto();
    dto.visitsCount = activity?.visitsCount ?? 0;
    dto.lastVisitAt = activity?.lastVisitAt ?? null;
    dto.nextBookingAt = activity?.nextBookingAt ?? null;
    dto.nextBookingId = activity?.nextBookingId ?? null;
    dto.nextBookingLocationId = activity?.nextBookingLocationId ?? null;
    dto.lastStaff =
      activity?.lastStaffId && activity.lastStaffName !== null
        ? { id: activity.lastStaffId, name: activity.lastStaffName }
        : null;
    dto.favouriteStaffId = activity?.favouriteStaffId ?? null;
    dto.spend = entry.spend
      ? {
          amount: MoneyUtils.format(entry.spend.total),
          currency: entry.spend.currency,
        }
      : null;
    dto.segment = entry.segment;
    dto.sleepingDays = sleepingDays(
      activity?.lastVisitDay ? TimeUtils.dateOnlyStr(activity.lastVisitDay) : null,
      entry.segment,
      today,
    );
    dto.nextBirthday = nextBirthday(client.birthDate, today);
    dto.age = ageOn(client.birthDate, today);
    return dto;
  }
}
