import { minutes, Throttle } from '@nestjs/throttler';
import { ThrottlerName } from '../enums/throttler-name.enum.js';

/** A public page asks every few seconds, and each question may go on to another company. */
export const PollingRateLimit = (): MethodDecorator & ClassDecorator =>
  Throttle({ [ThrottlerName.SUSTAINED]: { limit: 30, ttl: minutes(1) } });
