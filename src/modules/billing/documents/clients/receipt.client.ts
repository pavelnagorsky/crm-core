import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { firstValueFrom } from 'rxjs';
import {
  RECEIPT_MAX_BYTES,
  RECEIPT_TIMEOUT_MS,
} from '../constants/receipt-limits.js';
import { ReceiptFile } from '../interfaces/receipt-file.interface.js';

const MIME_TYPES = ['application/pdf', 'text/html'];

/** Reads the receipt a payment company has made: its link may stop working one day. */
@Injectable()
export class ReceiptClient {
  constructor(private readonly http: HttpService) {}

  /** Throws when there is no document behind the link. */
  async read(url: string): Promise<ReceiptFile> {
    const { data, headers } = await firstValueFrom(
      this.http.get<ArrayBuffer>(url, {
        responseType: 'arraybuffer',
        timeout: RECEIPT_TIMEOUT_MS,
        maxContentLength: RECEIPT_MAX_BYTES,
        // The address was checked, another one would not be.
        maxRedirects: 0,
      }),
    );
    const contentType = String(headers['content-type'] ?? '').toLowerCase();
    if (!MIME_TYPES.some((type) => contentType.startsWith(type)))
      throw new Error(`the receipt came as "${contentType}"`);
    return { bytes: Buffer.from(data), mimeType: contentType.slice(0, 100) };
  }
}
