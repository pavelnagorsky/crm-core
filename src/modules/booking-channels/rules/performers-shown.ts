import { StaffKind } from '@prisma/client';
import { PerformersShown } from '../interfaces/performers-shown.interface.js';

/** A location without a published page names its people and not its resources, as the page of a booking does. */
export const DEFAULT_PERFORMERS_SHOWN: PerformersShown = {
  showStaff: true,
  showResources: false,
};

/** Whether the booking page of the location names them. */
export function isKindShown(
  { showStaff, showResources }: PerformersShown,
  kind: StaffKind,
): boolean {
  return kind === StaffKind.RESOURCE ? showResources : showStaff;
}
