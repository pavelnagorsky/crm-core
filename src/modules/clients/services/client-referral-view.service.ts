import { Injectable } from '@nestjs/common';
import { Client, ReferralRewardState } from '@prisma/client';
import { BonusLedgerFacade } from '../../loyalty/bonus-ledger.facade.js';
import { BonusProgramFacade } from '../../loyalty-bonuses/program/bonus-program.facade.js';
import { ClientReferralView } from '../interfaces/client-referral-view.interface.js';
import { ClientsService } from './clients.service.js';

/**
 * The referrer and the reward state of client cards (docs/loyalty-stage2-api.md, section 7): one
 * read of the referrers, the program and the granted rewards per page.
 */
@Injectable()
export class ClientReferralViewService {
  constructor(
    private readonly clients: ClientsService,
    private readonly programs: BonusProgramFacade,
    private readonly ledger: BonusLedgerFacade,
  ) {}

  async views(brandId: string, clients: readonly Client[]): Promise<Map<string, ClientReferralView>> {
    const referred = clients.filter((client) => client.referredById !== null);
    if (!referred.length) return new Map();
    const [referrers, program, granted] = await Promise.all([
      this.clients.referrers(referred.map((client) => client.referredById!)),
      this.programs.find(brandId),
      this.ledger.referralRewardAmounts(
        referred
          .filter((client) => client.referralRewardState === ReferralRewardState.GRANTED)
          .map((client) => client.id),
      ),
    ]);
    const pending = program?.enabled && program.referralBonus > 0 ? program.referralBonus : null;
    return new Map(
      referred.map((client) => {
        const state = client.referralRewardState;
        return [
          client.id,
          {
            referredBy: referrers.get(client.referredById!) ?? null,
            reward: state && {
              state,
              amount:
                state === ReferralRewardState.PENDING
                  ? pending
                  : state === ReferralRewardState.GRANTED
                    ? (granted.get(client.id) ?? null)
                    : null,
            },
          },
        ];
      }),
    );
  }
}
