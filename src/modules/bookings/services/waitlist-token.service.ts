import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { IFrontendConfig } from '../../../config/interfaces/frontend-config.interface.js';
import { IJwtConfig } from '../../../config/interfaces/jwt-config.interface.js';
import { WaitlistTokenPayloadDto } from '../dto/waitlist-token-payload.dto.js';

/** Signs the link to the waitlist status of a guest (docs/group-sessions-api.md, «Лист ожидания»). */
@Injectable()
export class WaitlistTokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  generate(waitlistEntryId: string): string {
    const secret = this.config.get<IJwtConfig>('jwt')!.bookingClientTokenSecret;
    if (!secret) throw new Error('BOOKING_CLIENT_TOKEN_SECRET must be set');
    return this.jwtService.sign(
      {
        typ: 'waitlist',
        waitlistEntryId,
        jti: randomUUID(),
      } satisfies WaitlistTokenPayloadDto,
      { secret, algorithm: 'HS256' },
    );
  }

  statusUrl(token: string): string {
    const domain = this.config.get<IFrontendConfig>('frontend')!.domain;
    const url = new URL('/booking/waitlist', domain);
    url.hash = new URLSearchParams({ token }).toString();
    return url.toString();
  }
}
