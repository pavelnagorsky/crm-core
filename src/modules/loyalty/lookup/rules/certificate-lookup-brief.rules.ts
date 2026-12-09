import { certificateColumns } from '../../rules/certificate-columns.rules.js';
import { soldAccount } from '../../rules/loyalty-sale.rules.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { CertificateBriefDto } from '../../../loyalty-certificates/dto/certificate-brief.dto.js';
import { CertificateBriefView } from '../../interfaces/certificate-brief-view.interface.js';

/** CertificateBriefDto of a looked-up certificate. */
export function certificateLookupBrief(
  view: CertificateBriefView,
): CertificateBriefDto {
  const { client } = view;
  const account = soldAccount(view.account);
  return {
    id: account.id,
    code: view.code,
    serialNumber: account.serialNumber ?? 0,
    name: account.name,
    status: account.status,
    expiringSoon: view.expiringSoon,
    remindedAt: account.expiryReminderSentAt,
    initialAmount: MoneyUtils.format(account.initialAmount),
    balance: MoneyUtils.format(account.balance),
    currency: account.currency,
    validUntil: TimeUtils.dateOnlyStr(certificateColumns(account).validUntil),
    forServices: certificateColumns(account).forServices,
    forProducts: certificateColumns(account).forProducts,
    client: client
      ? {
          id: client.id,
          firstName: client.firstName,
          lastName: client.lastName,
          phone: client.phone,
        }
      : null,
    clientLinkedAt: account.clientLinkedAt,
  };
}
