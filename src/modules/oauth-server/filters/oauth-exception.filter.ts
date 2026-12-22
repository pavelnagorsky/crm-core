import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { OAuthErrorCode } from '../enums/oauth-error-code.enum.js';

/**
 * OAuth and metadata endpoints answer errors as RFC 6749 JSON `{ error, error_description }` without the cabinet's
 * `BaseResponseDto`, and never let a response be cached.
 */
@Catch()
export class OAuthExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(OAuthExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');

    if (!(exception instanceof HttpException)) {
      this.logger.error(
        `[${req.method} ${req.path}] ${String(exception)}`,
        exception instanceof Error ? exception.stack : undefined,
      );
      res
        .status(HttpStatus.INTERNAL_SERVER_ERROR)
        .json({ error: OAuthErrorCode.SERVER_ERROR });
      return;
    }
    const status = exception.getStatus();
    const body = exception.getResponse();
    if (
      typeof body === 'object' &&
      body &&
      'error' in body &&
      typeof body.error === 'string' &&
      Object.values(OAuthErrorCode).includes(body.error as OAuthErrorCode)
    ) {
      res.status(status).json(body);
      return;
    }
    if (status === HttpStatus.NOT_FOUND) {
      res.status(status).json({ error: 'not_found' });
      return;
    }
    res.status(status).json({
      error:
        status >= 500
          ? OAuthErrorCode.SERVER_ERROR
          : OAuthErrorCode.INVALID_REQUEST,
      error_description: exception.message,
    });
  }
}
