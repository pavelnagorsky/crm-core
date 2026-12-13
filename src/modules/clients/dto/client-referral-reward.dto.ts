import { ApiProperty } from '@nestjs/swagger';
import { ReferralRewardState } from '@prisma/client';

/** The referrer's reward for the first visit of this client (docs/loyalty-stage2-api.md, section 7). */
export class ClientReferralRewardDto {
  @ApiProperty({
    enum: ReferralRewardState,
    enumName: 'ReferralRewardState',
    description:
      'PENDING - granted after the first completed visit; GRANTED; NOT_NEW - the client had visits when the referrer was set; LIMIT_REACHED - the monthly limit of the referrer; PROGRAM_OFF - the program was off or the reward 0',
  })
  state: ReferralRewardState;

  @ApiProperty({
    type: Number,
    nullable: true,
    description:
      'Bonuses: PENDING - the reward of the program (null when the program is off or the reward is 0); GRANTED - granted; otherwise null',
  })
  amount: number | null;
}
