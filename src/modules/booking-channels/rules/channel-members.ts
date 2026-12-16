import { ChannelMembersInput } from '../interfaces/channel-members-input.interface.js';

/**
 * The locations of a channel as requested, or null (BOOKING_CHANNEL_LOCATIONS_INVALID): no
 * repeats, only active locations of the brand, at least `minimum`, the widget's own location kept.
 */
export function normalizeMembers(input: ChannelMembersInput): string[] | null {
  const { ownerId, requested, activeBrandIds, minimum } = input;
  if (new Set(requested).size !== requested.length) return null;
  if (requested.some((id) => !activeBrandIds.has(id))) return null;
  if (requested.length < minimum) return null;
  if (ownerId !== undefined && !requested.includes(ownerId)) return null;
  return [...requested];
}

/** The anchor of a network page: the current one while it is a member, else the first member. */
export function nextAnchor(members: readonly string[], anchorId: string): string {
  return members.includes(anchorId) ? anchorId : (members[0] ?? anchorId);
}
