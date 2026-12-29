import { DurationMode, Prisma, ServiceStatus } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AbonementCounterMode } from '../enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from '../enums/abonement-start-mode.enum.js';
import { ValidityUnit } from '../enums/validity-unit.enum.js';
import { AbonementTemplateInput } from '../interfaces/abonement-template-input.interface.js';
import { AbonementTemplatesService } from './abonement-templates.service.js';

const actor = { id: 'u1', name: 'Анна', role: AuditActorRole.OWNER };
const d = (value: string) => new Prisma.Decimal(value);

const body = (
  over: Partial<AbonementTemplateInput> = {},
): AbonementTemplateInput => ({
  name: '10 LPG',
  price: '400.00',
  counterMode: AbonementCounterMode.SHARED,
  visits: 10,
  lines: [{ id: 'line1', title: '', serviceIds: ['s1'] }],
  priceLevelIds: ['lv1'],
  validityValue: 3,
  validityUnit: ValidityUnit.MONTH,
  startMode: AbonementStartMode.ON_SALE,
  freezeMaxTimes: 0,
  freezeMaxDays: 0,
  onSale: true,
  ...over,
});

const stored = () => ({
  id: 't1',
  brandId: 'b1',
  name: '10 LPG',
  price: d('400.00'),
  counterMode: AbonementCounterMode.SHARED,
  visits: 10,
  validityValue: 3,
  validityUnit: ValidityUnit.MONTH,
  startMode: AbonementStartMode.ON_SALE,
  startWithinDays: null,
  freezeMaxTimes: 0,
  freezeMaxDays: 0,
  onSale: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  lines: [
    {
      id: 'line1',
      templateId: 't1',
      title: '10 LPG',
      visits: null,
      sortOrder: 0,
      removedAt: null,
      services: [
        {
          lineId: 'line1',
          serviceId: 's1',
          locationId: 'l1',
          removedAt: null,
          service: {
            id: 's1',
            title: 'LPG',
            locationId: 'l1',
            status: ServiceStatus.ACTIVE,
            price: d('40.00'),
            sortOrder: 0,
          },
        },
        {
          lineId: 'line1',
          serviceId: 's2',
          locationId: 'l1',
          removedAt: null,
          service: {
            id: 's2',
            title: 'LPG 2',
            locationId: 'l1',
            status: ServiceStatus.ACTIVE,
            price: d('40.00'),
            sortOrder: 1,
          },
        },
      ],
    },
  ],
  levels: [
    {
      templateId: 't1',
      priceLevelId: 'lv1',
      removedAt: null,
      priceLevel: {
        id: 'lv1',
        name: 'Мастер',
        locationId: 'l1',
        isDefault: true,
        sortOrder: 0,
      },
    },
  ],
});

function setup() {
  const db = {
    $transaction: vi.fn((run: (tx: unknown) => unknown) => run(db)),
    $queryRaw: vi.fn(),
    abonementTemplate: {
      findFirst: vi.fn().mockResolvedValue(stored()),
      findMany: vi.fn().mockResolvedValue([]),
      findUniqueOrThrow: vi.fn().mockResolvedValue(stored()),
      create: vi.fn().mockResolvedValue({ id: 't1' }),
      update: vi.fn(),
      delete: vi.fn(),
    },
    abonementTemplateLine: {
      update: vi.fn(({ where }: { where: { id: string } }) => ({
        id: where.id,
      })),
      create: vi.fn().mockResolvedValue({ id: 'new-line' }),
      delete: vi.fn(),
      count: vi.fn().mockResolvedValue(1),
    },
    abonementTemplateLineService: {
      upsert: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    abonementTemplateLevel: {
      upsert: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      findMany: vi.fn(),
    },
    abonementDetails: {
      count: vi.fn().mockResolvedValue(0),
      groupBy: vi.fn().mockResolvedValue([]),
    },
    abonementCounter: { findMany: vi.fn().mockResolvedValue([]) },
    loyaltyAccount: { count: vi.fn().mockResolvedValue(12) },
    service: {
      findMany: vi.fn().mockResolvedValue([
        { id: 's1', locationId: 'l1', status: ServiceStatus.ACTIVE },
        { id: 's2', locationId: 'l1', status: ServiceStatus.INACTIVE },
      ]),
    },
    priceLevel: {
      findMany: vi.fn().mockResolvedValue([{ id: 'lv1', locationId: 'l1' }]),
    },
  };
  const locations = {
    listByBrand: vi
      .fn()
      .mockResolvedValue([{ id: 'l1', name: 'Центр', currency: 'BYN' }]),
    findById: vi.fn().mockResolvedValue({ id: 'l1', brandId: 'b1' }),
  };
  const brands = {
    abonementNoShowWritesOff: vi.fn().mockResolvedValue(false),
    setAbonementNoShowWritesOff: vi.fn().mockResolvedValue(false),
  };
  const publisher = { publish: vi.fn() };
  const service = new AbonementTemplatesService(
    testDb(db),
    locations as never,
    brands as never,
    publisher as never,
  );
  return { db, locations, brands, publisher, service };
}

const code = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: { errorCode: string }) => error.errorCode,
  );

