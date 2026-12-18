import { StaffKind } from '@prisma/client';
import { CountryCurrency } from '../../../../shared/geo/country-defaults.js';

export interface StarterServiceTemplate {
  title: string;
  performerKind: StaffKind;
  /** The visit length; for an hourly service the default length. */
  durationMinutes: number;
  /** Hourly service: the guest picks the length on this grid, the price is per hour. */
  hourly?: { min: number; max: number; step: number };
  /** Guests on one resource: up to max, included guests, the price of one more per currency. */
  guests?: {
    max: number;
    included: number;
    extra: Readonly<Record<CountryCurrency, string>>;
  };
  /** One price per supported country currency; adding a country requires starter prices. */
  prices: Readonly<Record<CountryCurrency, string>>;
}
