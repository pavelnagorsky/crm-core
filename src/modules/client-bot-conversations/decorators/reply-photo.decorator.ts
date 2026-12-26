import { applyDecorators, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { UploadSizeInterceptor } from '../../../shared/interceptors/upload-size.interceptor.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { REPLY_PHOTO_MAX_BYTES } from '../constants/conversation.constants.js';

export const ReplyPhoto = () =>
  applyDecorators(
    UseInterceptors(
      new UploadSizeInterceptor(
        ErrorCode.FILE_TOO_LARGE,
        REPLY_PHOTO_MAX_BYTES,
      ),
      FileInterceptor('file', {
        storage: memoryStorage(),
        limits: { fileSize: REPLY_PHOTO_MAX_BYTES },
      }),
    ),
  );
