import { ApiProperty } from '@nestjs/swagger';
import {
  SMS_CLIENT_NAME_RESERVE,
  SMS_MAX_GSM,
  SMS_MAX_UCS2,
} from '../constants/sms-text.constants.js';
import { SmsLengthContext } from '../interfaces/sms-length-context.interface.js';

/** Values for the worst-case length the editor shows (rules/sms-length.rules.ts). */
export class SmsLengthContextDto {
  @ApiProperty({ type: String, description: 'Brand name' })
  salon: string;

  @ApiProperty({ type: String, nullable: true })
  address: string | null;

  @ApiProperty({ type: String, nullable: true })
  locationPhone: string | null;

  @ApiProperty({
    type: String,
    description: 'Longest name of an active staff member; empty without staff',
  })
  longestStaff: string;

  @ApiProperty({
    type: String,
    example: 'klendo.by/v/Ab3dE7k',
    description: 'A booking short link of the real length, for {link}',
  })
  link: string;

  @ApiProperty({
    type: String,
    example: 'klendo.by/b/salon/centr',
    description:
      'The booking link of the location of the real length, for {link} of the abonement and bonus texts: its own page or its address in the network page; the short link sample without a page',
  })
  bookingPageLink: string;

  @ApiProperty({
    type: String,
    example: 'https://klendo.by/c/Ab3dE7kLmNp',
    description:
      'A link to the public page of a certificate of the real length, for {link} of the certificate texts',
  })
  certificateLink: string;

  @ApiProperty({
    type: String,
    example: 'BYN',
    description:
      'Currency of the location. Worst case of {amount} and {balance} in the certificate texts: "99 999,99 <currency>" as ru-RU currency label with no-break spaces (the longest amount label: a whole amount has no fraction); {validUntil} is "00.00.0000", {code} is "XXX-XXXX"',
  })
  currency: string;

  @ApiProperty({ type: Number, example: SMS_CLIENT_NAME_RESERVE })
  clientNameReserve: number;

  @ApiProperty({ type: Number, example: SMS_MAX_UCS2 })
  maxUcs2: number;

  @ApiProperty({ type: Number, example: SMS_MAX_GSM })
  maxGsm: number;

  static fromContext(this: void, context: SmsLengthContext): SmsLengthContextDto {
    return {
      salon: context.salon,
      address: context.address,
      locationPhone: context.locationPhone,
      longestStaff: context.longestStaff,
      link: context.link,
      bookingPageLink: context.bookingPageLink,
      certificateLink: context.certificateLink,
      currency: context.currency,
      clientNameReserve: SMS_CLIENT_NAME_RESERVE,
      maxUcs2: SMS_MAX_UCS2,
      maxGsm: SMS_MAX_GSM,
    };
  }
}
