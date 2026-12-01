import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { PRODUCT_IMPORT_MAX_BYTES } from '../constants/product-import.constants.js';
import { UploadSizeInterceptor } from '../../../shared/interceptors/upload-size.interceptor.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';

/** A product file in memory; a larger one gives 413 PRODUCT_IMPORT_FILE_TOO_LARGE. */
export const ProductImportFile = () =>
  applyDecorators(
    UseInterceptors(
      new UploadSizeInterceptor(
        ErrorCode.PRODUCT_IMPORT_FILE_TOO_LARGE,
        PRODUCT_IMPORT_MAX_BYTES,
      ),
      FileInterceptor('file', {
        storage: memoryStorage(),
        limits: { fileSize: PRODUCT_IMPORT_MAX_BYTES },
      }),
    ),
  );
