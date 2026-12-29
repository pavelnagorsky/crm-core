import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { PermissionScope } from '../../access/enums/permission-scope.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { ClientQuestionAction } from '../../telegram/interfaces/client-question-card.interface.js';
import { conversationTable } from '../testing/conversation-table.js';
import { chat, conversation, NOON } from '../testing/fixtures.js';
import { TelegramQuestions } from './telegram-questions.service.js';

const user = (locationId = 'loc') =>
  ({
    sub: 'maria',
    brandMemberships: [],
    locationMemberships: [],
    permissions: {
      [`${PermissionScope.LOCATION}:${locationId}`]: {
        [Claim.BOOKING]: PermissionAccess.WRITE,
      },
    },
  }) as unknown as TokenPayloadDto;

function setup({
  row = conversation(),
  over = {},
  actions = ['reply'] as ClientQuestionAction[],
  prompted = null as string | null,
  card = null as { kind: string; sourceId: string | null } | null,
} = {}) {
  const table = conversationTable([row]);
  const staff = {
    reply: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    isTaken: vi.fn(async () => false),
  };
  const prompts = {
    remember: vi.fn(async () => undefined),
    conversationOf: async () => prompted,
  };
  const sendOne = vi.fn(async () => undefined);
  const service = new TelegramQuestions(
    table.store,
    staff as never,
    {} as never,
    {
      of: async ({ id }: { id: string }) => ({ id, notes: ['Центр'], actions }),
    } as never,
    prompts as never,
    { findById: async () => chat(over) } as never,
    { findByUser: async () => ({ id: 'link' }) } as never,
    { findByMessage: async () => card, sendOne } as never,
  );
  return { ...table, staff, prompts, sendOne, service };
}

const question = {
  kind: TelegramCardKind.CLIENT_QUESTION,
  sourceId: 'conversation',
};

describe('TelegramQuestions', () => {
  it('a person of another location sees nothing', async () => {
    const { service } = setup();
    await expect(
      service.card(user('other'), 'conversation'),
    ).rejects.toMatchObject({ status: HttpStatus.FORBIDDEN });
    await expect(service.card(user(), 'unknown')).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
  });

  it('remembers the prompt only while the person may answer', async () => {
    const { service, prompts } = setup();
    expect(await service.prompt(user(), 'conversation', 7)).toBeNull();
    expect(prompts.remember).toHaveBeenCalledWith('link', 7, 'conversation');
    const late = setup({ actions: ['takeOver'] });
    expect(await late.service.prompt(user(), 'conversation', 7)).toMatchObject({
      actions: ['takeOver'],
    });
    expect(late.prompts.remember).not.toHaveBeenCalled();
  });

  it.each([
    ['the prompt', { prompted: 'conversation' }],
    ['the card itself', { card: question }],
  ])('a reply to %s goes to the client', async (_, options) => {
    const { service, staff, sendOne } = setup(options);
    expect(await service.reply(user(), 7, 'Да, можно', 'telegram:7:42')).toBe(
      'SENT',
    );
    expect(sendOne).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: TelegramCardKind.CLIENT_QUESTION,
        sourceId: 'conversation',
        dedupeKey: 'reply:telegram:7:42',
        payload: { afterReply: true, note: null },
      }),
    );
    expect(staff.reply).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: 'maria', takeOver: false }),
    );
  });

  it('a reply to the AI is for the AI, to anything else - unclear', async () => {
    const ai = setup({
      card: { kind: TelegramCardKind.ASSISTANT, sourceId: 'request' },
    });
    expect(
      await ai.service.reply(user(), 7, 'А завтра?', 'telegram:7:42'),
    ).toBe('NOT_A_QUESTION');
    expect(ai.sendOne).not.toHaveBeenCalled();
    const notice = setup({
      card: { kind: TelegramCardKind.NOTICE, sourceId: 'notice' },
    });
    expect(await notice.service.reply(user(), 7, 'Ок', 'telegram:7:42')).toBe(
      'UNCLEAR',
    );
    expect(await setup().service.reply(user(), 7, 'Ок', 'telegram:7:42')).toBe(
      'UNCLEAR',
    );
  });

  it('says that the answer did not go when somebody else leads', async () => {
    const { service, staff, sendOne } = setup({ card: question });
    staff.reply.mockRejectedValue(
      new AppException(ErrorCode.CLIENT_DIALOG_TAKEN, HttpStatus.CONFLICT),
    );
    expect(await service.reply(user(), 7, 'Да', 'telegram:7:42')).toBe('TAKEN');
    expect(sendOne).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: { afterReply: true, note: 'Ваш ответ не отправлен.' },
      }),
    );
  });

  it('a repeat of an answer that has gone is «sent», whatever has happened since', async () => {
    const { service, staff } = setup({
      card: question,
      row: conversation({ status: 'CLOSED', closedAt: NOON }),
    });
    staff.isTaken.mockResolvedValue(true);
    expect(await service.reply(user(), 7, 'Да', 'telegram:7:42')).toBe('SENT');
    expect(staff.isTaken).toHaveBeenCalledWith('maria', 'telegram:7:42');
    expect(staff.reply).not.toHaveBeenCalled();
  });

  it('a closed question or a muted person gets no answer', async () => {
    for (const options of [
      { row: conversation({ status: 'CLOSED', closedAt: NOON }) },
      { over: { mutedAt: NOON } },
    ]) {
      const { service, staff } = setup({ card: question, ...options });
      expect(await service.reply(user(), 7, 'Да', 'telegram:7:42')).toBe(
        'CLOSED',
      );
      expect(staff.reply).not.toHaveBeenCalled();
    }
  });

  it('closing the talk of another person shows the card, not an error', async () => {
    const { service, staff } = setup();
    staff.close.mockRejectedValue(
      new AppException(ErrorCode.CLIENT_DIALOG_TAKEN, HttpStatus.CONFLICT),
    );
    expect(await service.close(user(), 'conversation')).toMatchObject({
      id: 'conversation',
    });
  });
});
