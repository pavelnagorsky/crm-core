import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { WAITLIST_CLIENT_JWT_STRATEGY } from '../strategies/jwt-waitlist-client.strategy.js';

@Injectable()
export class JwtWaitlistClientGuard extends AuthGuard(
  WAITLIST_CLIENT_JWT_STRATEGY,
) {}
