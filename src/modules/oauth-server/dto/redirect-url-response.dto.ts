import { ApiProperty } from '@nestjs/swagger';

export class RedirectUrlResponseDto {
  @ApiProperty({
    description:
      'The AI agent program address to open next: with the code, or with error=access_denied',
    example:
      'https://chatgpt.com/connector/oauth/callback?code=...&state=...&iss=https%3A%2F%2Fmcp.klendo.by',
  })
  redirectUrl: string;

  constructor(redirectUrl: string) {
    this.redirectUrl = redirectUrl;
  }
}
