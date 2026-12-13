/** Who the bonus notices reach (docs/loyalty-stage2-api.md, section 12, «Охват»). */
export interface BonusReach {
  clients: number;
  withEmail: number;
  locations: number;
  smsLocations: number;
}
