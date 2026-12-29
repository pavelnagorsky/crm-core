import { TeamBookingDraft } from '@prisma/client';
import { FoundClientDto } from '../../team-bot/dto/found-client.dto.js';
import { BookingDraftNotice } from '../enums/booking-draft-notice.enum.js';

/** What belongs to this answer only and is not kept in the draft. */
export interface DraftExtras {
  notice?: BookingDraftNotice;
  /** What a refused time means here; by default it was taken. */
  misfit?: BookingDraftNotice;
  clients?: { found: FoundClientDto[]; total: number };
  /** Services found by the typed title. */
  foundServiceIds?: string[];
  categoryId?: string;
  /** Another booking the person did not finish. */
  unfinished?: TeamBookingDraft | null;
}
