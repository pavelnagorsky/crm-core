import { describe, expect, it, vi } from 'vitest';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { CertificateExpiring } from '../../loyalty/events/loyalty.events.js';
import { certificateAccount, d } from '../testing/certificate.factory.js';
import { CertificateExpiryHandler } from './certificate-expiry.handler.js';

const ACTOR = { name: 'Анна', role: AuditActorRole.STAFF };

function setup() {
  const publisher = { publish: vi.fn().mockResolvedValue(undefined) };
  const handler = new CertificateExpiryHandler({} as never, {} as never, publisher as never);
  return { handler, publisher };
}

describe('CertificateExpiryHandler.remind', () => {
  it('publishes the event of the automatic notice with the staff as the actor', async () => {
    const { handler, publisher } = setup();
    const account = certificateAccount({ clientId: 'client-1', balance: d('40') });
    expect(await handler.remind({} as never, account as never, ACTOR)).toBe(true);
    expect(publisher.publish).toHaveBeenCalledWith(
      expect.anything(),
      CertificateExpiring,
      expect.objectContaining({
        actor: ACTOR,
        data: expect.objectContaining({ accountId: account.id, balance: '40.00' }),
      }),
    );
  });

  it('tells nothing about a certificate without a client or without a balance', async () => {
    const { handler, publisher } = setup();
    const noClient = certificateAccount({ clientId: null, balance: d('40') });
    const empty = certificateAccount({ clientId: 'client-1', balance: d('0') });
    expect(await handler.remind({} as never, noClient as never, ACTOR)).toBe(false);
    expect(await handler.remind({} as never, empty as never, ACTOR)).toBe(false);
    expect(publisher.publish).not.toHaveBeenCalled();
  });
});
