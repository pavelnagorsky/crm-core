import { PageAction } from './page-action.type.js';

export interface OpenedPage {
  /** What `fetchPage` takes. */
  ref: string;
  action: PageAction;
}
