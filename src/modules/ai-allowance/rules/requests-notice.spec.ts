import { AiNoticeKind } from '@prisma/client';
import { requestsNotice } from './requests-notice.js';

it.each([
  [79, 100, null],
  [80, 100, AiNoticeKind.REQUESTS_LOW],
  [99, 100, AiNoticeKind.REQUESTS_LOW],
  [100, 100, AiNoticeKind.REQUESTS_OVER],
  // The allowance was lowered meanwhile.
  [640, 300, AiNoticeKind.REQUESTS_OVER],
  [1, 1, AiNoticeKind.REQUESTS_OVER],
])('%d of %d', (used, limit, kind) => {
  expect(requestsNotice(used, limit)).toBe(kind);
});
