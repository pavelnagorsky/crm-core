import { PageActionType } from '../enums/page-action-type.enum.js';

/** How a browser gets to the page of a provider: some open by a link, some by a form. */
export type PageAction =
  | { type: PageActionType.REDIRECT; url: string }
  | {
      type: PageActionType.FORM_POST;
      url: string;
      fields: Record<string, string>;
    };
