import { LastContactKind } from '../enums/last-contact-kind.enum.js';

export interface LastContact {
  kind: LastContactKind;
  at: Date;
}
