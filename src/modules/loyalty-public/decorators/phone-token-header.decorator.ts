import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';

/** The X-Phone-Token header: the proof of a confirmed phone kept by the booking form. */
export const PhoneTokenHeader = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string | undefined =>
    context.switchToHttp().getRequest<Request>().get('X-Phone-Token'),
);
