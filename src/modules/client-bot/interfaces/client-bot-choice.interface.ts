import { Prisma } from '@prisma/client';
import { ClientButton } from './client-button.type.js';

/** A button that stands for something kept with the message; its owner knows the shape of `value`. */
export interface ClientBotChoice {
  label: string;
  style?: ClientButton['style'];
  value: Prisma.InputJsonObject;
}
