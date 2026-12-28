import { ApiProperty } from '@nestjs/swagger';
import { PlatformUserCard } from '../interfaces/platform-user-card.interface.js';
import { PlatformUserCardBusinessDto } from './platform-user-card-business.dto.js';
import { PlatformUserChannelDto } from './platform-user-channel.dto.js';
import { PlatformUserDto } from './platform-user.dto.js';

export class PlatformUserCardDto extends PlatformUserDto {
  @ApiProperty({ type: String, nullable: true })
  firstName: string | null;

  @ApiProperty({ type: String, nullable: true })
  lastName: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  emailVerifiedAt: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  phoneVerifiedAt: Date | null;

  @ApiProperty({ type: String, nullable: true })
  signUpSourceDetail: string | null;

  @ApiProperty({ type: String, nullable: true })
  signUpCampaign: string | null;

  @ApiProperty({ type: () => PlatformUserChannelDto })
  telegram: PlatformUserChannelDto;

  @ApiProperty({ type: () => PlatformUserChannelDto })
  ai: PlatformUserChannelDto;

  @ApiProperty({
    type: () => PlatformUserCardBusinessDto,
    isArray: true,
    description: 'Deleted businesses included, last',
  })
  declare businesses: PlatformUserCardBusinessDto[];

  static fromCard(card: PlatformUserCard): PlatformUserCardDto {
    return Object.assign(new PlatformUserCardDto(), {
      ...PlatformUserDto.fields(card),
      firstName: card.firstName,
      lastName: card.lastName,
      emailVerifiedAt: card.emailVerifiedAt,
      phoneVerifiedAt: card.phoneVerifiedAt,
      signUpSourceDetail: card.signUpSourceDetail,
      signUpCampaign: card.signUpCampaign,
      telegram: card.telegram,
      ai: card.ai,
      businesses: card.businesses,
    });
  }
}
