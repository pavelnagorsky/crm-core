import { ApiProperty } from '@nestjs/swagger';
import { AbonementCounterMode, PaymentMethod } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AbonementDetailView } from '../interfaces/abonement-detail-view.interface.js';
import { AbonementFreezeInfoDto } from './abonement-freeze-info.dto.js';
import { AbonementListItemDto } from './abonement-list-item.dto.js';
import { AbonementLocationDto } from './abonement-location.dto.js';
import { AbonementOrderRefDto } from './abonement-order-ref.dto.js';
import { AbonementRefDto } from './abonement-ref.dto.js';
import { AbonementSellerDto } from './abonement-seller.dto.js';
import { AbonementUpcomingDto } from './abonement-upcoming.dto.js';

/** The card of an abonement. */
export class AbonementDto extends AbonementListItemDto {
  @ApiProperty({ type: () => AbonementRefDto, nullable: true })
  template: AbonementRefDto | null;

  @ApiProperty({ enum: AbonementCounterMode, enumName: 'AbonementCounterMode' })
  counterMode: AbonementCounterMode;

  @ApiProperty({
    type: () => AbonementLocationDto,
    isArray: true,
    description: 'Where it works now: the live composition of the template (removed after the sale stays).',
  })
  locations: AbonementLocationDto[];

  @ApiProperty({ type: () => AbonementFreezeInfoDto })
  freeze: AbonementFreezeInfoDto;

  @ApiProperty({ type: () => AbonementOrderRefDto, description: 'The sale.' })
  order: AbonementOrderRefDto;

  @ApiProperty({ type: () => AbonementSellerDto })
  seller: AbonementSellerDto;

  @ApiProperty({ enum: PaymentMethod, enumName: 'PaymentMethod', isArray: true, description: 'How the sale was paid.' })
  paymentMethods: PaymentMethod[];

  @ApiProperty({
    type: () => AbonementUpcomingDto,
    isArray: true,
    description: 'Bookings holding its visits (not completed yet, or completed and not written off yet), earliest first.',
  })
  upcoming: AbonementUpcomingDto[];

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  voidedAt: Date | null;

  @ApiProperty({ type: String, nullable: true })
  voidReason: string | null;

  @ApiProperty({ type: String, nullable: true, example: '135.00', description: 'Money given back by the refund; null without.' })
  refundAmount: string | null;

  static fillDetail<T extends AbonementDto>(dto: T, view: AbonementDetailView): T {
    const { row } = view;
    AbonementListItemDto.fillListItem(dto, view);
    const counted = row.freezes.filter((freeze) => freeze.days > 0);
    dto.template = row.abonement?.template
      ? { id: row.abonement.template.id, name: row.abonement.template.name }
      : null;
    dto.counterMode = row.abonement?.counterMode ?? AbonementCounterMode.SHARED;
    dto.locations = view.locations.map((location) => ({
      id: location.id,
      name: location.name,
      levels: location.levels.map((level) => ({ ...level })),
      services: location.services.map((service) => ({ ...service })),
    }));
    dto.freeze = {
      maxTimes: row.abonement?.freezeMaxTimes ?? 0,
      maxDays: row.abonement?.freezeMaxDays ?? 0,
      usedTimes: counted.length,
      usedDays: counted.reduce((sum, freeze) => sum + freeze.days, 0),
      items: row.freezes.map((freeze) => ({
        id: freeze.id,
        startDate: TimeUtils.dateOnlyStr(freeze.startDate),
        endDate: TimeUtils.dateOnlyStr(freeze.endDate),
        days: freeze.days,
        reason: freeze.reason,
      })),
    };
    dto.order = {
      id: row.order.id,
      locationId: row.order.locationId,
      occurredAt: row.order.occurredAt,
    };
    dto.seller = { staffId: row.seller?.id ?? null, name: row.seller?.name ?? null };
    dto.paymentMethods = view.paymentMethods;
    dto.upcoming = view.upcoming.map((item) => ({
      bookingId: item.bookingId,
      startAt: item.startAt,
      serviceTitle: item.serviceTitle,
      staffName: item.staffName,
      locationName: item.locationName,
    }));
    dto.voidedAt = row.voidedAt;
    dto.voidReason = row.voidReason;
    dto.refundAmount = view.refundAmount ? MoneyUtils.format(view.refundAmount) : null;
    return dto;
  }

  static fromView(this: void, view: AbonementDetailView): AbonementDto {
    return AbonementDto.fillDetail(new AbonementDto(), view);
  }
}
