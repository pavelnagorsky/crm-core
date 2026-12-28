import { Injectable } from '@nestjs/common';
import {
  ClientBotHandler,
  ClientBotHandlerKey,
} from '../interfaces/client-bot-handler.interface.js';
import { ClientBotDialogsSource } from '../interfaces/client-bot-dialogs-source.interface.js';
import { ClientBotOpenings } from '../interfaces/client-bot-openings.interface.js';
import { ClientBotScreenBuilder } from '../interfaces/client-bot-screen-builder.interface.js';

/**
 * What other modules add to the bots: the words of their messages, answers to steps of a person, the state of online
 * booking. They register on start; this module knows nothing of bookings and of the AI.
 */
@Injectable()
export class ClientBotRegistry {
  private readonly builders = new Map<string, ClientBotScreenBuilder>();
  private readonly handlers = new Map<ClientBotHandlerKey, ClientBotHandler>();
  private openingsSource: ClientBotOpenings | null = null;
  private dialogs: ClientBotDialogsSource | null = null;

  addBuilder(builder: ClientBotScreenBuilder): void {
    for (const kind of builder.kinds) put(this.builders, kind, builder);
  }

  addHandler(handler: ClientBotHandler): void {
    for (const key of handler.keys) put(this.handlers, key, handler);
  }

  setOpenings(openings: ClientBotOpenings): void {
    if (this.openingsSource)
      throw new Error('openings of bots are already set');
    this.openingsSource = openings;
  }

  setDialogs(dialogs: ClientBotDialogsSource): void {
    if (this.dialogs) throw new Error('dialogues of bots are already set');
    this.dialogs = dialogs;
  }

  /** False also while no module of dialogues is there: the bot works with buttons. */
  async acceptsDialogs(
    brandId: string,
    by: { isGuest: boolean; isTest: boolean },
  ): Promise<boolean> {
    return (await this.dialogs?.accepts(brandId, by)) ?? false;
  }

  /** Booking inside the chat is a part of the AI; without it the bot leads to the booking page. */
  async booksInChat(
    { id, brandId }: { id: string; brandId: string },
    by: { isGuest: boolean; isTest: boolean },
    now: Date,
  ): Promise<boolean> {
    return (
      ((await this.dialogs?.isLive(id, now)) ?? false) ||
      (await this.acceptsDialogs(brandId, by))
    );
  }

  async noteBooked(chatId: string): Promise<void> {
    await this.dialogs?.noteBooked(chatId);
  }

  /** False: no question of the person waits. */
  async resumeDialog(chatId: string): Promise<boolean> {
    return (await this.dialogs?.resume(chatId)) ?? false;
  }

  builderOf(kind: string): ClientBotScreenBuilder {
    const builder = this.builders.get(kind);
    if (!builder) throw new Error(`no builder of client bot messages: ${kind}`);
    return builder;
  }

  handlerOf(key: ClientBotHandlerKey): ClientBotHandler | null {
    return this.handlers.get(key) ?? null;
  }

  get openings(): ClientBotOpenings {
    if (!this.openingsSource) throw new Error('openings of bots are not set');
    return this.openingsSource;
  }
}

function put<K, V>(map: Map<K, V>, key: K, value: V): void {
  if (map.has(key))
    throw new Error(`two owners of one step of client bots: ${String(key)}`);
  map.set(key, value);
}
