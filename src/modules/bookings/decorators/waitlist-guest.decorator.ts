import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { GroupWaitlistEntry } from '@prisma/client';

/** The waitlist entry of the link (JwtWaitlistClientGuard). */
export const WaitlistGuest = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): GroupWaitlistEntry => {
    const entry = ctx.switchToHttp().getRequest().user;
    if (!entry) throw new UnauthorizedException();
    return entry as GroupWaitlistEntry;
  },
);
