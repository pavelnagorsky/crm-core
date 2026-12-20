import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { GroupWaitlistEntry } from '@prisma/client';
import { isUUID } from 'class-validator';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { IJwtConfig } from '../../../config/interfaces/jwt-config.interface.js';
import { GroupWaitlistFacade } from '../../group-sessions/group-waitlist.facade.js';
import { WaitlistTokenPayloadDto } from '../dto/waitlist-token-payload.dto.js';

export const WAITLIST_CLIENT_JWT_STRATEGY = 'waitlist-client-jwt';

/** The waitlist link: its entry until the retention cron deletes it (30 days after the session). */
@Injectable()
export class JwtWaitlistClientStrategy extends PassportStrategy(
  Strategy,
  WAITLIST_CLIENT_JWT_STRATEGY,
) {
  constructor(
    config: ConfigService,
    private readonly waitlists: GroupWaitlistFacade,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<IJwtConfig>('jwt')!.bookingClientTokenSecret,
      algorithms: ['HS256'],
    });
  }

  async validate(
    payload: WaitlistTokenPayloadDto,
  ): Promise<GroupWaitlistEntry> {
    if (
      payload?.typ !== 'waitlist' ||
      typeof payload.waitlistEntryId !== 'string' ||
      !isUUID(payload.waitlistEntryId)
    )
      throw new UnauthorizedException('Invalid waitlist token');
    const entry = await this.waitlists.find(payload.waitlistEntryId);
    if (!entry) throw new UnauthorizedException('Waitlist link is unavailable');
    return entry;
  }
}
