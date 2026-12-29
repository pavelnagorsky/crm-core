import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { ClientBotCreations } from '../services/client-bot-creations.service.js';
import { ClientBotLinks } from '../services/client-bot-links.service.js';
import { ClientBotMessages } from '../services/client-bot-messages.service.js';
import { ClientBotPageCodes } from '../services/client-bot-page-codes.service.js';
import { ClientBotPhones } from '../services/client-bot-phones.service.js';
import { ClientBotPhotos } from '../services/client-bot-photos.service.js';

/** Old conversations, used links and phones nobody books with. */
@Injectable()
export class ClientBotCleanupCron {
  private readonly logger = new Logger(ClientBotCleanupCron.name);

  constructor(
    private readonly messages: ClientBotMessages,
    private readonly photos: ClientBotPhotos,
    private readonly creations: ClientBotCreations,
    private readonly links: ClientBotLinks,
    private readonly pageCodes: ClientBotPageCodes,
    private readonly phones: ClientBotPhones,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_10_MINUTES)
  async requeueStuck(): Promise<void> {
    const count = await this.messages.requeueStuck();
    if (count) this.logger.warn(`client bot messages queued again: ${count}`);
  }

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async run(): Promise<void> {
    // Files first: a row is the only place that knows its photo.
    const photos = await this.photos.delete(await this.messages.oldPhotos());
    await this.messages.deleteOld(photos);
    const creations = await this.creations.deleteExpired();
    const links = await this.links.deleteExpired();
    const pageCodes = await this.pageCodes.deleteExpired();
    const phones = await this.phones.deleteUnused();
    this.logger.log(
      `old data of client bots removed: photos=${photos.length} creations=${creations} links=${links} pageCodes=${pageCodes} phones=${phones}`,
    );
  }
}
