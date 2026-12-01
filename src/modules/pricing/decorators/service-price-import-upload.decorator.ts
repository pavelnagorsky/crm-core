import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { SERVICE_PRICE_IMPORT_MAX_BYTES } from '../constants/service-price-import.constants.js';
import { UploadSizeInterceptor } from '../../../shared/interceptors/upload-size.interceptor.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

/** A price file upload in memory; larger than `maxBytes` gives 413 PRICE_IMPORT_FILE_TOO_LARGE. */
export const ServicePriceImportFile = (maxBytes = SERVICE_PRICE_IMPORT_MAX_BYTES) =>
  applyDecorators(
    UseInterceptors(
      new UploadSizeInterceptor(
        ErrorCode.PRICE_IMPORT_FILE_TOO_LARGE,
        maxBytes,
      ),
      FileInterceptor('file', {
        storage: memoryStorage(),
        limits: { fileSize: maxBytes },
      }),
    ),
  );
