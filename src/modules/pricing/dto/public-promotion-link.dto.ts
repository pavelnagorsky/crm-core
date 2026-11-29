import { ApiProperty } from '@nestjs/swagger';
import { PublicPromotionLinkView } from '../interfaces/public-promotion-link-view.interface.js';
import { PublicPromotionDto } from './public-promotion.dto.js';

/** A promotion opened by its shared link. */
export class PublicPromotionLinkDto extends PublicPromotionDto {
  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'The sent code is the code of the promotion. Null when the promotion has no code or no code was sent.',
  })
  codeMatches: boolean | null;

  @ApiProperty({ type: Boolean, description: 'The total limit is used up.' })
  usedUp: boolean;

  @ApiProperty({
    type: Boolean,
    description: 'False when only the administrator can apply it.',
  })
  online: boolean;

  static fromLinkView(view: PublicPromotionLinkView): PublicPromotionLinkDto {
    const dto = PublicPromotionDto.fill(new PublicPromotionLinkDto(), view);
    dto.codeMatches = view.codeMatches;
    dto.usedUp = view.usedUp;
    dto.online = view.online;
    return dto;
  }
}
