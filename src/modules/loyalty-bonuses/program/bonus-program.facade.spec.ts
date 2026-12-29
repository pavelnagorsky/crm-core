import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { BonusProgramFacade } from './bonus-program.facade.js';

describe('BonusProgramFacade.isEnabled', () => {
  const findUnique = vi.fn();
  const facade = new BonusProgramFacade(
    testDb({
      loyaltyBonusProgram: { findUnique },
    }),
  );

  beforeEach(() => findUnique.mockReset());

  it('is false when the program was never set up', async () => {
    findUnique.mockResolvedValue(null);
    await expect(facade.isEnabled('brand-1')).resolves.toBe(false);
    expect(findUnique).toHaveBeenCalledWith({
      where: { brandId: 'brand-1' },
      select: { enabled: true },
    });
  });

  it('is false when the program is switched off', async () => {
    findUnique.mockResolvedValue({ enabled: false });
    await expect(facade.isEnabled('brand-1')).resolves.toBe(false);
  });

  it('is true when the program is on', async () => {
    findUnique.mockResolvedValue({ enabled: true });
    await expect(facade.isEnabled('brand-1')).resolves.toBe(true);
  });
});
