import { ApiProperty } from '@nestjs/swagger';

export class ClientLinkResponseDto {
  @ApiProperty({ type: String })
  token: string;

  @ApiProperty({ type: String, format: 'uri' })
  manageUrl: string;

  @ApiProperty({
    type: String,
    example: 'https://klendo.by/v/Ab3dE7k',
    description:
      'Short link of the booking with the scheme, for a QR code and messengers ({link} in SMS is the same without it); created on first use and never changes. Opens the booking page (the review form of a completed visit) while client access lasts',
  })
  shortUrl: string;
}
