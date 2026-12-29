import {
  Controller,
  Param,
  Post,
  type RawBodyRequest,
  Req,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { SkipRateLimit } from '../../../../../shared/decorators/skip-rate-limit.decorator.js';
import { ProviderReply } from '../interfaces/provider-reply.interface.js';
import { ProviderRequest } from '../interfaces/provider-request.interface.js';
import { ProviderWebhookService } from '../services/provider-webhook.service.js';

/** Called by the payment providers only. Each proves itself in its own way; the answers are in its own format. */
@ApiExcludeController()
@SkipRateLimit()
@Controller('public/billing/webhooks/:provider')
export class BillingWebhooksController {
  constructor(private readonly webhooks: ProviderWebhookService) {}

  @Post()
  async notify(
    @Param('provider') provider: string,
    @Req() request: RawBodyRequest<Request>,
    @Res() response: Response,
  ): Promise<void> {
    send(response, await this.webhooks.notify(provider, untouched(request)));
  }

  @Post('verify')
  async preAuthorize(
    @Param('provider') provider: string,
    @Req() request: RawBodyRequest<Request>,
    @Res() response: Response,
  ): Promise<void> {
    send(
      response,
      await this.webhooks.preAuthorize(provider, untouched(request)),
    );
  }
}

/** Without a body there is nothing to check a signature over: an empty one fails the check. */
function untouched({
  rawBody,
  headers,
}: RawBodyRequest<Request>): ProviderRequest {
  return { body: rawBody ?? Buffer.alloc(0), headers };
}

function send(
  response: Response,
  { status, body, contentType }: ProviderReply,
): void {
  response.status(status).type(contentType).send(body);
}
