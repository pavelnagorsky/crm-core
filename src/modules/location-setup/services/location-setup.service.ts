import { Injectable } from '@nestjs/common';
import { LocationFeature, SmsConnectionStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AccessService } from '../../access/services/access.service.js';
import { BookingPublishBlocker } from '../../booking-channels/enums/booking-publish-blocker.enum.js';
import { BookingPagesService } from '../../booking-channels/services/booking-pages.service.js';
import { LocationOpennessService } from '../../booking-channels/services/location-openness.service.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyTemplatesFacade } from '../../loyalty/loyalty-templates.facade.js';
import { PayrollFacade } from '../../payroll/payroll.facade.js';
import { ProductsService } from '../../products/services/products.service.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { LocationLaunchFacts } from '../../booking-channels/interfaces/location-launch-facts.interface.js';
import { ServiceMediaCounts } from '../../services/catalog/interfaces/service-media-counts.interface.js';
import { StaffSetupFacts } from '../../staff/interfaces/staff-setup-facts.interface.js';
import { LaunchStepsDto } from '../dto/launch-steps.dto.js';
import { LocationSetupResponseDto } from '../dto/location-setup-response.dto.js';
import { SetupRecommendationItemDto } from '../dto/setup-recommendation-item.dto.js';
import { SetupRecommendationLevel } from '../enums/setup-recommendation-level.enum.js';
import { SetupRecommendation } from '../enums/setup-recommendation.enum.js';
import { SetupDismissalKey } from '../interfaces/setup-dismissal-key.interface.js';
import {
  isLaunchReady,
  pageReadiness,
  RECOMMENDATION_LEVEL,
  recommendationStatus,
} from '../rules/location-setup.rules.js';

/**
 * The launch screen of a location (docs/onboarding-plan.md): the steps before the first booking,
 * the booking page with what clients see on it, and the recommendations with their decisions.
 * Done facts come from the data, never from a click.
 */
