import { Prisma } from '@prisma/client';
import { ClientButton } from './client-button.type.js';

/** A button that stands for something kept with the message; its owner knows the shape of `value`. */
export interface ClientBotChoice {
  label: string;
  style?: ClientButton['style'];
  /** Neighbours with the same value stand in one row; missing: a row of its own. */
  row?: string;
  value: Prisma.InputJsonObject;
}
