import { ApiProperty } from '@nestjs/swagger';
import {
  IsDateString,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { ApiPercent } from '../../../shared/decorators/api-decimal.decorator.js';
import { IsPhone } from '../../../shared/decorators/is-phone.decorator.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { CanonicalAmount } from '../../../shared/transforms/canonical-amount.transform.js';
import { TRAFFIC_DETAIL_MAX_LENGTH } from '../../booking-traffic/constants/traffic-limits.constants.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';

import { CLIENT_NOTES_LENGTH } from '../constants/client-notes.constants.js';

export class UpdateClientDto {
  @ApiProperty({ type: String, maxLength: 100 })
  @IsString()
  @MaxLength(100)
  firstName: string;

  @ApiProperty({ type: String, maxLength: 100 })
  @IsString()
  @MaxLength(100)
  lastName: string;

  @IsPhone()
  phone: string;

  @ApiProperty({ type: String, required: false, nullable: true })
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiProperty({
    type: String,
    format: 'date',
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @ApiProperty({ type: String, maxLength: 20, required: false, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  gender?: string;

  @ApiProperty({
    type: String,
    maxLength: CLIENT_NOTES_LENGTH,
    required: false,
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(CLIENT_NOTES_LENGTH)
  notes?: string;

  @ApiProperty({
    enum: TrafficSource,
    enumName: 'TrafficSource',
    required: false,
    nullable: true,
    description:
      'Where the client came from. Omit to keep, null to clear (also clears the detail). A changed source without a detail clears the detail.',
  })
  @IsOptional()
  @IsEnum(TrafficSource)
  acquisitionSource?: TrafficSource | null;

  @ApiProperty({
    type: String,
    maxLength: TRAFFIC_DETAIL_MAX_LENGTH,
    required: false,
    nullable: true,
    description:
      'Source detail. Omit to keep (unless the source changes), null to clear. Needs a source (400 TRAFFIC_SOURCE_DETAIL_WITHOUT_SOURCE).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(TRAFFIC_DETAIL_MAX_LENGTH)
  acquisitionSourceDetail?: string | null;

  @ApiPercent({
    required: false,
    nullable: true,
    example: '10.00',
    description:
      'Personal discount on services, percent above 0 and up to 100 (docs/pricing-stage7-api.md). Omit to keep, null to clear.',
  })
  @IsOptional()
  @CanonicalAmount()
  @Matches(regularExpressions.positivePercent, {
    message:
      'servicesDiscountPercent must be above 0 and at most 100 with at most 2 decimal places',
  })
  servicesDiscountPercent?: string | null;

  @ApiPercent({
    required: false,
    nullable: true,
    example: '10.00',
    description:
      'Personal discount on products, percent above 0 and up to 100 (docs/pricing-stage7-api.md). Omit to keep, null to clear.',
  })
  @IsOptional()
  @CanonicalAmount()
  @Matches(regularExpressions.positivePercent, {
    message:
      'productsDiscountPercent must be above 0 and at most 100 with at most 2 decimal places',
  })
  productsDiscountPercent?: string | null;

  @ApiProperty({
    type: String,
    format: 'uuid',
    required: false,
    nullable: true,
    description:
      'Who referred the client: another client of the brand, only with acquisitionSource REFERRAL; another source clears it (docs/loyalty-stage2-api.md, section 7). Omit to keep, null to clear. 400 REFERRAL_INVALID with reason SELF, OTHER_BRAND or SOURCE.',
  })
  @IsOptional()
  @IsUUID()
  referredById?: string | null;
}