describe('AbonementTemplatesService', () => {
  it('create: 409 LOYALTY_CURRENCY_MIXED when locations use different currencies', async () => {
    const { service, locations, db } = setup();
    locations.listByBrand.mockResolvedValue([
      { id: 'l1', currency: 'BYN' },
      { id: 'l2', currency: 'RUB' },
    ]);
    expect(
      await code(
        service.create(
          'b1',
          body({ lines: [{ title: '', serviceIds: ['s1'] }] }),
          actor,
        ),
      ),
    ).toBe(ErrorCode.LOYALTY_CURRENCY_MIXED.code);
    expect(db.abonementTemplate.create).not.toHaveBeenCalled();
  });

  it('create: lines, services and levels, audit ABONEMENT_TEMPLATE_CREATED', async () => {
    const { service, db, publisher } = setup();
    const view = await service.create(
      'b1',
      body({ lines: [{ title: '', serviceIds: ['s1'] }] }),
      actor,
    );
    expect(db.abonementTemplateLine.create).toHaveBeenCalledWith({
      data: {
        templateId: 't1',
        title: '10 LPG',
        visits: null,
        sortOrder: 0,
        removedAt: null,
      },
    });
    expect(db.abonementTemplateLineService.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: { lineId: 'new-line', serviceId: 's1', locationId: 'l1' },
      }),
    );
    expect(db.abonementTemplateLevel.upsert).toHaveBeenCalledTimes(1);
    expect(publisher.publish.mock.calls[0][1].audit.eventType).toBe(
      AuditEvent.ABONEMENT_TEMPLATE_CREATED,
    );
    expect(view.visitPrices.get('line1')?.toFixed(2)).toBe('40.00');
    expect(view.locations).toEqual([
      {
        id: 'l1',
        name: 'Центр',
        levels: [{ id: 'lv1', name: 'Мастер', isDefault: true }],
      },
    ]);
  });

  it('a new service must be ACTIVE; a kept one may be INACTIVE', async () => {
    const { service } = setup();
    expect(
      await code(
        service.create(
          'b1',
          body({ lines: [{ title: '', serviceIds: ['s2'] }] }),
          actor,
        ),
      ),
    ).toBe(ErrorCode.VALIDATION_ERROR.code);
    await expect(
      service.update(
        'b1',
        't1',
        body({ lines: [{ id: 'line1', title: '', serviceIds: ['s1', 's2'] }] }),
        actor,
      ),
    ).resolves.toBeDefined();
  });

  it('409 ABONEMENT_HOURLY_SERVICE for an hourly service in a line', async () => {
    const { db, service } = setup();
    db.service.findMany.mockResolvedValue([
      {
        id: 's1',
        locationId: 'l1',
        status: ServiceStatus.ACTIVE,
        durationMode: DurationMode.RANGE,
      },
    ]);
    expect(
      await code(
        service.create(
          'b1',
          body({ lines: [{ title: '', serviceIds: ['s1'] }] }),
          actor,
        ),
      ),
    ).toBe(
      ErrorCode.ABONEMENT_HOURLY_SERVICE.code,
    );
    expect(await code(service.update('b1', 't1', body(), actor))).toBe(
      ErrorCode.ABONEMENT_HOURLY_SERVICE.code,
    );
  });

  it('update: 409 ABONEMENT_TEMPLATE_MODE_LOCKED for another mode after a sale', async () => {
    const { service, db } = setup();
    db.abonementDetails.count.mockResolvedValue(3);
    expect(
      await code(
        service.update(
          'b1',
          't1',
          body({
            counterMode: AbonementCounterMode.PER_SERVICE,
            lines: [{ title: 'LPG', visits: 10, serviceIds: ['s1'] }],
          }),
          actor,
        ),
      ),
    ).toBe(ErrorCode.ABONEMENT_TEMPLATE_MODE_LOCKED.code);
  });

  it('update with sales marks a taken-out service removedAt instead of deleting it', async () => {
    const { service, db } = setup();
    db.abonementDetails.count.mockResolvedValue(3);
    await service.update('b1', 't1', body(), actor);
    expect(db.abonementTemplateLineService.updateMany).toHaveBeenCalledWith({
      where: { lineId: 'line1', serviceId: 's2' },
      data: { removedAt: expect.any(Date) },
    });
    expect(db.abonementTemplateLineService.deleteMany).not.toHaveBeenCalled();
  });

  it('update without sales deletes it', async () => {
    const { service, db } = setup();
    await service.update('b1', 't1', body(), actor);
    expect(db.abonementTemplateLineService.deleteMany).toHaveBeenCalledWith({
      where: { lineId: 'line1', serviceId: 's2' },
    });
  });

  it('impact: ACTIVE abonements keep a marked service; nothing taken out is 0', async () => {
    const { service, db } = setup();
    db.abonementDetails.count.mockResolvedValue(3);
    expect(await service.impact('b1', 't1', body())).toBe(12);
    expect(db.loyaltyAccount.count).toHaveBeenCalledWith({
      where: { status: 'ACTIVE', abonement: { templateId: 't1' } },
    });
    expect(
      await service.impact(
        'b1',
        't1',
        body({ lines: [{ id: 'line1', title: '', serviceIds: ['s1', 's2'] }] }),
      ),
    ).toBe(0);
  });

  it('delete: 409 ABONEMENT_TEMPLATE_IN_USE when abonements were sold', async () => {
    const { service, db } = setup();
    db.abonementDetails.count.mockResolvedValue(1);
    expect(await code(service.delete('b1', 't1', actor))).toBe(
      ErrorCode.ABONEMENT_TEMPLATE_IN_USE.code,
    );
    expect(db.abonementTemplate.delete).not.toHaveBeenCalled();
  });

  it('resolveForSale: 409 ABONEMENT_TEMPLATE_NOT_ON_SALE off sale or with nothing to book', async () => {
    const { service, db } = setup();
    db.abonementTemplate.findFirst.mockResolvedValue({
      ...stored(),
      onSale: false,
    });
    expect(await code(service.resolveForSale('l1', 't1'))).toBe(
      ErrorCode.ABONEMENT_TEMPLATE_NOT_ON_SALE.code,
    );
    db.abonementTemplate.findFirst.mockResolvedValue(stored());
    db.abonementTemplateLine.count.mockResolvedValue(0);
    expect(await code(service.resolveForSale('l1', 't1'))).toBe(
      ErrorCode.ABONEMENT_TEMPLATE_NOT_ON_SALE.code,
    );
  });

  it('resolveForSale: the terms with one SHARED counter', async () => {
    const { service } = setup();
    const terms = await service.resolveForSale('l1', 't1');
    expect(terms.counters).toEqual([
      {
        templateLineId: 'line1',
        title: '10 LPG',
        visits: 10,
        visitPrice: d('40.00'),
      },
    ]);
  });

  it('settings: an unchanged value is not audited, a change is', async () => {
    const { service, brands, publisher } = setup();
    await service.setNoShowWritesOff('b1', false, actor);
    expect(publisher.publish).not.toHaveBeenCalled();
    await service.setNoShowWritesOff('b1', true, actor);
    expect(brands.setAbonementNoShowWritesOff).toHaveBeenLastCalledWith(
      'b1',
      true,
    );
    expect(publisher.publish.mock.calls[0][1]).toMatchObject({
      data: { noShowWritesOff: true },
      audit: { eventType: AuditEvent.ABONEMENT_SETTINGS_UPDATED },
    });
  });

  it('service matches: same title without case and edge spaces, else null', async () => {
    const { service, db } = setup();
    db.service.findMany
      .mockResolvedValueOnce([
        { id: 's1', title: ' LPG-массаж' },
        { id: 's3', title: 'Пилинг' },
      ])
      .mockResolvedValueOnce([
        {
          id: 'x1',
          title: 'lpg-Массаж ',
          locationId: 'l1',
          status: ServiceStatus.ACTIVE,
        },
      ]);
    expect(await service.serviceMatches('b1', ['s1', 's3'], 'l1')).toEqual([
      {
        serviceId: 's1',
        match: {
          id: 'x1',
          title: 'lpg-Массаж ',
          locationId: 'l1',
          status: ServiceStatus.ACTIVE,
        },
      },
      { serviceId: 's3', match: null },
    ]);
  });
});
