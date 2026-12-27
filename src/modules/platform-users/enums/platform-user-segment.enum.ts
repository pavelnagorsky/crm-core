/** Each person is in exactly one: an owner of a living business, else a member of one, else without a business. */
export enum PlatformUserSegment {
  OWNER = 'OWNER',
  STAFF = 'STAFF',
  NONE = 'NONE',
}