@Injectable()
export class LocationSetupService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly staff: StaffService,
    private readonly catalog: ServiceCatalogFacade,
    private readonly bookingPages: BookingPagesService,
    private readonly openness: LocationOpennessService,
    private readonly clients: ClientsService,
    private readonly products: ProductsService,
    private readonly loyaltyTemplates: LoyaltyTemplatesFacade,
    private readonly payroll: PayrollFacade,
    private readonly access: AccessService,
    private readonly sms: SmsConnectionFacade,
  ) {}

  async read(
    locationId: string,
    includeSms: boolean,
    now = new Date(),
  ): Promise<LocationSetupResponseDto> {
    const location = await this.locations.findPublicProfile(locationId);
    const brandId = location.brandId;
    const today = TimeUtils.zonedDateStr(now, location.timezone);
    const [
      staff,
      services,
      setupPage,
      openness,
      dismissed,
      clientsImport,
      teamAccess,
      products,
      loyalty,
      payroll,
      sms,
    ] = await Promise.all([
      this.staff.setupFacts(locationId, today),
      this.catalog.mediaCounts(locationId),
      this.bookingPages.forSetup(locationId),
      this.openness.launchFacts(locationId),
      this.dismissedRecommendations(brandId, locationId),
      this.clients.importSummary(brandId),
      this.access.hasAcceptedInvitation(brandId),
      this.products.hasAny(brandId),
      this.loyaltyTemplates.hasAnyTemplate(brandId),
      this.payroll.hasCompensationPlans(locationId),
      includeSms ? this.sms.health(locationId) : Promise.resolve(null),
    ]);
    const page = setupPage?.page ?? null;
    const steps = this.launchSteps(staff, services, openness);
    const done: Partial<Record<SetupRecommendation, boolean>> = {
      ...(sms
        ? {
            [SetupRecommendation.SMS_REMINDERS]:
              sms.status === SmsConnectionStatus.ACTIVE,
          }
        : {}),
      [SetupRecommendation.CLIENT_IMPORT]: clientsImport.count > 0,
      [SetupRecommendation.TEAM_ACCESS]: teamAccess,
      [SetupRecommendation.PRODUCTS]: products,
      [SetupRecommendation.LOYALTY]: loyalty,
      [SetupRecommendation.PAYROLL]: payroll,
    };
    const recommendations = Object.values(SetupRecommendation)
      .filter((key) => done[key] !== undefined)
      .map((key): SetupRecommendationItemDto => ({
        key,
        level: RECOMMENDATION_LEVEL[key],
        status: recommendationStatus(done[key] === true, dismissed.has(key)),
        count:
          key === SetupRecommendation.CLIENT_IMPORT
            ? clientsImport.count
            : null,
        lastAt:
          key === SetupRecommendation.CLIENT_IMPORT
            ? (clientsImport.lastImportedAt?.toISOString() ?? null)
            : null,
      }));
    return {
      launchedAt:
        (
          await this.launchedAt(
            locationId,
            isLaunchReady(steps, openness?.hasWork ?? false),
          )
        )?.toISOString() ?? null,
      steps,
      bookingPage:
        setupPage && page
          ? {
              id: page.id,
              slug: page.slug,
              scope: page.scope,
              path: setupPage.path,
              status: page.status,
              publishBlocker: openness
                ? openness.publishBlocker
                : BookingPublishBlocker.CLOSED,
            }
          : null,
      readiness: pageReadiness({
        hasLogo: location.brand.logoFile !== null,
        hasPhone: Boolean(location.phone),
        hasSocial: Boolean(
          location.instagram ||
          location.telegram ||
          location.whatsapp ||
          location.website,
        ),
        hasAddress: Boolean(location.addressLine),
        hasMap: location.latitude !== null,
        hasCover: Boolean(page?.coverFileId),
        hasDescription: Boolean(page && (page.tagline || page.html)),
        bookablePeople: location.features.includes(LocationFeature.PEOPLE),
        staffCount: staff.people.activeCount,
        staffWithPhotoCount: staff.people.withPhotoCount,
        servicesCount: services.activeCount,
        servicesWithMediaCount: services.withMediaCount,
      }),
      recommendations,
    };
  }

  /** The steps of «Запуск филиала» from the facts of the domains. */
  launchSteps(
    staff: StaffSetupFacts,
    services: ServiceMediaCounts,
    openness: LocationLaunchFacts | null,
  ): LaunchStepsDto {
    return {
      servicesCount: services.activeCount,
      staffCount: staff.people.activeCount,
      staffWithServicesCount: staff.people.withServicesCount,
      scheduleUntil: staff.people.lastShiftDate,
      resourceCount: staff.resources.activeCount,
      resourcesWithServicesCount: staff.resources.withServicesCount,
      hasHours: openness?.hasHours ?? false,
      hasUpcomingSessions: openness?.hasUpcomingSessions ?? false,
    };
  }

  /** «Не нужно»: a brand recommendation is dismissed for every location of the brand. */
  async dismiss(
    locationId: string,
    recommendation: SetupRecommendation,
    userId: string,
  ): Promise<void> {
    const key = await this.dismissalKey(locationId, recommendation);
    // A partial unique index per level makes a repeated click a no-op.
    await this.db.setupDismissal.createMany({
      data: [{ ...key, dismissedById: userId }],
      skipDuplicates: true,
    });
  }

  /** «Вернуть». */
  async restore(
    locationId: string,
    recommendation: SetupRecommendation,
  ): Promise<void> {
    const key = await this.dismissalKey(locationId, recommendation);
    await this.db.setupDismissal.deleteMany({ where: key });
  }

  private async dismissalKey(
    locationId: string,
    recommendation: SetupRecommendation,
  ): Promise<SetupDismissalKey> {
    const location = await this.locations.findById(locationId);
    const brandLevel =
      RECOMMENDATION_LEVEL[recommendation] === SetupRecommendationLevel.BRAND;
    return {
      brandId: location.brandId,
      locationId: brandLevel ? null : locationId,
      recommendation,
    };
  }

  private async dismissedRecommendations(
    brandId: string,
    locationId: string,
  ): Promise<Set<SetupRecommendation>> {
    const rows = await this.db.setupDismissal.findMany({
      where: { brandId, OR: [{ locationId: null }, { locationId }] },
      select: { locationId: true, recommendation: true },
    });
    return new Set(
      rows
        .filter(
          (row) =>
            (RECOMMENDATION_LEVEL[row.recommendation] ===
              SetupRecommendationLevel.BRAND) ===
            (row.locationId === null),
        )
        .map((row) => row.recommendation),
    );
  }

  /**
   * The launch is written the first time the steps are read done, and kept: deleting every
   * service later does not bring the launch screen back.
   */
  private async launchedAt(
    locationId: string,
    ready: boolean,
  ): Promise<Date | null> {
    const find = () =>
      this.db.locationLaunch.findUnique({
        where: { locationId },
        select: { launchedAt: true },
      });
    const launch = await find();
    if (launch || !ready) return launch?.launchedAt ?? null;
    await this.db.locationLaunch.createMany({
      data: [{ locationId }],
      skipDuplicates: true,
    });
    return (await find())?.launchedAt ?? null;
  }
}
