/** What `normalizeMembers` checks a requested list of channel locations against. */
export interface ChannelMembersInput {
  /** The widget's own location: it must stay in the list. Absent for a page. */
  ownerId?: string;
  requested: readonly string[];
  /** Active locations of the channel's brand. */
  activeBrandIds: ReadonlySet<string>;
  /** Two for a network page, one for a widget. */
  minimum: number;
}
