import { AiAddonTerms } from '../../billing/interfaces/ai-addon-terms.interface.js';
import { ClientAiStatus } from '../enums/client-ai-status.enum.js';
import { ClientAiSource } from '../interfaces/client-ai-source.interface.js';

export function clientAiStatus(
  terms: AiAddonTerms | null,
  source: ClientAiSource | null,
  now: Date,
): ClientAiStatus {
  if (!terms || terms.isClosed) return ClientAiStatus.CLOSED;
  const { addon, months } = terms;
  if (addon?.disabledAt) return ClientAiStatus.DISABLED;
  if (source?.isTrial) return ClientAiStatus.TRIAL;
  if (source)
    return now < source.endsAt ? ClientAiStatus.PAID : ClientAiStatus.GRACE;
  return addon?.trialStartedAt || months.length
    ? ClientAiStatus.ENDED
    : ClientAiStatus.NEW;
}
