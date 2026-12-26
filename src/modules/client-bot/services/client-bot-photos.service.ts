import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { FileStorageScope } from '../../files/enums/file-storage-scope.enum.js';
import { PrivateObjectsService } from '../../files/services/private-objects.service.js';
import { PHOTO_MAX_BYTES } from '../constants/client-bot.constants.js';

const JPEG_START = Buffer.from([0xff, 0xd8, 0xff]);

/** Photos clients send: private, read by short-lived links, deleted with their messages. */
@Injectable()
export class ClientBotPhotos {
  constructor(private readonly objects: PrivateObjectsService) {}

  save(botId: string, bytes: Buffer): Promise<string> {
    if (
      bytes.length > PHOTO_MAX_BYTES ||
      !bytes.subarray(0, JPEG_START.length).equals(JPEG_START)
    )
      throw new AppException(
        ErrorCode.FILE_INVALID_TYPE,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    return this.objects.save(
      {
        buffer: bytes,
        originalname: 'photo.jpg',
        mimetype: 'image/jpeg',
        size: bytes.length,
      },
      FileStorageScope.CLIENT_BOT,
      botId,
    );
  }

  /** The process names a photo it has just saved for this bot. */
  isOf(botId: string, photoKey: string): boolean {
    return photoKey.startsWith(`${FileStorageScope.CLIENT_BOT}/${botId}/`);
  }

  async url(photoKey: string): Promise<string> {
    return (await this.objects.sign(photoKey, 'photo.jpg')).url;
  }

  /** The keys that are gone. */
  delete(photoKeys: string[]): Promise<string[]> {
    return this.objects.delete(photoKeys);
  }
}
