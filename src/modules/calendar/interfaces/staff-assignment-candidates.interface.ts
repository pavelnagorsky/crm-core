export interface StaffAssignmentCandidates {
  itemId: string;
  /** Lines of one stage need distinct staff; a staff member may go on to the next stage. */
  stage: number;
  staffIds: readonly string[];
}
