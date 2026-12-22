import { DocumentMessages } from './document-messages.interface.js';
import { ProductUnitLabel } from './product-unit-label.interface.js';

export interface I18nLocale {
  email: Record<string, Record<string, unknown>>;
  auditEvent: Record<string, string>;
  actorRole: Record<string, string>;
  bookingStatus: Record<string, string>;
  /** Status words of the cabinet list, as AI agent tools say them. */
  assistantBookingStatus: Record<string, string>;
  bookingChannel: Record<string, string>;
  trafficSource: Record<string, string>;
  trafficDetailOther: string;
  staffStatus: Record<string, string>;
  staffKind: Record<string, string>;
  employmentType: Record<string, string>;
  payoutMethod: Record<string, string>;
  earningType: Record<string, string>;
  earningChangeReason: Record<string, string>;
  salaryMode: Record<string, string>;
  payrollPeriodStatus: Record<string, string>;
  inventoryDocumentType: Record<string, string>;
  inventoryMovementType: Record<string, string>;
  reviewStatus: Record<string, string>;
  productUnit: Record<string, ProductUnitLabel>;
  documents: DocumentMessages;
  fields: Record<string, Record<string, string>>;
}
