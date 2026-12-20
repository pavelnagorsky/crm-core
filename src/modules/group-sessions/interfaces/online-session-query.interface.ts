/** Sessions that start in [startAt, endAt); a service or a staff member narrows them. */
export interface OnlineSessionQuery {
  locationId: string;
  startAt: Date;
  endAt: Date;
  serviceId?: string;
  staffId?: string;
}
