export interface StaffCounts {
  /** People with an active card; one account working in two locations counts once. */
  people: number;
  /** Active resources: rooms, devices, tables. */
  devices: number;
}
