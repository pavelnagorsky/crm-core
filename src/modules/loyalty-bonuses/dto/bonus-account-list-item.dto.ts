import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { BonusAccountView } from '../interfaces/bonus-account-view.interface.js';
import { BonusClientRefDto } from './bonus-client-ref.dto.js';
import { BonusLastVisitDto } from './bonus-last-visit.dto.js';
import { BonusNextLevelDto } from './bonus-next-level.dto.js';
import { LoyaltyLevelBriefDto } from './loyalty-level-brief.dto.js';

export class BonusAccountListItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  accountId: string;

  @ApiProperty({ type: () => BonusClientRefDto })
  client: BonusClientRefDto;

  @ApiProperty({
    type: () => LoyaltyLevelBriefDto,
    nullable: true,
    description: 'The level; the first level when the account has none. Null: the program was never set up.',
  })
  level: LoyaltyLevelBriefDto | null;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'Null on the first level.' })
  levelReviewOn: string | null;

  @ApiProperty({ type: Number })
  balance: number;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'The day the balance burns without visits; null - nothing burns.',
  })
  burnOn: string | null;

  @ApiProperty({ type: Boolean, description: 'burnOn is within 14 days.' })
  expiringSoon: boolean;

  @ApiPrice({ description: 'Active purchases of the level window (12 months, not before countPurchasesFrom).' })
  spend12m: string;

  @ApiProperty({ type: () => BonusNextLevelDto, nullable: true })
  nextLevel: BonusNextLevelDto | null;

  @ApiProperty({ type: () => BonusLastVisitDto, nullable: true })
  lastVisit: BonusLastVisitDto | null;

  static from(view: BonusAccountView): BonusAccountListItemDto {
    const { row } = view;
    return {
      accountId: row.accountId,
      client: { id: row.clientId, firstName: row.firstName, lastName: row.lastName, phone: row.phone },
      level: view.level ? LoyaltyLevelBriefDto.from(view.level) : null,
      levelReviewOn: row.levelReviewOn,
      balance: row.balance,
      burnOn: row.burnOn,
      expiringSoon: view.expiringSoon,
      spend12m: view.spend12m,
      nextLevel: view.nextLevel ? { name: view.nextLevel.name, remaining: view.nextLevel.remaining } : null,
      lastVisit:
        row.lastVisitDay && row.lastVisitLocationId
          ? {
              day: row.lastVisitDay,
              location: { id: row.lastVisitLocationId, name: row.lastVisitLocationName ?? '' },
            }
          : null,
    };
  }
}
