import { Injectable, Logger } from '@nestjs/common';
import { FileBucket } from '../enums/file-bucket.enum.js';
import { FileStorageScope } from '../enums/file-storage-scope.enum.js';
import { SignedFileUrl } from '../interfaces/signed-file-url.interface.js';
import { FileStorageService } from './file-storage.service.js';

/** Private objects without a row of their own: the module that saves one keeps its key and deletes it. */
@Injectable()
export class PrivateObjectsService {
  private readonly logger = new Logger(PrivateObjectsService.name);

  constructor(private readonly storage: FileStorageService) {}

  async save(
    file: Pick<
      Express.Multer.File,
      'buffer' | 'originalname' | 'mimetype' | 'size'
    >,
    scope: FileStorageScope,
    ownerId: string,
  ): Promise<string> {
    const { storageKey } = await this.storage.save(
      FileBucket.PRIVATE,
      file as Express.Multer.File,
      scope,
      ownerId,
    );
    return storageKey;
  }

  sign(storageKey: string, fileName: string): Promise<SignedFileUrl> {
    return this.storage.signPrivateUrl(storageKey, fileName);
  }

  /** The keys that are gone; the others are only logged, so their owner keeps them and tries again. */
  async delete(storageKeys: string[]): Promise<string[]> {
    const deleted: string[] = [];
    for (const storageKey of storageKeys)
      try {
        await this.storage.delete(FileBucket.PRIVATE, storageKey);
        deleted.push(storageKey);
      } catch {
        this.logger.warn(`Private object left in storage: ${storageKey}`);
      }
    return deleted;
  }
}
