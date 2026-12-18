import { HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { MailingScenarioType, SmsMessageKind, StaffStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ClientNotificationsFacade } from '../../client-notifications/client-notifications.facade.js';
import { SmsMessageDto } from '../../client-notifications/dto/sms-message.dto.js';
import { SmsTextFamily } from '../../client-notifications/enums/sms-text-family.enum.js';
import { shortLinkCode } from '../../client-notifications/rules/sms-link.rules.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { StaffScope } from '../../staff/enums/staff-scope.enum.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { UserService } from '../../user/services/user.service.js';
import { MAILING_LINK_TTL_DAYS } from '../constants/mailing.constants.js';
import {
  MAILING_CAMPAIGN_DEFAULT_TEXT,
  MAILING_SCENARIO_DEFAULT_TEXTS,
} from '../constants/mailing-default-texts.js';
import { SendMailingTestDto } from '../dto/send-mailing-test.dto.js';
import { MailingTextType } from '../enums/mailing-text-type.enum.js';
import { livePromotionSets, promotionChoicesValid, promotionForLocation } from '../rules/mailing-promotions.rules.js';
import { testLimitReached, testWindowStart } from '../rules/mailing-test-limit.rules.js';
import { MailingBrandService } from './mailing-brand.service.js';
import { MailingPromotionsService } from './mailing-promotions.service.js';

const DAY_MS = 86_400_000;
/** utm_campaign of a test link: it never counts as a mailing booking source of its own. */
const TEST_UTM_CAMPAIGN = 'test';

/**
 * «Отправить себе» (docs/mailings-plan.md, section 13.4): the text to the phone of the staff
 * profile at once, with real values and a real link. Not in the frequency cap, the report or the
 * mailing log; 10 a day per brand.
 */
@Injectable()
export class MailingTestService {
  private readonly logger = new Logger(MailingTestService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly brand: MailingBrandService,
    private readonly promotions: MailingPromotionsService,
    private readonly notifications: ClientNotificationsFacade,
    private readonly users: UserService,
    private readonly staff: StaffService,
    private readonly catalog: ServiceCatalogFacade,
  ) {}

  async send(brandId: string, userId: string, dto: SendMailingTestDto): Promise<SmsMessageDto> {
    const now = new Date();
    const context = await this.brand.context(brandId);
    const location = context.locations.find((item) => item.id === dto.locationId);
    if (!location) throw new NotFoundException('Location not found');
    const user = await this.users.findById(userId);
    const phone = user.phone?.trim();
    if (!phone) throw new AppException(ErrorCode.MAILING_TEST_NO_PHONE, HttpStatus.CONFLICT);
    if (!location.smsReady) throw new AppException(ErrorCode.SMS_NOT_READY, HttpStatus.CONFLICT);
    if (!location.page) throw new AppException(ErrorCode.MAILING_NO_BOOKING_PAGE, HttpStatus.CONFLICT);
    const locationIds = context.locations.map((item) => item.id);
    if (testLimitReached(await this.notifications.countMailingTests(locationIds, testWindowStart(now))))
      throw new AppException(ErrorCode.MAILING_TEST_LIMIT, HttpStatus.TOO_MANY_REQUESTS);

    const campaign = dto.type === MailingTextType.CAMPAIGN;
    const template =
      dto.text?.trim() ||
      (campaign ? MAILING_CAMPAIGN_DEFAULT_TEXT : MAILING_SCENARIO_DEFAULT_TEXTS[dto.type as MailingScenarioType]);
    this.notifications.assertMailingText(
      template,
      campaign ? SmsTextFamily.MAILING_CAMPAIGN : SmsTextFamily.MAILING,
      await this.notifications.mailingLengthContext(locationIds),
      'text',
    );
    const live = livePromotionSets(await this.promotions.options(context.locations, now));
    if (!promotionChoicesValid(dto.promotions, live))
      throw new AppException(ErrorCode.MAILING_PROMOTION_INVALID, HttpStatus.BAD_REQUEST);

    const [service, own, masters] = await Promise.all([
      campaign ? null : this.catalog.mailingSampleService(location.id),
      this.staff.findActiveProfile(location.id, userId),
      this.staff.listInLocation(location.id, StaffScope.PEOPLE),
    ]);
    const staff = own ?? masters.find((member) => member.status === StaffStatus.ACTIVE) ?? null;
    const repeat = dto.type === MailingTextType.REPEAT;
    const code = shortLinkCode();
    await this.db.mailingLink.create({
      data: {
        code,
        locationId: location.id,
        bookingPageId: location.page.pageId,
        serviceId: repeat ? (service?.id ?? null) : null,
        staffId: repeat ? (staff?.id ?? null) : null,
        priceRuleId: promotionForLocation(dto.promotions, location.id, live),
        utmCampaign: TEST_UTM_CAMPAIGN,
        expiresAt: new Date(now.getTime() + MAILING_LINK_TTL_DAYS * DAY_MS),
      },
    });
    const message = await this.notifications.sendMailingTest({
      kind: SmsMessageKind.MAILING_TEST,
      locationId: location.id,
      clientId: null,
      phone,
      clientName: null,
      template,
      values: {
        clientName: user.firstName ?? '',
        service: service?.title ?? '',
        staff: staff?.name ?? '',
      },
      linkCode: code,
    });
    this.logger.log(`mailing test sent: brandId=${brandId} locationId=${location.id} userId=${userId}`);
    return SmsMessageDto.fromEntity(message);
  }
}
