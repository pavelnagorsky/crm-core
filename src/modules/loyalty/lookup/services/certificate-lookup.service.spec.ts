import { Prisma } from '@prisma/client';
import { CertificateUnusableReason } from '../../enums/certificate-unusable-reason.enum.js';
import { CertificateLookupService } from './certificate-lookup.service.js';

const d = (value: string) => new Prisma.Decimal(value);

function setup(options: {
  account?: Record<string, unknown> | null;
  target?: { services: string; products: string; clientId: string | null };
  unusable?: CertificateUnusableReason | null;
}) {
  const account =
    options.account === null
      ? null
      : {
          id: 'acc-a',
          code: 'K7M4QX2',
          balance: d('300'),
          clientId: null,
          forServices: true,
          forProducts: false,
          ...options.account,
        };
  const loyalty = {
    findCertificateByCode: vi.fn().mockResolvedValue(account),
    unusableReason: vi.fn().mockReturnValue(options.unusable ?? null),
    formatCode: vi.fn(() => 'K7M-4QX2'),
    isExpiringSoon: vi.fn(() => false),
  };
  const orderPayments = {
    certificateTarget: vi.fn().mockResolvedValue(
      options.target && {
        base: {
          services: d(options.target.services),
          products: d(options.target.products),
        },
        clientId: options.target.clientId,
      },
    ),
  };
  const service = new CertificateLookupService(
    loyalty as never,
    orderPayments as never,
    { findById: vi.fn().mockResolvedValue({ brandId: 'brand-1' }) } as never,
    { findById: vi.fn().mockResolvedValue({ id: 'client-2' }) } as never,
  );
  return { service, orderPayments };
}

describe('CertificateLookupService', () => {
  it('answers 404 CERTIFICATE_NOT_FOUND for an unknown code', async () => {
    const { service } = setup({ account: null });
    await expect(
      service.lookup('location-1', { code: 'nope' }),
    ).rejects.toMatchObject({ errorCode: 'CERTIFICATE_NOT_FOUND', status: 404 });
  });

  it('has no maxAmount and no client checks without an order', async () => {
    const { service, orderPayments } = setup({});
    const result = await service.lookup('location-1', { code: 'k7m4qx2' });
    expect(orderPayments.certificateTarget).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      unusableReason: null,
      maxAmount: '0.00',
      linkOnPayment: false,
      linkedToOtherClient: false,
    });
  });

  it('limits maxAmount by the lines the certificate may pay and by its balance', async () => {
    const services = setup({
      target: { services: '120', products: '500', clientId: 'client-1' },
    });
    expect(
      (await services.service.lookup('location-1', { code: 'x', orderId: 'o' }))
        .maxAmount,
    ).toBe('120.00');
    const balance = setup({
      target: { services: '1000', products: '0', clientId: 'client-1' },
    });
    expect(
      (await balance.service.lookup('location-1', { code: 'x', bookingId: 'b' }))
        .maxAmount,
    ).toBe('300.00');
  });

  it('is WRONG_SCOPE when the order has none of its lines', async () => {
    const { service } = setup({
      target: { services: '0', products: '500', clientId: null },
    });
    expect(await service.lookup('location-1', { code: 'x', orderId: 'o' })).toMatchObject({
      unusableReason: CertificateUnusableReason.WRONG_SCOPE,
      maxAmount: '0.00',
    });
  });

  it('keeps the reason of the certificate before the scope', async () => {
    const { service } = setup({
      target: { services: '0', products: '0', clientId: null },
      unusable: CertificateUnusableReason.EXPIRED,
    });
    expect(
      (await service.lookup('location-1', { code: 'x', orderId: 'o' })).unusableReason,
    ).toBe(CertificateUnusableReason.EXPIRED);
  });

  it('links a certificate without a client to the client of the order', async () => {
    const { service } = setup({
      target: { services: '100', products: '0', clientId: 'client-1' },
    });
    expect(await service.lookup('location-1', { code: 'x', orderId: 'o' })).toMatchObject({
      linkOnPayment: true,
      linkedToOtherClient: false,
    });
  });

  it('flags a certificate linked to another client', async () => {
    const { service } = setup({
      account: { clientId: 'client-2' },
      target: { services: '100', products: '0', clientId: 'client-1' },
    });
    const result = await service.lookup('location-1', { code: 'x', orderId: 'o' });
    expect(result).toMatchObject({ linkOnPayment: false, linkedToOtherClient: true });
    expect(result.certificate.client).toEqual({ id: 'client-2' });
  });
});
