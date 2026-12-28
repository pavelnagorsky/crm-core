import { ApiProperty } from '@nestjs/swagger';
import { BrandWithoutSubscription } from '../interfaces/brand-without-subscription.interface.js';
import { SubscriptionOwnerDto } from './subscription-owner.dto.js';

export class BrandWithoutSubscriptionDto {
  @ApiProperty({ format: 'uuid' })
  brandId: string;

  @ApiProperty()
  brandName: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  @ApiProperty({
    type: () => SubscriptionOwnerDto,
    isArray: true,
    description: 'The earliest first',
  })
  owners: SubscriptionOwnerDto[];

  static fromEntity(
    entity: BrandWithoutSubscription,
  ): BrandWithoutSubscriptionDto {
    return Object.assign(new BrandWithoutSubscriptionDto(), {
      brandId: entity.brandId,
      brandName: entity.brandName,
      createdAt: entity.createdAt,
      owners: entity.owners.map(SubscriptionOwnerDto.fromContact),
    });
  }
}
