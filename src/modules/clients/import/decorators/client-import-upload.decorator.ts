import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { UploadSizeInterceptor } from '../../../../shared/interceptors/upload-size.interceptor.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { CLIENT_IMPORT_MAX_BYTES } from '../constants/clients-import.constants.js';

export const ClientImportFile = () =>
  applyDecorators(
    UseInterceptors(
      new UploadSizeInterceptor(
        ErrorCode.CLIENT_IMPORT_FILE_TOO_LARGE,
        CLIENT_IMPORT_MAX_BYTES,
      ),
      FileInterceptor('file', {
        storage: memoryStorage(),
        limits: { fileSize: CLIENT_IMPORT_MAX_BYTES },
      }),
    ),
  );
