import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { REVIEW_IMPORT_MAX_BYTES } from '../constants/review-import.constants.js';
import { UploadSizeInterceptor } from '../../../../shared/interceptors/upload-size.interceptor.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';

export const ReviewImportFile = () =>
  applyDecorators(
    UseInterceptors(
      new UploadSizeInterceptor(
        ErrorCode.REVIEW_IMPORT_FILE_TOO_LARGE,
        REVIEW_IMPORT_MAX_BYTES,
      ),
      FileInterceptor('file', {
        storage: memoryStorage(),
        limits: { fileSize: REVIEW_IMPORT_MAX_BYTES },
      }),
    ),
  );
