import { PageAction } from './page-action.type.js';
import { PageRef } from './page-ref.interface.js';

export interface OpenedPage extends PageRef {
  action: PageAction;
}
