import { NotFoundException } from '@nestjs/common';
import { Claim } from '../../access/enums/claim.enum.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { cardRow } from '../../telegram/testing/telegram-rows.js';
import { personWith } from '../testing/team-bot-person.js';
import { OpenedClientCardBuilder } from './opened-client-card.builder.js';

const NOW = new Date('2026-12-04T09:41:00Z');
const card = cardRow({
  kind: TelegramCardKind.CLIENT,
  brandId: 'brand',
  locationId: null,
  bookingId: null,
  sourceId: 'c1',
  messageId: 7,
});
const phone = { text: '+375 29 123-45-67', whole: true };

const visit = (startAt: string, id: string) => ({
  bundleTitle: null,
  booking: {
    id,
    locationId: 'loc-1',
    startAt: new Date(startAt),
    items: [{ serviceTitle: 'Маникюр', staffName: 'Ольга' }],
  },
});

function setup(client: object | null, claim = Claim.BOOKING) {
  const canRead = vi.fn(async () => true);
  const builder = new OpenedClientCardBuilder(
    { registerBuilder: vi.fn() } as never,
    { freshUserAccess: async () => personWith(claim) } as never,
    { canRead } as never,
    {
      clientSummary: async () => ({
        visits: 4,
        noShows: 1,
        upcoming: visit('2026-12-05T11:00:00Z', 'b1'),
        lastVisit: visit('2026-11-12T09:00:00Z', 'b0'),
      }),
    } as never,
    {
      findInBrand: async () => {
        if (!client) throw new NotFoundException();
        return client;
      },
    } as never,
    { phone: async () => phone } as never,
    { reach: async () => ({}) } as never,
    {
      listByBrand: async () => [
        { id: 'loc-1', name: 'Центр', timezone: 'Europe/Minsk' },
      ],
    } as never,
    { client: () => 'https://klendo.by/client' } as never,
    {
      findWithoutClient: async () => ({
        id: 'draft',
        locationId: 'loc-1',
        day: '2026-12-05',
        time: '16:00',
      }),
    } as never,
  );
  return { builder, canRead };
}

const anna = {
  id: 'c1',
  firstName: 'Анна',
  lastName: 'Ковалёва',
  notes: 'Аллергия на акрил',
  bannedAt: null,
};

describe('OpenedClientCardBuilder', () => {
  it('shows the client with the nearest and the last visit', async () => {
    const { builder, canRead } = setup(anna);
    await expect(builder.build(card, 'olga', NOW)).resolves.toEqual({
      kind: 'client',
      data: {
        id: 'card-1',
        brand: card.brandId,
        client: 'c1',
        name: 'Анна Ковалёва',
        phone,
        lines: [
          'Ближайшая запись: 5 декабря, 14:00, Маникюр, Ольга',
          'Последний визит: 12 ноября, Маникюр, Ольга',
          '4 визита, 1 неявка',
        ],
        note: 'Аллергия на акрил',
        booking: 'b1',
        canBook: true,
        draft: { id: 'draft', day: '2026-12-05', time: '16:00' },
        // Without client:read the page of the cabinet does not open.
        url: null,
      },
    });
    canRead.mockResolvedValue(false);
    await expect(builder.build(card, 'olga', NOW)).resolves.toMatchObject({
      data: { booking: null },
    });
  });

  it('nothing is left of a client that is gone or not seen any more', async () => {
    const gone = {
      kind: 'client',
      data: { name: 'Клиент недоступен', phone: null, lines: [], note: null },
    };
    await expect(
      setup(null).builder.build(card, 'olga', NOW),
    ).resolves.toMatchObject(gone);
    await expect(
      setup(anna, Claim.INVENTORY).builder.build(card, 'olga', NOW),
    ).resolves.toMatchObject(gone);
  });
});
