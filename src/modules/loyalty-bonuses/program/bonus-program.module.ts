import { Module } from '@nestjs/common';
import { BonusProgramFacade } from './bonus-program.facade.js';

/**
 * The bonus program and its levels (docs/loyalty-stage2-api.md, section 2) without the purchases:
 * pricing and loyalty read the program here, loyalty-bonuses saves it.
 */
@Module({
  providers: [BonusProgramFacade],
  exports: [BonusProgramFacade],
})
export class BonusProgramModule {}
