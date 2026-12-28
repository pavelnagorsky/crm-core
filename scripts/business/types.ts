/** What a business is: facts found by the link and what was made up. `salons/<slug>/business.json`. */
export interface Business {
  slug: string;
  name: string;
  /** Pictures are names of files in `salons/<slug>/images`. No portraits of real masters next to made-up names. */
  logo?: string;
  cover?: string;
  /** Parts of this file that were made up, to show the user before filling. */
  invented: string[];
  location: Record<string, unknown> & { name: string; timezone: string };
  hours: { weekday: number; open: string; close: string }[];
  /** Days off besides the week, `MM-DD`: every year. */
  holidays: { from: string; to: string; label: string }[];
  /** The first level is the default one. */
  priceLevels: string[];
  serviceCategories: string[];
  services: BusinessService[];
  bundles: BusinessBundle[];
  staff: BusinessStaff[];
  suppliers: { name: string; productCategories: string[] }[];
  productCategories: string[];
  products: BusinessProduct[];
  /** Bodies of `price-rules`; `monthsAgo` turns into dates of the period counted from the start of the history. */
  promotions: (Record<string, unknown> & { name: string; months?: { from: number; to: number } })[];
  certificates: (Record<string, unknown> & { name: string; amount: string })[];
  abonements: (Record<string, unknown> & { name: string; price: string; visits: number; service: string; everyDays: number })[];
  bonusProgram: Record<string, unknown>;
  profile: BusinessProfile;
  page: Record<string, unknown> & { slug: string };
  reviews: BusinessReviews;
}

export interface BusinessService {
  image?: string;
  key: string;
  title: string;
  category: string;
  description: string;
  price: string;
  levelPrices?: Record<string, string>;
  duration: number;
  weight: number;
}

export interface BusinessBundle {
  key: string;
  title: string;
  category: string;
  description: string;
  services: string[];
  price: string;
  weight: number;
}

export interface BusinessStaff {
  key: string;
  name: string;
  roleTitle: string;
  level: string;
  description: string;
  employmentType: string;
  payoutMethod: string;
  serviceCommissionPercent: string;
  productCommissionPercent: string;
  load: number;
  /** Two days on, two off with a shift of the circle, or fixed weekdays. */
  rota: { on: number; off: number; offset: number } | { weekdays: number[] };
}

export interface BusinessProduct {
  image?: string;
  sku: string;
  name: string;
  category: string;
  description: string;
  price: string;
  cost: string;
  box: number;
  weight: number;
}

/** How people of such a business behave. */
export interface BusinessProfile {
  clientsBefore: number;
  newShare: number;
  returnChance: number;
  visitEveryDays: [number, number][];
  leadDays: [number, number][];
  onlineShare: number;
  sources: [string, number][];
  cancelShare: number;
  noShowShare: number;
  productShare: number;
  salesPerWeek: number;
  certificatesPerMonth: number;
  abonementsPerMonth: number;
  promoCode: string;
  /** Load of the month, 1 - usual; `YYYY` does not matter. */
  season: Record<string, number>;
  femaleShare: number;
  maleNames: string[];
  femaleNames: string[];
  surnames: string[];
  cancelReasons: string[];
  notes: string[];
}

export interface BusinessReviews {
  /** Of completed visits. */
  share: number;
  texts: Record<'5' | '4' | '3', string[]>;
  replies: Record<'5' | '4' | '3', string[]>;
}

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
