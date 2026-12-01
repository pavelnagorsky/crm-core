import {
  CallHandler,
  ExecutionContext,
  HttpStatus,
  NestInterceptor,
  PayloadTooLargeException,
} from '@nestjs/common';
import { catchError, Observable, throwError } from 'rxjs';
import { AppException } from '../exceptions/app.exception.js';
import { ErrorCodeEntry } from '../interfaces/error-code-entry.interface.js';

const BYTES_IN_MB = 1024 * 1024;

/**
 * Gives an upload over the limit its domain code and `{ maxMb }`. `FileInterceptor` reports the
 * multer size limit as `PayloadTooLargeException`; this interceptor stands before it.
 */
export class UploadSizeInterceptor implements NestInterceptor {
  constructor(
    private readonly entry: ErrorCodeEntry,
    private readonly maxBytes: number,
  ) {}

  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) =>
        throwError(() =>
          error instanceof PayloadTooLargeException
            ? new AppException(this.entry, HttpStatus.PAYLOAD_TOO_LARGE, {
                maxMb: Math.floor(this.maxBytes / BYTES_IN_MB),
              })
            : error,
        ),
      ),
    );
  }
}
