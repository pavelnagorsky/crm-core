import { Injectable } from '@nestjs/common';
import { TelegramCardKind } from '../enums/telegram-card-kind.enum.js';
import { TelegramCardBuilder } from '../interfaces/telegram-card-builder.interface.js';

/** Builders of the kinds, filled by their owners on start. */
@Injectable()
export class TelegramCardBuilders {
  private readonly builders = new Map<string, TelegramCardBuilder>();

  register(kind: TelegramCardKind, builder: TelegramCardBuilder): void {
    if (this.builders.has(kind))
      throw new Error(`Telegram card kind already has a builder: ${kind}`);
    this.builders.set(kind, builder);
  }

  /** Throws for a kind of a newer release: the queue repeats the card, and the new worker sends it. */
  of(kind: string): TelegramCardBuilder {
    const builder = this.builders.get(kind);
    if (!builder) throw new Error(`no builder of telegram card kind ${kind}`);
    return builder;
  }
}
