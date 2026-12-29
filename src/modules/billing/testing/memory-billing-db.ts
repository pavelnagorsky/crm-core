import {
  AiAddonPeriod,
  BillingPlan,
  Subscription,
  SubscriptionEvent,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
  SubscriptionPeriod,
} from '@prisma/client';

type Where = Record<string, unknown>;

/**
 * Just enough of Prisma for the payment flow, with row state kept between calls. Transactions run one after another, like
 * writers that wait for the lock of the same subscription; reads outside of them do not wait.
 */
export function memoryBillingDb(
  subscription: Subscription,
  clock: { now: Date },
  plans: BillingPlan[],
) {
  const subscriptions = new Map([[subscription.brandId, { ...subscription }]]);
  const payments = new Map<string, SubscriptionPayment>();
  const events: SubscriptionEvent[] = [];
  const months: AiAddonPeriod[] = [];
  let periods: SubscriptionPeriod[] = [];
  let lastNumber = 0;
  let queue: Promise<unknown> = Promise.resolve();

  const matches = (row: Record<string, unknown>, where: Where) =>
    Object.entries(where).every(([key, condition]) => {
      if (condition === undefined) return true;
      if (condition && typeof condition === 'object' && 'in' in condition)
        return (condition.in as unknown[]).includes(row[key]);
      if (condition && typeof condition === 'object' && 'lt' in condition)
        return (row[key] as Date) < (condition.lt as Date);
      if (condition && typeof condition === 'object' && 'gt' in condition)
        return (row[key] as Date) > (condition.gt as Date);
      return row[key] === condition;
    });
  const withPlan = (s: Subscription) => ({
    ...s,
    plan: plans.find((plan) => plan.id === s.planId) ?? null,
  });
  const updatePayment = (id: string, data: Partial<SubscriptionPayment>) => {
    const defined = Object.fromEntries(
      Object.entries(data).filter(([, v]) => v !== undefined),
    );
    const updated = { ...payments.get(id)!, ...defined, updatedAt: clock.now };
    payments.set(id, updated);
    return { ...updated };
  };

  const db = {
    $queryRaw: async (_sql: TemplateStringsArray, brandId: string) => {
      const s = subscriptions.get(brandId);
      return s ? [{ id: s.id }] : [];
    },
    $transaction: <T>(run: (tx: unknown) => Promise<T> | T): Promise<T> => {
      const result = queue.then(() => run(db));
      queue = result.catch(() => undefined);
      return result;
    },
    subscription: {
      findUnique: async ({ where }: { where: { brandId: string } }) => {
        const s = subscriptions.get(where.brandId);
        return s ? withPlan(s) : null;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<Subscription>;
      }) => {
        const s = [...subscriptions.values()].find((x) => x.id === where.id)!;
        Object.assign(s, data);
        return { ...s };
      },
    },
    subscriptionPayment: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const p = payments.get(where.id);
        return p
          ? { ...p, plan: plans.find((plan) => plan.id === p.planId) ?? null }
          : null;
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const p = payments.get(where.id);
        if (!p) throw new Error('not found');
        return { ...p };
      },
      findFirst: async ({ where }: { where: Where }) => {
        const p = [...payments.values()].find((x) => matches(x, where));
        return p ? { ...p } : null;
      },
      findMany: async ({ where }: { where: Where }) =>
        [...payments.values()]
          .filter((x) => matches({ ...x }, where))
          .map((x) => ({ ...x })),
      create: async ({ data }: { data: Partial<SubscriptionPayment> }) => {
        lastNumber += 1;
        const p = {
          status: SubscriptionPaymentStatus.PENDING,
          method: null,
          reference: null,
          failureReason: null,
          ownerComment: null,
          linkId: null,
          expiresAt: null,
          paidAt: null,
          confirmedAt: null,
          periodStart: null,
          periodEnd: null,
          createdById: null,
          confirmedById: null,
          adminNote: null,
          detailsSentAt: null,
          purpose: SubscriptionPaymentPurpose.PLAN,
          addonKind: null,
          addonDialogs: null,
          addonPeriodIds: [],
          upgradedFrom: null,
          title: null,
          providerCode: null,
          providerAccount: null,
          ...data,
          id: data.id ?? `pay-${lastNumber}`,
          number: lastNumber,
          createdAt: clock.now,
          updatedAt: clock.now,
        } as SubscriptionPayment;
        payments.set(p.id, p);
        return { ...p };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<SubscriptionPayment>;
      }) => updatePayment(where.id, data),
      updateMany: async ({
        where,
        data,
      }: {
        where: Where;
        data: Partial<SubscriptionPayment>;
      }) => {
        const ids = [...payments.values()]
          .filter((p) => matches(p, where))
          .map((p) => p.id);
        for (const id of ids) updatePayment(id, data);
        return { count: ids.length };
      },
    },
    subscriptionEvent: {
      create: async ({ data }: { data: Partial<SubscriptionEvent> }) => {
        const event = {
          ...data,
          id: `event-${events.length + 1}`,
          createdAt: clock.now,
        } as SubscriptionEvent;
        events.push(event);
        return event;
      },
      findMany: async () => events.map((event) => ({ ...event })),
    },
    subscriptionPeriod: {
      findMany: async ({ where }: { where: Where }) =>
        periods.filter((period) => matches({ ...period }, where)),
      create: async ({ data }: { data: SubscriptionPeriod }) => {
        periods.push(data);
      },
      createMany: async ({ data }: { data: SubscriptionPeriod[] }) => {
        periods.push(...data);
      },
      deleteMany: async ({ where }: { where: Where }) => {
        periods = periods.filter((period) => !matches({ ...period }, where));
      },
    },
    aiPack: { findMany: async () => [] },
    aiAddon: { findUnique: async () => null },
    aiAddonPeriod: {
      findMany: async () => months.map((month) => ({ ...month })),
      createMany: async ({ data }: { data: Partial<AiAddonPeriod>[] }) => {
        for (const month of data)
          months.push({
            ...month,
            id: `month-${months.length + 1}`,
          } as AiAddonPeriod);
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Where;
        data: Partial<AiAddonPeriod>;
      }) => {
        for (const month of months)
          if (matches({ ...month }, where)) Object.assign(month, data);
      },
    },
  };
  return {
    db,
    subscriptions,
    payments,
    events,
    months,
    periods: () => periods,
  };
}
