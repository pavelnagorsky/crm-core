import { HttpStatus } from '@nestjs/common';
import { inTransaction } from '../../../shared/database/transactions/testing/test-database.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PricingAbonementEntry } from '../../pricing/engine/interfaces/pricing-abonement-entry.interface.js';
import { quoteContext } from '../../pricing/engine/testing/pricing-snapshot.factory.js';
import { ScheduledBooking } from '../interfaces/scheduled-booking.interface.js';
import { BookingAbonementService } from './booking-abonement.service.js';

const tx = {} as never;

function entry(accountId: string, balance: number, reserved: number): PricingAbonementEntry {
  return {
    accountId,
    name: 'Стрижки ×10',
    issuedAtMs: 0,
    validUntil: null,
    lastDay: '9999-12-31',
    freezes: [],
    levelIds: [],
    counters: [
      {
        counterId: `${accountId}-counter`,
        title: 'Стрижка',
        total: 10,
        balance,
        reserved,
        visitPrice: 4500,
        serviceIds: ['cut'],
      },
    ],
  };
}

function setup() {
  const loyalty = {
    lockAbonementAccounts: vi.fn(async () => undefined),
    abonementsFor: vi.fn(async (): Promise<PricingAbonementEntry[]> => []),
  };
  const phoneTokens = { resolve: vi.fn(async (): Promise<string> => '+375291112233') };
  const service = new BookingAbonementService(loyalty as never, phoneTokens as never);
  return { service, loyalty, phoneTokens };
}

function scheduled(
  counters: (string | null)[],
  reprice: ScheduledBooking['reprice'] = vi.fn(),
): ScheduledBooking {
  return {
    items: counters.map((abonementCounterId) => ({ abonementCounterId })),
    reprice,
  } as unknown as ScheduledBooking;
}

