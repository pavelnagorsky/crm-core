import { PickType } from '@nestjs/swagger';
import { PublicLoyaltyLevelDto } from '../../loyalty-public/dto/public-loyalty-level.dto.js';

/** The level; what it gives is in the bonus. */
export class GuestLevelDto extends PickType(PublicLoyaltyLevelDto, [
  'name',
  'reviewOn',
] as const) {}
