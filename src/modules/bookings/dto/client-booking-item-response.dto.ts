import { ApiProperty, PickType } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingItemWithAdjustments } from '../interfaces/booking-item-with-adjustments.interface.js';
import { clientItemEnd } from '../rules/client-visit-time.rules.js';
import { itemDiscount } from '../rules/booking-item-discount.rules.js';
import { BookingItemResponseDto } from './booking-item-response.dto.js';
import { ClientBookingDiscountDto } from './client-booking-discount.dto.js';
import { ClientBookingItemAbonementDto } from './client-booking-item-abonement.dto.js';

export class ClientBookingItemResponseDto extends PickType(
  BookingItemResponseDto,
  [
    'id',
    'serviceId',
    'serviceTitle',
    'serviceDuration',
    'people',
    'staffId',
    'staffName',
    'staffKind',
    'clientShare',
    'startAt',
    'endAt',
  ] as const,
) {
  @ApiPrice()
  price: string;

  @ApiPrice({
    nullable: true,
    description:
      'Price list price, the old price next to a shown discount; null without one',
  })
  listPrice: string | null;

  @ApiProperty({
    type: () => ClientBookingDiscountDto,
    nullable: true,
    description:
      'Discount shown to the client; null without one, for a promotion not shown as one and for a custom price. A visit by an abonement shows "By the abonement" in Russian for the whole price',
  })
  discount: ClientBookingDiscountDto | null;

  @ApiProperty({
    type: () => ClientBookingItemAbonementDto,
    nullable: true,
    description: 'The abonement line the service is paid with; null without one',
  })
  abonement: ClientBookingItemAbonementDto | null;

  /** `held`: visits of upcoming bookings by abonement counter id. */
  static fromBookingItem(
    item: BookingItemWithAdjustments,
    held: ReadonlyMap<string, number>,
  ): ClientBookingItemResponseDto {
    const counter = item.abonementCounter;
    const discount =
      item.customPrice === null
        ? itemDiscount(item.priceAdjustments, true)
        : null;
    const publicTitle = discount?.publicTitle ?? null;
    return Object.assign(new ClientBookingItemResponseDto(), {
      id: item.id,
      serviceId: item.serviceId,
      serviceTitle: item.serviceTitle,
      serviceDuration: item.serviceDuration,
      people: item.people,
      staffId: item.staffId,
      staffName: item.staffName,
      staffKind: item.staffKind,
      clientShare: item.clientShare,
      startAt: item.startAt,
      endAt: clientItemEnd(item),
      price: MoneyUtils.format(item.customPrice ?? item.chargedPrice),
      listPrice:
        discount !== null && publicTitle !== null
          ? MoneyUtils.format(item.listPrice)
          : null,
      discount:
        discount !== null && publicTitle !== null
          ? ClientBookingDiscountDto.fromAdjustment({
              ...discount,
              publicTitle,
            })
          : null,
      abonement:
        counter && item.abonementCounterId
          ? {
              remaining: Math.max(
                counter.balance - (held.get(item.abonementCounterId) ?? 0),
                0,
              ),
              total: counter.initialVisits,
            }
          : null,
    });
  }
}