describe('BookingAbonementService', () => {
  describe('phoneTokenMatches: online abonements need a token of the booking phone', () => {
    it('accepts a token of the same number', async () => {
      const { service, phoneTokens } = setup();
      expect(await service.phoneTokenMatches('token', ' +375291112233 ', 'b1')).toBe(true);
      expect(phoneTokens.resolve).toHaveBeenCalledWith('token', 'b1');
    });

    it('refuses another number, no token, no phone and a forged token (no 401)', async () => {
      const { service, phoneTokens } = setup();
      expect(await service.phoneTokenMatches('token', '+375290000000', 'b1')).toBe(false);
      expect(await service.phoneTokenMatches(undefined, '+375291112233', 'b1')).toBe(false);
      expect(await service.phoneTokenMatches('token', null, 'b1')).toBe(false);
      phoneTokens.resolve.mockRejectedValueOnce(
        new AppException(ErrorCode.UNAUTHORIZED, HttpStatus.UNAUTHORIZED),
      );
      expect(await service.phoneTokenMatches('bad', '+375291112233', 'b1')).toBe(false);
    });
  });

  describe('holdForCreate: the reserve is read again under the account locks', () => {
    it('does nothing when no item goes by an abonement', async () => {
      const { service, loyalty } = setup();
      const result = await inTransaction(tx, () =>
        service.holdForCreate({
          brandId: 'brand',
          clientId: 'client',
          scheduled: scheduled([null]),
          context: quoteContext({ abonements: [entry('a', 10, 0)] }),
          onRepriced: vi.fn(),
        }),
      );
      expect(result).toBeNull();
      expect(loyalty.lockAbonementAccounts).not.toHaveBeenCalled();
    });

    it('keeps the items when the fresh reserve gives the same abonements', async () => {
      const { service, loyalty } = setup();
      loyalty.abonementsFor.mockResolvedValue([entry('a', 10, 1)]);
      const reprice = vi.fn(() => scheduled(['a-counter']));
      const onRepriced = vi.fn();
      const result = await inTransaction(tx, () =>
        service.holdForCreate({
          brandId: 'brand',
          clientId: 'client',
          scheduled: scheduled(['a-counter'], reprice),
          context: quoteContext({
            abonements: [entry('b', 10, 0), entry('a', 10, 0)],
          }),
          onRepriced,
        }),
      );
      expect(result).toBeNull();
      expect(loyalty.lockAbonementAccounts).toHaveBeenCalledWith(['b', 'a']);
      expect(loyalty.abonementsFor).toHaveBeenCalledWith('brand', 'client');
      expect(onRepriced).not.toHaveBeenCalled();
    });

    it('race for the last visit: AUTO goes to the price and the total is checked again', async () => {
      const { service, loyalty } = setup();
      // Another booking took the last visit between pricing and the lock.
      loyalty.abonementsFor.mockResolvedValue([entry('a', 1, 1)]);
      const again = scheduled([null]);
      const reprice = vi.fn(() => again);
      const onRepriced = vi.fn(() => {
        throw new AppException(ErrorCode.PRICE_CHANGED, HttpStatus.CONFLICT);
      });
      await expect(
        inTransaction(tx, () =>
          service.holdForCreate({
            brandId: 'brand',
            clientId: 'client',
            scheduled: scheduled(['a-counter'], reprice),
            context: quoteContext({ abonements: [entry('a', 1, 0)] }),
            onRepriced,
          }),
        ),
      ).rejects.toMatchObject({ errorCode: 'PRICE_CHANGED' });
      expect(reprice).toHaveBeenCalledWith(
        expect.objectContaining({ abonements: [entry('a', 1, 1)] }),
      );
      expect(onRepriced).toHaveBeenCalledWith(again);
    });

    it('race without a price change: the new items are written', async () => {
      const { service, loyalty } = setup();
      loyalty.abonementsFor.mockResolvedValue([entry('a', 1, 1), entry('b', 5, 0)]);
      const again = scheduled(['b-counter']);
      const result = await inTransaction(tx, () =>
        service.holdForCreate({
          brandId: 'brand',
          clientId: 'client',
          scheduled: scheduled(
            ['a-counter'],
            vi.fn(() => again),
          ),
          context: quoteContext({
            abonements: [entry('a', 1, 0), entry('b', 5, 0)],
          }),
          onRepriced: vi.fn(),
        }),
      );
      expect(result).toBe(again.items);
    });
  });

  describe('holdForEdit', () => {
    it('counts the visits of this booking in turn and refuses the one without a visit', async () => {
      const { service, loyalty } = setup();
      loyalty.abonementsFor.mockResolvedValue([entry('a', 3, 2)]);
      const items = [
        { abonementAccountId: 'a', abonementCounterId: 'a-counter' },
        { abonementAccountId: 'a', abonementCounterId: 'a-counter' },
      ];
      await expect(
        inTransaction(tx, () =>
          service.holdForEdit(
            { id: 'booking', brandId: 'brand', clientId: 'client' },
            items,
          ),
        ),
      ).rejects.toMatchObject({
        errorCode: 'ABONEMENT_NOT_APPLICABLE',
        status: HttpStatus.CONFLICT,
        payload: { lineIndex: 1, accountId: 'a', reason: 'NO_FREE_VISITS' },
      });
      expect(loyalty.abonementsFor).toHaveBeenCalledWith('brand', 'client', {
        excludeBookingId: 'booking',
      });
    });

    it('passes when every item has a visit, and skips items without an abonement', async () => {
      const { service, loyalty } = setup();
      loyalty.abonementsFor.mockResolvedValue([entry('a', 3, 1)]);
      await inTransaction(tx, () =>
        service.holdForEdit(
          { id: 'booking', brandId: 'brand', clientId: 'client' },
          [
            { abonementAccountId: 'a', abonementCounterId: 'a-counter' },
            { abonementAccountId: null, abonementCounterId: null },
            { abonementAccountId: 'a', abonementCounterId: 'a-counter' },
          ],
        ),
      );
      expect(loyalty.lockAbonementAccounts).toHaveBeenCalledWith(['a', 'a']);
    });
  });
});
