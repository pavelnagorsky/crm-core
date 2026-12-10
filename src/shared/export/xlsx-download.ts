import { StreamableFile } from '@nestjs/common';
import { XlsxFile } from '../xlsx/interfaces/xlsx-file.interface.js';
import { XlsxUtils } from '../xlsx/xlsx.utils.js';

/** The response of a download: only its headers are set, Nest writes the body. */
export interface DownloadResponse {
  setHeader(name: string, value: string): void;
}

/** An xlsx file as the body of a download, under its own name. */
export function xlsxDownload(
  res: DownloadResponse,
  file: XlsxFile,
): StreamableFile {
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${file.filename}"`,
  );
  return new StreamableFile(file.stream, { type: XlsxUtils.mimeType });
}
