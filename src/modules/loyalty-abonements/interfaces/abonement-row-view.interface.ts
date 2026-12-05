import { AbonementRow } from './abonement-row.interface.js';

/** A list row with the visits held by bookings, by counter id. */
export interface AbonementRowView<TRow extends AbonementRow = AbonementRow> {
  row: TRow;
  reserved: ReadonlyMap<string, number>;
  now: Date;
}
