import type { ClientBotSettings } from '@prisma/client';
import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

const onOff = (value: unknown) => (value ? 'включено' : 'выключено');

export const CLIENT_BOT_AUDIT_FIELDS: FieldDescriptor<
  Omit<ClientBotSettings, 'brandId' | 'updatedAt'>
>[] = [
  { key: 'greeting' },
  { key: 'about' },
  { key: 'logoFileId', format: (id) => (id ? 'свой' : 'как у бизнеса') },
  { key: 'aiEnabled', format: onOff },
  { key: 'guestCapOff', format: (off) => onOff(!off) },
];
