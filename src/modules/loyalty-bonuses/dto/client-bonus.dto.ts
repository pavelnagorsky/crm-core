import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { ClientBonusView } from '../interfaces/client-bonus-view.interface.js';
import { ClientBonusNextLevelDto } from './client-bonus-next-level.dto.js';
import { LoyaltyLevelBriefDto } from './loyalty-level-brief.dto.js';

export class ClientBonusDto {
  @ApiProperty({ type: Boolean })
  programEnabled: boolean;

  @ApiProperty({ type: Number, description: 'Whole bonuses; 0 without an account.' })
  balance: number;

  @ApiProperty({ type: String, format: 'date', nullable: true, description: 'The day the balance burns without visits.' })
  burnOn: string | null;

  @ApiProperty({
    type: () => LoyaltyLevelBriefDto,
    nullable: true,
    description: 'The first level without a level of its own. Null: the program was never set up.',
  })
  level: LoyaltyLevelBriefDto | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  levelReachedOn: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  levelReviewOn: string | null;

  @ApiPrice({ nullable: true, description: 'Left to buy by levelReviewOn to keep the level; null on the first level.' })
  keepRemaining: string | null;

  @ApiPrice({ description: 'Active purchases of the level window (12 months, not before countPurchasesFrom).' })
  spend12m: string;

  @ApiProperty({ type: () => ClientBonusNextLevelDto, nullable: true })
  nextLevel: ClientBonusNextLevelDto | null;

  static from(view: ClientBonusView): ClientBonusDto {
    return { ...view, level: view.level ? LoyaltyLevelBriefDto.from(view.level) : null };
  }
}
