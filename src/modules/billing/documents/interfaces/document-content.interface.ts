import { DocumentRow } from './document-row.interface.js';

/** What is printed, word for word: stored with the file. */
export interface DocumentContent {
  title: string;
  /** Groups of rows, a line between them. */
  groups: DocumentRow[][];
  note: string;
}
