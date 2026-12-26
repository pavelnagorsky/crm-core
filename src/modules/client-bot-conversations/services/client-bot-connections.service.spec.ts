import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { ClientBotConnections } from './client-bot-connections.service.js';

const createdAt = new Date('2026-12-20T10:00:00Z');

function setup(
  chats: { locationId: string | null; openAt?: string }[],
  led: string[],
) {
  const ofClient = vi.fn().mockResolvedValue(
    chats.map(({ locationId }, index) => ({
      id: `chat${index}`,
      locationId,
      createdAt,
    })),
  );
  const openOf = async () =>
    new Map(
      chats.flatMap(({ openAt }, index) =>
        openAt ? [[`chat${index}`, { locationId: openAt }]] : [],
      ),
    );
  const service = new ClientBotConnections(
    { ofClient } as never,
    { openOf } as never,
    {
      findInBrand: vi.fn().mockResolvedValue({ phone: '+375291112233' }),
    } as never,
    {
      listByBrand: vi
        .fn()
        .mockResolvedValue([{ id: 'centre' }, { id: 'east' }]),
    } as never,
  );
  const permissions = Object.fromEntries(
    led.map((id) => [
      `L:${id}`,
      { [Claim.BOOKING]: PermissionAccess.READ_WRITE },
    ]),
  );
  return {
    find: () => service.of('brand', 'client', { permissions } as never),
    ofClient,
  };
}

describe('ClientBotConnections.of', () => {
  it('leads to the location of the open question, not to the chosen one', async () => {
    const chats = [{ locationId: 'centre', openAt: 'east' }];
    expect(await setup(chats, ['centre', 'east']).find()).toEqual({
      chatId: 'chat0',
      locationId: 'east',
      connectedAt: createdAt,
    });
    expect(await setup(chats, ['centre']).find()).toBeNull();
  });

  it('leads to the chosen location', async () => {
    const chats = [{ locationId: 'east' }];
    expect(await setup(chats, ['centre', 'east']).find()).toMatchObject({
      locationId: 'east',
    });
    expect(await setup(chats, ['centre']).find()).toBeNull();
  });

  it('leads to a location of the reader when none is chosen', async () => {
    expect(await setup([{ locationId: null }], ['east']).find()).toMatchObject({
      locationId: 'east',
    });
  });

  it('takes the next chat when the last one is of a foreign location', async () => {
    expect(
      await setup(
        [{ locationId: 'centre' }, { locationId: 'east' }],
        ['east'],
      ).find(),
    ).toMatchObject({ chatId: 'chat1', locationId: 'east' });
  });

  it('asks nothing for a reader without the right to dialogues', async () => {
    const { find, ofClient } = setup([{ locationId: null }], []);
    expect(await find()).toBeNull();
    expect(ofClient).not.toHaveBeenCalled();
  });

  it('looks for the chats by the card and its phone', async () => {
    const { find, ofClient } = setup([], ['east']);
    await find();
    expect(ofClient).toHaveBeenCalledWith('brand', {
      id: 'client',
      phone: '+375291112233',
    });
  });
});
