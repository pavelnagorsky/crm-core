import { CreateOrderDto } from '../dto/create-order.dto.js';
import { saleRequestHash } from './sale-request-hash.js';

describe('sale request identity', () => {
  const request: CreateOrderDto = {
    items: [
      {
        productId: 'a',
        quantity: '1.000',
        customUnitPrice: '20.00',
        sellerStaffId: 'seller',
      },
      { productId: 'b', quantity: '2.500' },
    ],
    occurredAt: '2026-10-17T12:00:00+03:00',
    note: 'Sale',
  };
  it('normalizes amounts, time offsets, optional values and product order', () => {
    expect(saleRequestHash('location', request)).toBe(
      saleRequestHash('location', {
        ...request,
        clientId: null,
        occurredAt: '2026-10-17T09:00:00.000Z',
        note: ' Sale ',
        items: [
          {
            productId: 'b',
            quantity: '2.5',
            customUnitPrice: null,
            sellerStaffId: null,
          },
          {
            productId: 'a',
            quantity: '1',
            customUnitPrice: '20',
            sellerStaffId: 'seller',
          },
        ],
      }),
    );
  });
  it('keeps an omitted transaction date stable across retries', () => {
    const dto = { items: request.items };
    vi.useFakeTimers();
    try {
      const before = saleRequestHash('location', dto);
      vi.advanceTimersByTime(60_000);
      expect(saleRequestHash('location', dto)).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });
  it.each<Partial<CreateOrderDto>>([
    { clientId: 'new-client' },
    { note: 'Other' },
    { occurredAt: '2026-10-17T10:00:00Z' },
    { items: [{ ...request.items[0], quantity: '2' }, request.items[1]] },
    {
      items: [{ ...request.items[0], customUnitPrice: '21' }, request.items[1]],
    },
    {
      items: [
        { ...request.items[0], sellerStaffId: 'another-seller' },
        request.items[1],
      ],
    },
    { items: [request.items[0]] },
  ])('detects changed sale intent: %j', (patch) => {
    expect(saleRequestHash('location', { ...request, ...patch })).not.toBe(
      saleRequestHash('location', request),
    );
  });
  it('scopes request identity to its location', () => {
    expect(saleRequestHash('other', request)).not.toBe(
      saleRequestHash('location', request),
    );
  });

  describe('with certificates', () => {
    const certificates = [
      { templateId: 't-1', amount: '50', sellerStaffId: 'seller' },
      { templateId: 't-2' },
    ];

    it('keeps the hash of a sale without certificates', () => {
      expect(saleRequestHash('location', { ...request, certificates: [] })).toBe(
        saleRequestHash('location', request),
      );
    });

    it('normalizes certificate amounts and order', () => {
      expect(saleRequestHash('location', { ...request, certificates })).toBe(
        saleRequestHash('location', {
          ...request,
          certificates: [
            { templateId: 't-2', amount: null, sellerStaffId: null },
            { templateId: 't-1', amount: '50.00', sellerStaffId: 'seller' },
          ],
        }),
      );
    });

    it.each([
      ['another template', [{ templateId: 't-3' }]],
      ['another amount', [{ templateId: 't-2', amount: '60' }]],
      ['another seller', [{ templateId: 't-2', sellerStaffId: 'other' }]],
    ])('tells %s apart', (_, other) => {
      expect(
        saleRequestHash('location', { ...request, certificates: [{ templateId: 't-2' }] }),
      ).not.toBe(saleRequestHash('location', { ...request, certificates: other }));
    });

    it('tells a sale with a certificate from one without', () => {
      expect(saleRequestHash('location', { ...request, certificates })).not.toBe(
        saleRequestHash('location', request),
      );
    });
  });

  describe('abonements', () => {
    const abonements = [
      { templateId: 'a-1', sellerStaffId: 's-1' },
      { templateId: 'a-2' },
    ];

    it('ignores the order of lines and empty sellers', () => {
      expect(saleRequestHash('location', { ...request, abonements })).toBe(
        saleRequestHash('location', {
          ...request,
          abonements: [
            { templateId: 'a-2', sellerStaffId: null },
            { templateId: 'a-1', sellerStaffId: 's-1' },
          ],
        }),
      );
    });

    it('tells a sale with an abonement from one without or with another', () => {
      expect(saleRequestHash('location', { ...request, abonements })).not.toBe(
        saleRequestHash('location', request),
      );
      expect(
        saleRequestHash('location', {
          ...request,
          abonements: [{ templateId: 'a-1', sellerStaffId: 'other' }],
        }),
      ).not.toBe(
        saleRequestHash('location', {
          ...request,
          abonements: [{ templateId: 'a-1', sellerStaffId: 's-1' }],
        }),
      );
    });

    it('keeps the hash of a sale without abonements', () => {
      expect(saleRequestHash('location', { ...request, abonements: [] })).toBe(
        saleRequestHash('location', request),
      );
    });
  });
});
