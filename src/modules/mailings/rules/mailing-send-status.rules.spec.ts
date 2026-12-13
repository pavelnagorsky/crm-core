import { MailingSendStatus, SmsMessageStatus } from '@prisma/client';
import { MailingSendRowStatus } from '../enums/mailing-send-row-status.enum.js';
import { mailingSendRowStatus } from './mailing-send-status.rules.js';

describe('mailingSendRowStatus', () => {
  it('shows a skip as it is', () => {
    expect(mailingSendRowStatus(MailingSendStatus.SKIPPED, null)).toBe(
      MailingSendRowStatus.SKIPPED,
    );
  });

  it('shows a dropped SMS as cancelled', () => {
    expect(mailingSendRowStatus(MailingSendStatus.QUEUED, null)).toBe(
      MailingSendRowStatus.CANCELLED,
    );
  });

  it('follows the SMS, every final failure as FAILED', () => {
    const queued = MailingSendStatus.QUEUED;
    expect(mailingSendRowStatus(queued, SmsMessageStatus.QUEUED)).toBe(MailingSendRowStatus.QUEUED);
    expect(mailingSendRowStatus(queued, SmsMessageStatus.SENT)).toBe(MailingSendRowStatus.SENT);
    expect(mailingSendRowStatus(queued, SmsMessageStatus.DELIVERED)).toBe(
      MailingSendRowStatus.DELIVERED,
    );
    for (const status of Object.values(SmsMessageStatus).filter(
      (value) =>
        value !== SmsMessageStatus.QUEUED &&
        value !== SmsMessageStatus.SENT &&
        value !== SmsMessageStatus.DELIVERED,
    ))
      expect(mailingSendRowStatus(queued, status)).toBe(MailingSendRowStatus.FAILED);
  });
});
