import { DurationMode, Prisma, ServiceKind } from '@prisma/client';
import { ServiceCatalogKind } from '../../../services/enums/service-catalog-kind.enum.js';
import { ListServicesTool } from './list-services.tool.js';
import { LOCATION_ID, runContext } from './testing/operations-tool-context.js';
import { testLinks } from '../../testing/test-links.js';

const entry = {
  locationId: LOCATION_ID,
  imageFile: null,
  description: null,
  status: 'ACTIVE',
  sortOrder: 0,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const haircut = {
  ...entry,
  kind: ServiceCatalogKind.SERVICE,
  id: 'svc-1',
  categoryId: 'cat-1',
  categoryName: 'Волосы',
  title: 'Стрижка',
  price: new Prisma.Decimal('45'),
  durationMinutes: 60,
  durationMode: DurationMode.FIXED,
  durationMinMinutes: null,
  durationMaxMinutes: null,
  serviceKind: ServiceKind.INDIVIDUAL,
  groupSeats: null,
};

const sauna = {
  ...haircut,
  id: 'svc-2',
  categoryName: null,
  title: 'Сауна',
  price: new Prisma.Decimal('30'),
  durationMode: DurationMode.RANGE,
  durationMinMinutes: 60,
  durationMaxMinutes: 180,
};

const yoga = {
  ...haircut,
  id: 'svc-3',
  categoryName: null,
  title: 'Йога',
  serviceKind: ServiceKind.GROUP,
  groupSeats: 12,
};

const bundle = {
  ...entry,
  kind: ServiceCatalogKind.BUNDLE,
  id: 'bnd-1',
  categoryId: null,
  categoryName: null,
  title: 'Образ',
  price: new Prisma.Decimal('80'),
  durationMinutes: 90,
  itemTitles: ['Стрижка', 'Укладка'],
};

function setup(items: unknown[], totalItems = items.length) {
  const catalog = { search: vi.fn(async () => ({ items, totalItems })) };
  const staff = {
    listActiveWithServices: vi.fn(async () => [
      {
        name: 'Мария',
        staffServices: [{ serviceId: 'svc-1' }, { serviceId: 'svc-3' }],
      },
      { name: 'Олег', staffServices: [{ serviceId: 'svc-1' }] },
    ]),
  };
  return {
    catalog,
    tool: new ListServicesTool(catalog as never, staff as never, testLinks()),
  };
}

describe('ListServicesTool', () => {
  it('lists services and bundles with price, length and who performs', async () => {
    const { tool, catalog } = setup([haircut, sauna, yoga, bundle]);
    const result = await tool.run({ page: 1 }, runContext());
    expect(catalog.search).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({ status: 'ACTIVE', page: 1, pageSize: 20 }),
    );
    const text = result.text.replace(/\u00a0/g, ' ');
    expect(text).toContain(
      'Волосы: Стрижка - 45,00 BYN, 1 ч. Выполняют: Мария, Олег. [service_id=svc-1]',
    );
    expect(text).toContain(
      'Сауна - 30,00 BYN в час, от 1 ч до 3 ч. Некому выполнять: записаться нельзя. [service_id=svc-2]',
    );
    expect(text).toContain(
      'Йога - 45,00 BYN, 1 ч. Групповое занятие, 12 мест. Выполняют: Мария. [service_id=svc-3]',
    );
    expect(text).toContain(
      'Комплекс «Образ»: Стрижка, Укладка - 80,00 BYN, 1 ч 30 мин. Записать на комплекс можно в кабинете Klendo.',
    );
    expect(text).toContain('Показано 4 из 4.');
    expect(text).toContain(`/app/locations/${LOCATION_ID}/services`);
  });

  it('says nothing was found for a search', async () => {
    const { tool } = setup([]);
    const result = await tool.run({ page: 1, search: 'маникюр' }, runContext());
    expect(result.text).toContain(
      'Услуги, Локон, поиск «маникюр».\nНичего не нашлось. Попробуйте другое слово.',
    );
    expect(result.text).not.toContain('Показано');
  });
});
