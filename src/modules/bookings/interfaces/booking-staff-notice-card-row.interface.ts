import { BookingStatus, CancelledBy, Prisma } from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { BookingStaffNoticeRow } from './booking-staff-notice-row.interface.js';

/** A booking with its current state for a live staff card (the Telegram bot); deleted ones too. */
export interface BookingStaffNoticeCardRow extends BookingStaffNoticeRow {
  version: number;
  clientId: string | null;
  notes: string | null;
  phoneUnverified: boolean;
  cancelledBy: CancelledBy | null;
  cancellationReason: string | null;
  groupSessionId: string | null;
  clientPhone: string | null;
  internalNotes: string | null;
  /** What the client pays for the services. */
  total: Prisma.Decimal;
  /** The status path, oldest first; empty for bookings older than it. */
  steps: {
    status: BookingStatus;
    at: Date;
    actorName: string | null;
    actorRole: AuditActorRole;
    automatic: boolean;
  }[];
}
