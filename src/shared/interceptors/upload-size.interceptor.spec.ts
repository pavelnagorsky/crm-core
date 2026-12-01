import {
  ExecutionContext,
  HttpStatus,
  PayloadTooLargeException,
} from '@nestjs/common';
import { lastValueFrom, throwError } from 'rxjs';
import { AppException } from '../exceptions/app.exception.js';
import { ErrorCode } from '../validation/error-codes.enum.js';
import { UploadSizeInterceptor } from './upload-size.interceptor.js';

const run = (error: Error) =>
  lastValueFrom(
    new UploadSizeInterceptor(
      ErrorCode.CLIENT_IMPORT_FILE_TOO_LARGE,
      5 * 1024 * 1024,
    ).intercept({} as ExecutionContext, {
      handle: () => throwError(() => error),
    }),
  ).then(
    () => null,
    (caught: unknown) => caught,
  );

describe('UploadSizeInterceptor', () => {
  it('names the code and the limit of an oversized upload', async () => {
    const error = (await run(new PayloadTooLargeException())) as AppException;
    expect(error).toBeInstanceOf(AppException);
    expect(error.errorCode).toBe(ErrorCode.CLIENT_IMPORT_FILE_TOO_LARGE.code);
    expect(error.getStatus()).toBe(HttpStatus.PAYLOAD_TOO_LARGE);
    expect(error.payload).toEqual({ maxMb: 5 });
  });

  it('leaves other errors alone', async () => {
    const error = new Error('other');
    expect(await run(error)).toBe(error);
  });
});
