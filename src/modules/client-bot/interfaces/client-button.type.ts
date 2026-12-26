import { ClientPress } from './client-press.type.js';

export type ClientButton = {
  label: string;
  style: 'success' | 'primary' | 'danger' | null;
} & ({ press: ClientPress } | { url: string });
