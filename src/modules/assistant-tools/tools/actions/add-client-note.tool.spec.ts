import { testLinks } from '../../testing/test-links.js';
import { AddClientNoteTool } from './add-client-note.tool.js';
import { CLIENT_ID, writeContext } from './testing/actions-context.js';

const client = {
  id: CLIENT_ID,
  firstName: 'Анна',
  lastName: 'Ковалёва',
  notes: 'Любит кофе',
};

function setup(notes: string | null = client.notes, saved = true) {
  const clients = {
    findInBrand: vi.fn(async () => ({ ...client, notes })),
    addNote: vi.fn(async () =>
      saved ? { ...client, notes: 'Любит кофе\nАллергия' } : null,
    ),
  };
  return {
    clients,
    tool: new AddClientNoteTool(clients as never, testLinks()),
  };
}

const input = { client_id: CLIENT_ID, text: 'Аллергия' };

describe('add_client_note', () => {
  it('shows what is written and what will be added', async () => {
    const result = await setup().tool.preview(input, writeContext());
    expect(result).toMatchObject({
      preview: {
        subject: 'Анна Ковалёва',
        lines: [expect.stringContaining('Любит кофе'), 'Добавим:'],
        quote: 'Аллергия',
        place: null,
      },
    });
  });

  it('adds a line as the person', async () => {
    const { tool, clients } = setup();
    const result = await tool.run(input, writeContext());
    expect(clients.addNote).toHaveBeenCalledWith(
      writeContext().brandId,
      CLIENT_ID,
      'Аллергия',
      expect.objectContaining({ id: 'user-1' }),
    );
    expect(result).toMatchObject({ targetId: CLIENT_ID });
  });

  it('refuses in words when the note is full', async () => {
    const { tool } = setup('а'.repeat(1000), false);
    expect(await tool.preview(input, writeContext())).toMatchObject({
      refusal: { errorCode: 'CLIENT_NOTE_TOO_LONG' },
    });
    expect(await tool.run(input, writeContext())).toMatchObject({
      forPerson: expect.stringContaining('почти полная'),
    });
  });
});
