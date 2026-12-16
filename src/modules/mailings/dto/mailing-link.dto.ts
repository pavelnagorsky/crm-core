import { ApiProperty } from '@nestjs/swagger';
import { MailingLinkPromotionDto } from './mailing-link-promotion.dto.js';
import { MailingLinkUtmDto } from './mailing-link-utm.dto.js';

/** Where `/r/<code>` leads: the booking page with an optional choice (docs/mailings-api.md, section 6). */
export class MailingLinkDto {
  @ApiProperty({
    type: String,
    description: 'Path after /b/: `slug` of a location page or `slug/bookingSlug` in a network page',
  })
  path: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  serviceId: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  staffId: string | null;

  @ApiProperty({ type: MailingLinkPromotionDto, nullable: true })
  promotion: MailingLinkPromotionDto | null;

  @ApiProperty({ type: MailingLinkUtmDto })
  utm: MailingLinkUtmDto;
}
