import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { REPLY_LENGTH } from '../constants/conversation.constants.js';
import { ReplyClientDialogDto } from './reply-client-dialog.dto.js';

const isTaken = async (body: object) =>
  (
    await validate(
      plainToInstance(ReplyClientDialogDto, {
        takeOver: false,
        idempotencyKey: 'key',
        ...body,
      }),
      { whitelist: true, forbidNonWhitelisted: true },
    )
  ).length === 0;

const line = (text: string, look: object = {}) => ({
  spans: [{ text, ...look }],
});

describe('ReplyClientDialogDto', () => {
  it.each([
    [{ lines: [line('Да'), { spans: [] }, line('Ждём', { bold: true })] }],
    [{ lines: [line('Адрес', { url: 'https://klendo.by/a?b=1' })] }],
    [{ lines: [], photoId: 'key' }],
    [{ lines: [line('я'.repeat(REPLY_LENGTH - 1))] }],
  ])('takes %j', async (body) => expect(await isTaken(body)).toBe(true));

  it.each([
    [{ lines: [] }],
    [{ lines: [line('  ')] }],
    [{ lines: [line('Да')], idempotencyKey: '' }],
    [{ lines: 'Да' }],
    [{ lines: [null] }],
    [{ lines: [{}] }],
    [{ lines: [line('я'.repeat(REPLY_LENGTH))] }],
    [{ lines: [line('Да', { url: 'javascript:alert(1)' })] }],
    [{ lines: [line('Да', { url: 'tg://user?id=1' })] }],
    [{ lines: [line('Да', { color: 'red' })] }],
    [{ lines: [{ spans: Array(401).fill({ text: 'я' }) }] }],
  ])('refuses %j', async (body) => expect(await isTaken(body)).toBe(false));
});
