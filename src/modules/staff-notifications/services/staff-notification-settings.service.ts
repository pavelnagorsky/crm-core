import { HttpStatus, Injectable } from '@nestjs/common';
import {
  Prisma,
  StaffNotificationScope,
  StaffNotificationSettings,
  StaffNotificationTopic,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { StaffNotificationAccess } from '../../access/interfaces/staff-notification-access.interface.js';
import { AccessService } from '../../access/services/access.service.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { UserService } from '../../user/services/user.service.js';
import {
  STAFF_NOTIFICATION_TOPICS,
  STAFF_TELEGRAM_DEFAULT_TOPICS,
} from '../constants/staff-notification-topics.constants.js';
import { StaffNotificationPreferences } from '../interfaces/staff-notification-preferences.interface.js';
import { StaffNotificationSettingsView } from '../interfaces/staff-notification-settings-view.interface.js';
import { StaffNotificationSettingsInput } from '../interfaces/staff-notification-settings-input.interface.js';
import { StaffNotificationTopicInput } from '../interfaces/staff-notification-topic-input.interface.js';
import {
  seesLocationAnalytics,
  staffPrincipal,
} from '../rules/staff-principal.rules.js';
import {
  availableTopics,
  brandTopics,
} from '../rules/staff-notification-registry.rules.js';
import {
  canChooseScope,
  impliedScope,
  staffNotificationPreferences,
  withBrandTopics,
} from '../rules/staff-notification-settings.rules.js';
import { StaffNoticeReader } from './staff-notice-reader.service.js';

type TopicChannels = Pick<
  StaffNotificationPreferences,
  'inApp' | 'email' | 'telegram'
>;

/**
 * Owns StaffNotificationSettings: the «Мои уведомления» tab of a person in a location. Brand topics
 * (`brandTopics()`: subscription, team) are one setting per brand: saving them writes the same
 * value to the person's rows of every location of the brand, and they are read from the person's
 * latest saved row in the brand.
 */
@Injectable()
export class StaffNotificationSettingsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly access: AccessService,
    private readonly users: UserService,
    private readonly reader: StaffNoticeReader,
    private readonly cards: TelegramCardsService,
  ) {}

  /** Saved settings of the people in the location; people without a row are absent. */
  async findMany(
    userIds: string[],
    locationId: string,
  ): Promise<Map<string, StaffNotificationSettings>> {
    if (!userIds.length) return new Map();
    const rows = await this.db.staffNotificationSettings.findMany({
      where: { locationId, userId: { in: userIds } },
    });
    return new Map(rows.map((row) => [row.userId, row]));
  }

  /**
   * The latest saved row of each person in any location of the brand: brand topics are read from
   * it. People without a row are absent.
   */
  async findManyInBrand(
    userIds: string[],
    brandId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<Map<string, StaffNotificationSettings>> {
    if (!userIds.length) return new Map();
    const rows = await db.staffNotificationSettings.findMany({
      where: { userId: { in: userIds }, location: { brandId } },
      orderBy: { updatedAt: 'desc' },
    });
    const result = new Map<string, StaffNotificationSettings>();
    for (const row of rows)
      if (!result.has(row.userId)) result.set(row.userId, row);
    return result;
  }

  /**
   * The saved row that decides a topic for each person: of the location, or, for a brand topic or a
   * brand row, the latest one in the brand.
   */
  findForTopic(
    userIds: string[],
    locationId: string | null,
    brandId: string,
    topic: StaffNotificationTopic,
  ): Promise<Map<string, StaffNotificationSettings>> {
    return locationId && !brandTopics().has(topic)
      ? this.findMany(userIds, locationId)
      : this.findManyInBrand(userIds, brandId);
  }

  find(
    userId: string,
    locationId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<StaffNotificationSettings | null> {
    return db.staffNotificationSettings.findUnique({
      where: { userId_locationId: { userId, locationId } },
    });
  }

  async findInBrand(
    userId: string,
    brandId: string,
    db: Prisma.TransactionClient = this.db,
  ): Promise<StaffNotificationSettings | null> {
    return (
      (await this.findManyInBrand([userId], brandId, db)).get(userId) ?? null
    );
  }

  /** Topics the person can get with their access now; the definitions decide which. */
  async view(
    userId: string,
    locationId: string,
  ): Promise<StaffNotificationSettingsView> {
    const [access, emailAvailable, links, analytics] = await Promise.all([
      this.access.staffNotificationAccess(userId, locationId),
      this.emailAvailable(userId),
      this.cards.liveLinks([userId]),
      this.seesAnalytics(userId, locationId),
    ]);
    const preferences = await this.current(
      userId,
      locationId,
      await this.brandOf(locationId),
      access,
    );
    return {
      scope: preferences.scope,
      canChooseScope: canChooseScope(access),
      emailAvailable,
      telegramConnected: links.has(userId),
      tomorrowSchedule:
        access?.master && access.bookings ? preferences.tomorrowSchedule : null,
      daySummary: analytics ? preferences.daySummary : null,
      weekSummary: analytics ? preferences.weekSummary : null,
      topics: (access ? availableTopics(access) : []).map(
        ({ topic, email }) => ({
          topic,
          inApp: preferences.inApp.includes(topic),
          email: email ? preferences.email.includes(topic) : null,
          telegram: preferences.telegram.includes(topic),
        }),
      ),
    };
  }

  /**
   * Saves the given topics the person can get; everything not sent keeps its saved value (or the default), and `email`
   * of a topic without email is ignored. Brand topics go to every location of the brand where the person has access.
   * Saves of one person run one after another: the form, a switch of a daily message and a second tab do not undo each
   * other.
   */
  async save(
    userId: string,
    locationId: string,
    input: StaffNotificationSettingsInput,
  ): Promise<StaffNotificationSettingsView> {
    const { scope, topics, tomorrowSchedule, daySummary, weekSummary } =
      input;
    const access = await this.access.staffNotificationAccess(
      userId,
      locationId,
    );
    // Only a master who sees every booking of the location picks the scope; for others it follows
    // from their access.
    if (scope && !canChooseScope(access) && scope !== impliedScope(access))
      throw new AppException(
        ErrorCode.STAFF_NOTIFICATION_SCOPE_FORBIDDEN,
        HttpStatus.BAD_REQUEST,
      );
    const brandWide = brandTopics();
    const [brandId, others] = await Promise.all([
      this.brandOf(locationId),
      this.brandLocations(userId, locationId),
    ]);
    await this.db.$transaction(async (tx) => {
      await AdvisoryLock.xact(tx, 'staff-notification-settings', userId);
      const current = await this.current(
        userId,
        locationId,
        brandId,
        access,
        tx,
      );
      const merged = mergeTopics(current, access, topics);
      const data = {
        scope: scope ?? current.scope,
        ...merged,
        tomorrowSchedule: tomorrowSchedule ?? current.tomorrowSchedule,
        daySummary: daySummary ?? current.daySummary,
        weekSummary: weekSummary ?? current.weekSummary,
      };
      await tx.staffNotificationSettings.upsert({
        where: { userId_locationId: { userId, locationId } },
        create: { userId, locationId, ...data },
        update: data,
      });
      for (const other of others)
        await saveBrandTopics(userId, other, merged, brandWide, tx);
    });
    return this.view(userId, locationId);
  }

  /** The settings in force in the location, brand topics from the brand. */
  private async current(
    userId: string,
    locationId: string,
    brandId: string | undefined,
    access: StaffNotificationAccess | null,
    db?: Prisma.TransactionClient,
  ): Promise<StaffNotificationPreferences> {
    const saved = await this.find(userId, locationId, db);
    const brand = brandId ? await this.findInBrand(userId, brandId, db) : null;
    return withBrandTopics(
      staffNotificationPreferences(saved, access),
      brand ?? saved,
      brandTopics(),
    );
  }

  private async brandOf(locationId: string): Promise<string | undefined> {
    return (await this.reader.locationBrands([locationId])).get(locationId);
  }

  /** Other locations of the location's brand where the person has access. */
  private async brandLocations(
    userId: string,
    locationId: string,
  ): Promise<string[]> {
    const memberships =
      (await this.access.userAccess(userId))?.locationMemberships ?? [];
    const brandId = memberships.find(
      (row) => row.locationId === locationId,
    )?.brandId;
    if (!brandId) return [];
    return [
      ...new Set(
        memberships
          .filter(
            (row) => row.brandId === brandId && row.locationId !== locationId,
          )
          .map((row) => row.locationId),
      ),
    ];
  }

  private async seesAnalytics(
    userId: string,
    locationId: string,
  ): Promise<boolean> {
    const access = await this.access.userAccess(userId);
    return (
      !!access &&
      seesLocationAnalytics(staffPrincipal(userId, access), locationId)
    );
  }

  private async emailAvailable(userId: string): Promise<boolean> {
    const [user] = await this.users.findAccessParticipants([userId]);
    return !!user?.email;
  }
}

/** Brand topics of another location as just saved; its other topics stay. */
async function saveBrandTopics(
  userId: string,
  locationId: string,
  from: TopicChannels,
  topics: ReadonlySet<StaffNotificationTopic>,
  tx: Prisma.TransactionClient,
): Promise<void> {
  const saved = await tx.staffNotificationSettings.findUnique({
    where: { userId_locationId: { userId, locationId } },
  });
  const merge = (
    current: StaffNotificationTopic[],
    source: StaffNotificationTopic[],
  ) => [
    ...current.filter((topic) => !topics.has(topic)),
    ...source.filter((topic) => topics.has(topic)),
  ];
  const data = {
    inApp: merge(saved?.inApp ?? [...STAFF_NOTIFICATION_TOPICS], from.inApp),
    email: merge(saved?.email ?? [...STAFF_NOTIFICATION_TOPICS], from.email),
    telegram: merge(
      saved?.telegram ?? [...STAFF_TELEGRAM_DEFAULT_TOPICS],
      from.telegram,
    ),
  };
  await tx.staffNotificationSettings.upsert({
    where: { userId_locationId: { userId, locationId } },
    // A new row keeps the default scope: access limits it to own bookings when read.
    create: { userId, locationId, scope: StaffNotificationScope.ALL, ...data },
    update: data,
  });
}

function mergeTopics(
  current: StaffNotificationPreferences,
  access: StaffNotificationAccess | null,
  topics: StaffNotificationTopicInput[],
): TopicChannels {
  const inApp = new Set(current.inApp);
  const email = new Set(current.email);
  const telegram = new Set(current.telegram);
  const available = new Map(
    (access ? availableTopics(access) : []).map((item) => [
      item.topic,
      item.email,
    ]),
  );
  for (const row of topics) {
    const hasEmail = available.get(row.topic);
    if (hasEmail === undefined) continue;
    toggle(inApp, row.topic, row.inApp);
    if (hasEmail && row.email !== null) toggle(email, row.topic, row.email);
    if (row.telegram !== undefined && row.telegram !== null)
      toggle(telegram, row.topic, row.telegram);
  }
  return {
    inApp: [...inApp],
    email: [...email],
    telegram: [...telegram],
  };
}

function toggle<T>(set: Set<T>, value: T, on: boolean): void {
  if (on) set.add(value);
  else set.delete(value);
}
