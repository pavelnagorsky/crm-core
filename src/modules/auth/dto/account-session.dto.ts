import { ApiProperty } from '@nestjs/swagger';
import { AccountSession } from '../interfaces/account-session.interface.js';

export class AccountSessionDto {
  @ApiProperty({ type: String })
  id: string;

  @ApiProperty({ type: String, nullable: true })
  userAgent: string | null;

  @ApiProperty({
    type: Date,
    description: 'The last sign-in or access token refresh there',
  })
  lastActiveAt: Date;

  @ApiProperty({
    type: Boolean,
    description: 'The browser that sent the request',
  })
  current: boolean;

  static fromSession(session: AccountSession): AccountSessionDto {
    return Object.assign(new AccountSessionDto(), session);
  }
}
