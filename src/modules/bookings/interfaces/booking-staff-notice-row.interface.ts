import { BookingChannel, BookingStatus, StaffKind } from '@prisma/client';
import { TermForms } from '../../location/terms/interfaces/term-forms.interface.js';

/** A booking with its masters as staff notifications read it; deleted ones too. */
export interface BookingStaffNoticeRow {
  id: string;
  locationId: string;
  status: BookingStatus;
  channel: BookingChannel;
  deletedAt: Date | null;
  startAt: Date;
  endAt: Date;
  clientFirstName: string;
  clientLastName: string;
  /** The word of the location for a resource: «2 стола» in the visit text. */
  resourceTerm: TermForms;
  items: {
    staffId: string;
    staffName: string;
    staffKind: StaffKind;
    staffUserId: string | null;
    serviceId: string;
    serviceTitle: string;
    stage: number;
    people: number;
    serviceDuration: number;
    hourly: boolean;
  }[];
}
