import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SettlementResult } from '../enums/settlement-result.enum.js';
import { OnlinePaymentProvider } from '../interfaces/online-payment-provider.interface.js';
import { ProviderReply } from '../interfaces/provider-reply.interface.js';
import { ProviderRequest } from '../interfaces/provider-request.interface.js';
import { WebhookReading } from '../interfaces/webhook-reading.type.js';
import { OnlineProviders } from './online-providers.service.js';
import { PreAuthorizationService } from './pre-authorization.service.js';
import { ProviderOperationService } from './provider-operation.service.js';
import { ReceivedMoneyService } from './received-money.service.js';
import { SettlementService } from './settlement.service.js';

type Named = Pick<
  Extract<WebhookReading, { genuine: true }>,
  'operationId' | 'transactionUid'
>;

/** Calls of the providers to us. Their shops share an address: the one whose check passes is the one that calls. */
@Injectable()
export class ProviderWebhookService {
  private readonly logger = new Logger(ProviderWebhookService.name);

  constructor(
    private readonly providers: OnlineProviders,
    private readonly operations: ProviderOperationService,
    private readonly money: ReceivedMoneyService,
    private readonly settlement: SettlementService,
    private readonly preAuthorization: PreAuthorizationService,
  ) {}

  /** «Something happened»: only says what to ask about. */
  async notify(code: string, request: ProviderRequest): Promise<ProviderReply> {
    let reply: ProviderReply | null = null;
    for (const provider of this.providers.ofCode(code)) {
      const reading = provider.readWebhook(request);
      reply = reading.reply;
      if (!reading.genuine) continue;
      // Not heard: let the provider repeat, the job does not look for disputes.
      return (await this.handle(provider, reading)) === SettlementResult.SILENT
        ? { ...reply, status: 503 }
        : reply;
    }
    if (!reply) throw new NotFoundException('Unknown payment provider');
    this.logger.warn(`${code}: a notification with a wrong signature`);
    return reply;
  }

  /** «May I take this money?» */
  async preAuthorize(
    code: string,
    request: ProviderRequest,
  ): Promise<ProviderReply> {
    let refusal: ProviderReply | null = null;
    for (const provider of this.providers.ofCode(code)) {
      const { preAuthorize } = provider;
      if (!preAuthorize) continue;
      const reading = preAuthorize.read(request);
      if (!reading.genuine) {
        refusal = reading.reply;
        continue;
      }
      const { question } = reading;
      if (!question)
        this.logger.error(`${code} asks what we do not understand: no sales`);
      return preAuthorize.reply(
        question,
        !!question && (await this.preAuthorization.allow(question, provider)),
      );
    }
    if (!refusal) throw new NotFoundException('Unknown payment provider');
    this.logger.warn(`${code}: a question with a wrong password`);
    return refusal;
  }

  private async handle(
    provider: OnlinePaymentProvider,
    named: Named,
  ): Promise<SettlementResult | null> {
    const operation =
      (await this.byOperation(named)) ??
      (await this.byTransaction(provider, named));
    if (operation)
      return this.settlement.settle(operation, named.transactionUid);
    this.logger.warn(
      `${provider.code}: a notification about an unknown operation ${named.operationId} ${named.transactionUid}`,
    );
    return null;
  }

  private async byOperation({ operationId }: Named) {
    return operationId ? this.operations.find(operationId) : null;
  }

  /** A dispute may name only itself: its payment leads to the operation. */
  private async byTransaction(
    provider: OnlinePaymentProvider,
    { transactionUid }: Named,
  ) {
    if (!transactionUid) return null;
    const { code, account } = provider;
    const parentUid = (await provider.findTransaction(transactionUid))
      ?.parentUid;
    if (!parentUid) return null;
    const operationId =
      (await this.money.operationOf(code, account, parentUid)) ??
      // The dispute has come before the news about its payment.
      (await provider.findTransaction(parentUid))?.operationId;
    return operationId ? this.operations.find(operationId) : null;
  }
}
