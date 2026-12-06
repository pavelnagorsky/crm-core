import { LoyaltyAccountStatus } from '@prisma/client';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { CertificateOrderBy } from '../enums/certificate-order-by.enum.js';
import { CertificateStatusFilter } from '../enums/certificate-status-filter.enum.js';
import {
  certificateOrderBy,
  certificateSearchConditions,
  certificateWhere,
} from './certificate-search.rules.js';
import { expiringWhere } from '../../loyalty/rules/loyalty-expiring.rules.js';

const NOW = new Date('2026-11-20T20:00:00Z');

describe('certificateSearchConditions', () => {
  it('finds a code typed in any case, with a hyphen or spaces', () => {
    for (const typed of ['K7M-4QX2', 'k7m4qx2', ' k7m 4qx2 '])
      expect(certificateSearchConditions(typed)).toContainEqual({
        code: 'K7M4QX2',
      });
  });

  it('finds the start of a code from 3 characters, not less', () => {
    expect(certificateSearchConditions('k7m')).toContainEqual({
      code: { contains: 'K7M' },
    });
    expect(
      certificateSearchConditions('k7').some((item) => 'code' in item),
    ).toBe(false);
  });

  it('a word with letters outside the code alphabet is not a code', () => {
    // 0, O, 1, I and L are not in the alphabet.
    expect(
      certificateSearchConditions('olga').some((item) => 'code' in item),
    ).toBe(false);
  });

  it('finds the serial number', () => {
    expect(certificateSearchConditions('№ 000124')).toContainEqual({
      serialNumber: 124,
    });
    expect(certificateSearchConditions('124')).toContainEqual({
      serialNumber: 124,
    });
  });

  it('finds the name of the client of the certificate, a full name too', () => {
    const [client] = certificateSearchConditions('Анна Смирнова').filter(
      (item) => 'client' in item,
    );
    const text = JSON.stringify(client);
    expect(text).toContain('"firstName":{"contains":"Анна Смирнова"');
    expect(text).toContain('"AND"');
  });

  it('finds a phone typed with spaces and brackets by its digits', () => {
    const [client] = certificateSearchConditions('(29) 111-22-33').filter(
      (item) => 'client' in item,
    );
    expect(JSON.stringify(client)).toContain(
      '"phone":{"contains":"291112233"}',
    );
  });

  it('an empty search adds nothing', () => {
    expect(certificateSearchConditions('   ')).toEqual([]);
  });
});

describe('expiringWhere', () => {
  it('counts today in each zone: 14 days from today there', () => {
    // 2026-11-20 20:00 UTC: Minsk (+3) is still the 20th, Kiritimati (+14) is the 21st.
    const where = expiringWhere(['Europe/Minsk', 'Pacific/Kiritimati'], NOW);
    expect(where.status).toBe(LoyaltyAccountStatus.ACTIVE);
    expect(where.OR).toEqual([
      {
        timezone: 'Europe/Minsk',
        validUntil: { lte: new Date('2026-12-04T00:00:00.000Z') },
      },
      {
        timezone: 'Pacific/Kiritimati',
        validUntil: { lte: new Date('2026-12-05T00:00:00.000Z') },
      },
    ]);
  });

  it('matches nothing without zones', () => {
    expect(expiringWhere([], NOW).OR).toEqual([{ id: { in: [] } }]);
  });
});

describe('certificateWhere', () => {
  it('always scopes to the brand and its certificates', () => {
    expect(certificateWhere('b1', {}, NOW, [])).toEqual({
      brandId: 'b1',
      type: 'CERTIFICATE',
      AND: [],
    });
  });

  it('combines status, location, client and search', () => {
    const where = certificateWhere(
      'b1',
      {
        status: CertificateStatusFilter.VOIDED,
        locationId: 'l1',
        clientId: 'c1',
        search: 'k7m4qx2',
      },
      NOW,
      [],
    );
    expect(where.AND).toEqual([
      { status: LoyaltyAccountStatus.VOIDED },
      { soldLocationId: 'l1' },
      { clientId: 'c1' },
      { OR: expect.arrayContaining([{ code: 'K7M4QX2' }]) },
    ]);
  });

  it('EXPIRING is the derived filter, not a stored status', () => {
    const where = certificateWhere(
      'b1',
      { status: CertificateStatusFilter.EXPIRING },
      NOW,
      ['Europe/Minsk'],
    );
    expect(where.AND).toEqual([expiringWhere(['Europe/Minsk'], NOW)]);
  });
});

describe('certificateOrderBy', () => {
  it('is newest sale first by default, the id keeps pages stable', () => {
    expect(certificateOrderBy({})).toEqual([
      { issuedAt: OrderDirection.DESC },
      { id: OrderDirection.DESC },
    ]);
  });

  it('orders by the last day or the balance in the asked direction', () => {
    expect(
      certificateOrderBy({
        orderBy: CertificateOrderBy.VALID_UNTIL,
        orderDirection: OrderDirection.ASC,
      }),
    ).toEqual([
      { validUntil: { sort: OrderDirection.ASC, nulls: 'last' } },
      { id: OrderDirection.ASC },
    ]);
    expect(
      certificateOrderBy({ orderBy: CertificateOrderBy.BALANCE })[0],
    ).toEqual({ balance: OrderDirection.DESC });
  });
});
