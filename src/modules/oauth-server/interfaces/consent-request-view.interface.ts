import { ConsentRequestState } from '../enums/consent-request-state.enum.js';
import { ConsentBrandOption } from './consent-brand-option.interface.js';

/** What the consent screen reads for a started connection. */
export interface ConsentRequestView {
  state: ConsentRequestState;
  clientName: string | null;
  redirectHost: string | null;
  expiresAt: Date | null;
  /** «Вся платформа» is offered: the person is a platform admin now. */
  platform: boolean;
  brands: ConsentBrandOption[];
  /** Back to the program with `error=access_denied`; null when the request is not the person's. */
  denyUrl: string | null;
}
