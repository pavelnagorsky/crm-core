import { ApiProperty } from '@nestjs/swagger';

/** Mailings consent of the booking client, for the switch on the guest booking screen. */
export class ClientBookingMailingsDto {
  @ApiProperty({
    type: Boolean,
    description:
      'The brand has a mailing scenario on or sent a mailing in the last 90 days; show the switch only then',
  })
  available: boolean;

  @ApiProperty({ type: Boolean })
  optedOut: boolean;
}
