/** What the email about a series of group sessions shows. */
export interface GroupSeriesEmailData {
  variant:
    'SERIES_ENROLLED' | 'SERIES_CHANGED' | 'SERIES_ENDED' | 'SERIES_LEFT';
  locationId: string;
  clientFirstName: string;
  serviceTitle: string;
  /** «по четвергам в 19:00». */
  schedule: string;
  /** The first session the email is about. */
  fromStartAt: Date;
  /** The last day; null - no end. */
  endsOn: Date | null;
  /** The location's word for a person, capitalized: «Тренер». */
  staffLabel: string;
  staffName: string;
  reason: string | null;
  /** Booking page of the location; null without one: no button. */
  link: string | null;
  timezone: string;
}
