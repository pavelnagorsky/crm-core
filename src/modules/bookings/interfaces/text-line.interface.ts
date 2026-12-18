import { StaffKind } from '@prisma/client';

/** A booking line as the text of a notice sees it. */
export interface TextLine {
  serviceTitle: string;
  stage: number;
  staffKind: StaffKind;
  /** Guests on a resource line, 1 elsewhere. */
  people: number;
  serviceDuration: number;
  /** An hourly line: its length is part of the text. */
  hourly: boolean;
}
