/** The waitlist link of a guest: never mixed with the link of a booking. */
export class WaitlistTokenPayloadDto {
  typ: 'waitlist';
  waitlistEntryId: string;
  jti?: string;
}
