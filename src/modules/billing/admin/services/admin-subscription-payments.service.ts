import { BadRequestException, Injectable } from '@nestjs/common';
import { SubscriptionPayment } from '@prisma/client';
import { XlsxFile } from '../../../../shared/xlsx/interfaces/xlsx-file.interface.js';
import { BrandDirectoryService } from '../../../brand/directory/services/brand-directory.service.js';
import { DEFAULT_ADMIN_TIMEZONE } from '../../../notifications/constants/email-admin.constants.js';
import { PaymentReference } from '../../compute/payment-reference.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { AdminSubscriptionPaymentsRequestDto } from '../../dto/admin-subscription-payments-request.dto.js';
import { CancelSubscriptionPaymentDto } from '../../dto/cancel-subscription-payment.dto.js';
import { ConfirmSubscriptionPaymentDto } from '../../dto/confirm-subscription-payment.dto.js';
import { PaymentsSummaryRequestDto } from '../../dto/payments-summary-request.dto.js';
import { AdminPaymentWithBrand } from '../../interfaces/admin-payment-with-brand.interface.js';
import { AdminPaymentsPage } from '../../interfaces/admin-payments-page.interface.js';
import { PaymentFilter } from '../../interfaces/payment-filter.interface.js';
import { PaymentPreview } from '../../interfaces/payment-preview.interface.js';
import { PaymentsSummary } from '../../interfaces/payments-summary.interface.js';
import { OnlinePaymentCheckService } from '../../payments/online/services/online-payment-check.service.js';
import { PaymentConfirmationService } from '../../payments/services/payment-confirmation.service.js';
import { PaymentPreviewService } from '../../payments/services/payment-preview.service.js';
import { PaymentRequestService } from '../../payments/services/payment-request.service.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';
import { previousPeriod } from '../../rules/previous-period.rules.js';
import { PaymentsExportService } from './payments-export.service.js';

/** The admin payments queue: search, «Оплачено», cancel (plan section 8.3). */
@Injectable()
export class AdminSubscriptionPaymentsService {
  constructor(
    private readonly payments: SubscriptionPaymentService,
    private readonly confirmation: PaymentConfirmationService,
    private readonly requests: PaymentRequestService,
    private readonly previews: PaymentPreviewService,
    private readonly exports: PaymentsExportService,
    private readonly brands: BrandDirectoryService,
    private readonly checks: OnlinePaymentCheckService,
  ) {}

  async search(
    dto: AdminSubscriptionPaymentsRequestDto,
  ): Promise<AdminPaymentsPage> {
    const page = await this.payments.search(await this.filterOf(dto), dto, {
      skip: (dto.page - 1) * dto.pageSize,
      take: dto.pageSize,
    });
    const brands = await this.brands.findMany(
      page.items.map(({ brandId }) => brandId),
    );
    return {
      ...page,
      brandNames: new Map(brands.map(({ id, name }) => [id, name])),
    };
  }

  /** The whole list of `search` as a spreadsheet. */
  async export(dto: AdminSubscriptionPaymentsRequestDto): Promise<XlsxFile> {
    return this.exports.file(await this.filterOf(dto), dto);
  }

  async summary(dto: PaymentsSummaryRequestDto): Promise<PaymentsSummary> {
    const from = new Date(dto.from);
    const to = new Date(dto.to);
    if (to <= from)
      throw new BadRequestException('The period must end after it starts');
    const previous = previousPeriod(from, to, DEFAULT_ADMIN_TIMEZONE);
    const [received, previousReceived, open] = await Promise.all([
      this.payments.receivedTotals(from, to),
      this.payments.receivedTotals(previous.from, previous.to),
      this.payments.pendingTotals(),
    ]);
    return {
      previousFrom: previous.from,
      previousTo: previous.to,
      received,
      previousReceived,
      open,
    };
  }

  /** «Оплачено»: the amount is the request snapshot; another amount is a manual payment. */
  async confirm(
    id: string,
    dto: ConfirmSubscriptionPaymentDto,
    actorId: string,
    now = new Date(),
  ): Promise<AdminPaymentWithBrand> {
    const payment = await this.confirmation.confirm(
      id,
      {
        paidAt: new Date(dto.paidAt),
        method: dto.method,
        reference: dto.reference ?? null,
        adminNote: dto.adminNote ?? null,
        actor: BillingActors.admin(actorId),
      },
      now,
    );
    return this.withBrand(payment);
  }

  /** The new end before «Оплачено». */
  previewConfirm(id: string, paidAt: string): Promise<PaymentPreview> {
    return this.previews.ofRequest(id, new Date(paidAt));
  }

  /** «Реквизиты отправлены». */
  async markDetailsSent(
    id: string,
    actorId: string,
  ): Promise<AdminPaymentWithBrand> {
    return this.withBrand(
      await this.requests.markDetailsSent(id, BillingActors.admin(actorId)),
    );
  }

  /** Cancels an open request or closes an expired one. */
  async cancel(
    id: string,
    dto: CancelSubscriptionPaymentDto,
    actorId: string,
  ): Promise<AdminPaymentWithBrand> {
    const actor = BillingActors.admin(actorId);
    await this.checks.beforeClosing(await this.payments.findById(id), actor);
    const payment = await this.requests.cancel(id, actor, {
      adminNote: dto.adminNote ?? null,
    });
    return this.withBrand(payment);
  }

  private async filterOf({
    status,
    source,
    purpose,
    brandId,
    from,
    to,
    search,
  }: AdminSubscriptionPaymentsRequestDto): Promise<PaymentFilter> {
    return {
      status,
      source,
      purpose,
      brandId,
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
      search: search
        ? {
            number: PaymentReference.parse(search),
            brandIds: await this.brands.search(search),
          }
        : undefined,
    };
  }

  private async withBrand(
    payment: SubscriptionPayment,
  ): Promise<AdminPaymentWithBrand> {
    const [brand] = await this.brands.findMany([payment.brandId]);
    return { payment, brandName: brand?.name ?? null };
  }
}
