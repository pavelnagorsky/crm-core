/** A thing that happened at one moment. The plan is a list of them in the order of time. */
export type Operation = { at: string; key: string } & (
  | { kind: 'BOOK'; visit: PlannedVisit }
  | { kind: 'FINISH'; visit: PlannedVisit }
  | { kind: 'CANCEL'; visit: PlannedVisit }
  | { kind: 'SALE'; client: string | null; product: string; quantity: number; paid: 'CARD' | 'CASH' }
  | { kind: 'RETURN'; sale: string }
  | { kind: 'CERTIFICATE'; client: string; template: string }
  | { kind: 'ABONEMENT'; client: string; template: string }
  | { kind: 'RECEIPT'; supplier: string; items: { sku: string; quantity: number }[] }
  | { kind: 'WRITE_OFF'; sku: string; quantity: number; reason: string }
  | { kind: 'COUNT'; shortage: { sku: string; quantity: number }[] }
  | { kind: 'PAYROLL_CLOSE'; month: string }
  | { kind: 'PAYROLL_PAY'; month: string }
);

export interface PlannedVisit {
  key: string;
  day: string;
  minute: number;
  duration: number;
  staff: string;
  /** Key of a service or of a bundle. */
  item: string;
  isBundle: boolean;
  client: string;
  /** Null - written down by the salon. */
  source: string | null;
  promoCode: boolean;
  notes: string | null;
  fate: 'COMPLETED' | 'NO_SHOW' | 'CANCELLED';
  cancelledBy: 'CLIENT_ONLINE' | 'SALON' | null;
  cancelReason: string | null;
  product: { sku: string; quantity: number } | null;
  paid: 'CARD' | 'CASH' | null;
  /** Key of the certificate sale it is paid with. */
  certificate: string | null;
  abonement: boolean;
  bonus: boolean;
}

export interface PlannedClient {
  key: string;
  firstName: string;
  lastName: string;
  phone: string;
  gender: 'MALE' | 'FEMALE';
  /** Of clients the salon had before the history. */
  before: { at: string; birthDate: string | null } | null;
}

export interface PlannedReview {
  key: string;
  at: string;
  visit: string;
  rating: number;
  text: string;
  reply: string | null;
}

export interface PageHour {
  hour: string;
  source: string;
  views: number;
  serviceSelects: number;
  slotSelects: number;
  formOpens: number;
}

export interface PlannedShift {
  staff: string;
  date: string;
  open: number;
  close: number;
}

export interface Plan {
  version: string;
  from: string;
  /** The last day with planned visits. */
  to: string;
  clients: Map<string, PlannedClient>;
  shifts: PlannedShift[];
  operations: Operation[];
  reviews: PlannedReview[];
  pageHours: PageHour[];
}
