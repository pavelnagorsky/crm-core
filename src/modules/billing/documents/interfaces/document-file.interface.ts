import { DocumentContent } from './document-content.interface.js';

export interface DocumentFile {
  bytes: Buffer;
  mimeType: string;
  /** null: a copy of somebody else's document. */
  content: DocumentContent | null;
}
