# Bot of a salon for its clients: contract of crm-core, klendo-bots and the cabinet

Status: 2026-12-29. Product: `../crm-frontend/docs/client-bot-plan.md`. How it is built:
`../crm-frontend/docs/client-bot-tech-plan.md`. A change of an address or a field changes this file in the same commit.

Every brand has a bot of its own. The process `client-bot` of klendo-bots serves all of them and keeps nothing: it tells
crm-core what a person did and shows the screens crm-core sends. **The words of every screen are made here**, so the
conversation in the cabinet shows what the client saw.

`day` is `2027-01-02`, `time` is `18:30`, both in the time zone of the location. Answers are wrapped in `BaseResponseDto`; the
tables show `responseValue`.

## Changes and releases

As in `telegram-bot-api.md`: crm-core is released first and only adds; the bot ignores fields it does not know. A new press of
a screen is the other way round: the process refuses a message with a press it does not know, so klendo-bots goes first.

## Keys

| Variable                | What                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| `CLIENT_BOT_KEY`        | `X-Bot-Key` of the process with every request to `/client-bot/*`. Opens nothing else      |
| `CLIENT_BOT_OUTBOX_KEY` | `X-Bot-Key` of crm-core with every request to the process                                 |
| `CLIENT_BOT_OUTBOX_URL` | Inner address of the process                                                              |
| `CLIENT_BOT_TOKENS_KEY` | AES-256-GCM key of the tokens of bots at rest; the id of the bot is the additional data   |
| `TEAM_BOT_MANAGED_URL`  | Inner address of the team bot: only it can ask Telegram for tokens of the bots it manages |

None set: the feature is off, `/client-bot/*` answers 404, the cabinet hides the section. Only some: crm-core does not start.
`/client-bot/*` and `/telegram/*` are closed on the public nginx.

## The process client-bot -> crm-core (`CLIENT_BOT_KEY`)

| Address                             | Answer                                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------------------- |
| `POST /client-bot/updates`          | `{ toast: string \| null }`: a short note for a press. Screens come through the outbox  |
| `POST /client-bot/photos/:botId`    | Body: JPEG up to 10 MB. `{ photoId }` for the update `photo`                            |
| `GET /client-bot/bots/:botId/token` | `{ token, telegramBotId }`; an unknown or replaced bot - 404                            |
| `GET /client-bot/bots`              | `[{ id, token, telegramBotId }]` of this environment: only for polling on a dev machine |

```ts
interface ClientBotUpdate {
  botId: string; // our id, from the address of the webhook
  person: { id: number; name: string };
  event:
    | { type: 'start'; code: string | null; messageId: number }
    | { type: 'text'; text: string; messageId: number }
    | {
        type: 'contact';
        phone: string;
        userId: number | null;
        messageId: number;
      }
    | {
        type: 'photo';
        photoId: string;
        caption: string | null;
        messageId: number;
      }
    | { type: 'other'; messageId: number } // voice, sticker, file
    // `button`: messageId is the message with the button; `menu`: the message of the person with the words of the menu
    | {
        type: 'press';
        press: ClientPress;
        from: 'button' | 'menu';
        messageId: number;
      }
    | { type: 'blocked' }
    | { type: 'unblocked' };
}
```

A repeated `messageId` of the person is done once, a press of a button by its row. A press names a row of crm-core and is safe to repeat. An id of another
chat or another bot is answered as an old button. More than 20 updates a minute from a person are dropped.

```ts
type ClientPress =
  | { do: 'book' | 'bookings' | 'contacts' | 'admin' } // the menu
  | { do: 'locations' } // choose again
  | { do: 'choice'; id: string; index: number } // a numbered button: a time, a place; crm-core keeps what it stands for
  | {
      do:
        | 'confirm'
        | 'otherTime'
        | 'noAbonement'
        | 'otherPerson'
        | 'rename'
        | 'backToVisit'; // no other time after all
      id: string;
    } // of a draft
  | { do: 'open' | 'move' | 'cancel' | 'cancelYes' | 'keep'; id: string } // of a booking
  | { do: 'askMove' | 'askCancel' | 'late'; id: string } // the salon does it; the client is late
  | { do: 'showAdmin'; id: string } // a photo of the client
  | { do: 'forget' | 'forgetYes' | 'forgetNo' };
```

## crm-core -> the process client-bot (`CLIENT_BOT_OUTBOX_KEY`)

| Address          | Body                                                 | Answer                                                            |
| ---------------- | ---------------------------------------------------- | ----------------------------------------------------------------- |
| `POST /outbox`   | `{ bot, chatId, messageId \| null, silent, screen }` | `{ status }` as of the team bot, plus `unauthorized`              |
| `POST /typing`   | `{ bot, chatId }`                                    | 204, a lost one is not repeated                                   |
| `POST /setup`    | `{ bot, name, description, about, logoUrl \| null }` | `{ status: 'ok' \| 'unauthorized' \| 'retry' }`                   |
| `POST /teardown` | `{ bot }`: takes the webhook away                    | the same                                                          |
| `POST /check`    | `{ bots }`, up to 20                                 | `{ bots: { id, status: 'ok' \| 'unauthorized' \| 'unknown' }[] }` |

`bot` is `{ id, telegramBotId, token }`: the token travels with the work, the process forgets it in 10 minutes.

```ts
/** A piece of a line. Never markup: the words of a person stay words. */
interface TextSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  url?: string;
}

/** One look for every message: crm-core decides the words, the process draws. */
interface ClientScreen {
  tone: 'good' | 'wait' | 'bad' | 'check' | null; // the dot before the title
  title: string | null;
  /** Bold: when the visit is. */
  when: string | null;
  /** Plain, or in pieces with marks and links: an answer of a person. */
  lines: (string | TextSpan[])[];
  /** Telegram takes it by the address itself. */
  photoUrl: string | null;
  /** Small lines under them: the address, the phone. */
  notes: string[];
  /** «Администратор» above an answer of a person. */
  author: string | null;
  buttons: ClientButton[][];
  /** Under the input field; only with no `buttons`: Telegram takes one of the two. */
  keyboard: 'menu' | 'phone' | null;
}
type ClientButton = {
  label: string;
  style: 'success' | 'primary' | 'danger' | null;
} & ({ press: ClientPress } | { url: string });
```

## The team bot (`TELEGRAM_BOT_KEY`, `X-Bot-User`)

| Address                           | What                                                                                                                                                                                                                                                                     |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /telegram/client-bots/open` | `{ token, telegramUserId, chatId, username \| null, name }`; `token` of `?start=nb_<token>`, without `nb_` -> `{ status, brandName, name, username }`; `status`: `READY`, `EXPIRED`, `OTHER_PERSON`. A person without a connected Telegram is connected by the same link |
| `POST /telegram/client-bots`      | `{ telegramBotId, username, token, ownerTelegramUserId }` of `managed_bot` -> `{ status: 'CREATED' \| 'UPDATED' \| 'UNKNOWN', brandName \| null, url \| null }`                                                                                                          |

crm-core -> the team bot (`BOT_OUTBOX_KEY`): `POST /managed/token` `{ telegramBotId }` and
`POST /managed/replace-token` `{ telegramBotId }` -> `{ status: 'ok', token }`, `{ status: 'gone' }` (the bot is deleted or is
not managed by us) or `{ status: 'retry' }`.

### Notices of the owner

`data` of the kind `card` gets `links: { label: string; url: string }[]`, `[]` by default: «Больше диалогов», «Продлить»,
«Подключить снова» and «Создать нового». When there are any, they stand in one row instead of «Открыть в Klendo».
The last two open the page of the bot in the cabinet, `/app/brands/:brandId/client-bot`.

### A client's question

The card is a team card like the others: `POST /outbox` of the team bot, `screen` `{ kind: 'clientQuestion', data }`
(`telegram-bot-api.md`, «Outbox»). One shape serves every state and the answers of the addresses below.

```ts
interface ClientQuestionCard {
  id: string; // of the conversation
  tone: 'good' | 'wait' | 'bad' | 'check';
  title: string; // «Клиент ждёт ответа», «Отвечает Мария», «Ответ отправлен»; the name of the client is in `subject`
  subject: string; // «Анна», «Олег, номера нет»
  lines: string[]; // what the client wrote, with «» already, as plain text
  notes: string[]; // small lines: phone and branch, the booking, what happens next
  photoUrl: string | null; // a short-lived public address of a JPEG: Telegram downloads it by itself
  historyUrl: string | null; // the dialogue in the cabinet: the link «Весь разговор»
  actions: (
    'reply' | 'writeMore' | 'takeOver' | 'release' | 'close' | 'mute' | 'unmute'
  )[];
}
```

`actions` is what this person may do now: `reply` «Ответить», `writeMore` «Написать ещё» (the same prompt), `takeOver`
«Подхватить», `release` «Вернуть боту», `close` «Закрыть вопрос», `mute` «Не отвечать этому человеку» (the bot asks to
confirm), `unmute` «Отвечать снова».

With the token of the person, `/telegram/client-questions`:

| Address                         | Body                                     | Answer (`responseValue`)                                                                                                                                             |
| ------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /:conversationId`          |                                          | `ClientQuestionCard`                                                                                                                                                 |
| `POST /:conversationId/prompt`  | `{ messageId }`                          | `{ card }`: null - the bot's message «Напишите ответ» is remembered for a day; a card - answering is not possible now, the bot deletes the prompt and shows the card |
| `POST /:conversationId/take`    |                                          | `ClientQuestionCard` («Подхватить»)                                                                                                                                  |
| `POST /:conversationId/release` |                                          | `ClientQuestionCard`                                                                                                                                                 |
| `POST /:conversationId/close`   |                                          | `ClientQuestionCard`                                                                                                                                                 |
| `PUT /:conversationId/mute`     | `{ muted }`                              | `ClientQuestionCard`                                                                                                                                                 |
| `POST /reply`                   | `{ replyToMessageId, text, externalId }` | `{ status }`                                                                                                                                                         |

A press that no longer applies (someone was faster, the question is closed) is not an error: 200 with the card as it is now.
403 - no right to this conversation, 404 - it is gone. The bot puts the returned card in place of the pressed message; the
tracked cards of everyone core redraws itself.

`externalId` is of the message with the text, `telegram:<person>:<message>` as in `/assistant/messages`: a repeat is not sent to the
client again and answers `SENT`.

`POST /reply` is asked for every text that is a reply to a message of the bot (not a word of the menu), before the assistant:

| `status`         | When                                                      | What the bot does                                        |
| ---------------- | --------------------------------------------------------- | -------------------------------------------------------- |
| `SENT`           | the answer went to the client                             | nothing: a card of the question comes through the outbox |
| `TAKEN`          | another employee answers                                  | the same: the card says the answer did not go            |
| `CLOSED`         | the question is closed                                    | the same                                                 |
| `NOT_A_QUESTION` | a reply to an answer of the AI or anything the AI may get | gives the text to the assistant, as any other text       |
| `UNCLEAR`        | a reply to another message of the bot                     | «Не понял, кому ответ. Нажмите «Ответить» в карточке»    |

## The cabinet

`/brands/:brandId/client-bot`; reading needs the right to booking pages, writing - to change them; marked with (o) - only the
owner of the business.

| Address                              | What                                                                                                                                                                                                                                                       |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /`                              | `ClientBotState`                                                                                                                                                                                                                                           |
| `POST /creation` (o)                 | `{ url, expiresAt }`: a link to the team bot                                                                                                                                                                                                               |
| `PUT /settings`                      | `{ greeting \| null, about \| null, logoFileId \| null, aiEnabled, guestCapOff, locationIds }`; may come before the bot is created. `logoFileId`: a JPG, PNG or WEBP of this brand up to 5 MB, null - the logo of the brand; 422 `CLIENT_BOT_LOGO_INVALID` |
| `POST /activate` (o)                 | 409 `CLIENT_BOT_NOT_READY` with `{ missing }`, `CLIENT_BOT_BROKEN`, `CLIENT_BOT_STOPPED` (this bot or the previous one)                                                                                                                                    |
| `POST /pause` (o)                    | «Отключить»                                                                                                                                                                                                                                                |
| `POST /bots/:botId/reconnect` (o)    | A fresh token from Telegram and the setup again; 409 `CLIENT_BOT_GONE`: create a new one                                                                                                                                                                   |
| `POST /bots/:botId/rotate-token` (o) | A new token instead of the old one                                                                                                                                                                                                                         |
| `POST /links`                        | `{ locationId?, serviceId?, staffId?, source? }` -> `{ url }`                                                                                                                                                                                              |
| `GET /ai`                            | `ClientAiState`: trial, term, dialogues, packs with prices, the open request                                                                                                                                                                               |
| `POST /ai/trial` (o)                 | Starts the trial; 409 `AI_TRIAL_USED`                                                                                                                                                                                                                      |
| `POST /ai/quote` (o)                 | `{ dialogs, billingPeriod }` -> what is paid now and from when                                                                                                                                                                                             |
| `POST /ai/payments` (o)              | The same body plus `expectedAmount`; opens a request                                                                                                                                                                                                       |
| `DELETE /ai/payments/pending` (o)    | 204                                                                                                                                                                                                                                                        |

```ts
/** Also the answer of `PUT /settings`, `activate`, `pause`, `reconnect` and `rotate-token`. */
interface ClientBotState {
  available: boolean; // false: this server has no bots of salons
  working: ClientBot | null; // ACTIVE or PAUSED
  testing: ClientBot | null; // created, not opened to clients yet
  settings: {
    greeting: string | null;
    about: string | null;
    logo: UploadFile | null; // null: the logo of the business
    aiEnabled: boolean;
    guestCapOff: boolean;
    locations: {
      id: string;
      name: string;
      address: string | null;
      enabled: boolean;
    }[];
  } | null;
  missing: ('SERVICES' | 'SCHEDULE' | 'BOOKING_PAGE')[];
}
interface ClientBot {
  id: string;
  username: string;
  url: string;
  status: 'TESTING' | 'ACTIVE' | 'PAUSED';
  problem: 'STOPPED' | 'BROKEN' | 'OWNER_LOST' | null;
  stopReason: string | null;
  worksUntil: string | null; // OWNER_LOST
  activatedAt: string | null;
}
```

`/locations/:locationId/client-dialogs`, the right to manage all bookings of the location:

| Address                   | What                                                                   |
| ------------------------- | ---------------------------------------------------------------------- |
| `GET /`                   | Pages, `filter`: `ALL`, `WAITING`; `search` by the name or the phone   |
| `GET /waiting-count`      | `{ count }` for the menu                                               |
| `GET /:chatId`            | The person, the client, the conversation, `mutedAt`                    |
| `GET /:chatId/messages`   | From new to old, `before`                                              |
| `GET /:chatId/photos/:id` | A short-lived address of the photo                                     |
| `POST /:chatId/reply`     | `{ text, takeOver }`; 409 `CLIENT_DIALOG_TAKEN` with `{ by }`          |
| `POST /:chatId/release`   | «Вернуть боту»                                                         |
| `POST /:chatId/close`     | «Закрыть вопрос»                                                       |
| `PUT /:chatId/mute`       | `{ muted }`                                                            |
| `PUT /:chatId/client`     | `{ clientId \| null }`: «Привязать к клиенту»; needs a confirmed phone |

A location sees the chats whose open question is for it, the chats of people who have chosen it, and of people who have
not chosen any. A question open at another location hides the chat here. Those who wait for an answer go first, then the
rest; in each part the last to write is above. A page may hold the end of the first part and the start of the second. The page is
`/app/locations/:locationId/client-dialogs?chat=<chatId>`: the bell, the letter and the Telegram card lead there.

```ts
interface ClientDialogListItem {
  chatId: string;
  name: string; // in Telegram, may be empty
  phone: string | null; // null: not confirmed
  /** `isLinked`: staff has tied the card by hand, otherwise it is found by the phone. */
  client: {
    id: string;
    firstName: string;
    lastName: string | null;
    isLinked: boolean;
  } | null;
  location: { id: string; name: string } | null; // chosen by the person
  lastMessage: {
    author: 'CLIENT' | 'BOT' | 'STAFF';
    kind: ClientDialogMessageKind;
    text: string | null;
    createdAt: string;
  } | null;
  /** The open question or talk; null: the bot answers alone. */
  conversation: {
    id: string;
    status: 'WAITING' | 'HUMAN';
    staff: { id: string; name: string } | null;
    isMine: boolean;
    isLed: boolean; // a person leads the talk now and the bot is silent
    waitingSince: string | null; // null: the client is answered
  } | null;
  mutedAt: string | null;
  lastMessageAt: string;
}

/** `GET /:chatId` and the answer of every POST and PUT. */
interface ClientDialog extends ClientDialogListItem {
  bookedAt: string | null; // the next booking
  unreachable: 'BLOCKED' | 'BOT_BROKEN' | null; // the person has stopped the bot; Telegram does not take the bot
}

type ClientDialogMessageKind =
  'TEXT' | 'PHOTO' | 'PRESS' | 'START' | 'CONTACT' | 'OTHER';

/** `GET /:chatId/messages`: 50 at once, from new to old; `before` is the id of the oldest message shown. */
interface ClientDialogMessages {
  items: {
    id: string;
    author: 'CLIENT' | 'BOT' | 'STAFF';
    kind: ClientDialogMessageKind;
    text: string | null;
    buttons: string[];
    staffName: string | null;
    hasPhoto: boolean; // `GET /:chatId/photos/:id` with the id of the message -> { url }
    status: 'SENDING' | 'SENT' | 'FAILED';
    createdAt: string;
  }[];
  hasMore: boolean;
}
```

`text` of a reply is up to 4000 characters, `takeOver` is required: true takes the talk from a colleague. Errors:

| Code                            | When                                                                    |
| ------------------------------- | ----------------------------------------------------------------------- |
| 404 `CLIENT_DIALOG_NOT_FOUND`   | no such chat or photo for this location                                 |
| 409 `CLIENT_DIALOG_TAKEN`       | a colleague leads the talk, `{ by }` is the name: reply, release, close |
| 409 `CLIENT_DIALOG_MUTED`       | a reply to a muted person                                               |
| 409 `CLIENT_DIALOG_UNREACHABLE` | a reply when `unreachable` is not null                                  |
| 409 `CLIENT_DIALOG_NO_PHONE`    | tying a client to a person without a confirmed phone                    |

`release` and `close` without an open conversation change nothing and answer 200.

`GET /brands/:brandId/clients/:clientId/bot`, the right to read clients: `{ chatId, locationId, connectedAt } | null`.
«Telegram» of the client card. `locationId` is the location to open the chat at. Null: the client is not in the bot, or the
reader has no right to dialogues of a location that sees the chat. 404 for an unknown client.

`GET /brands/:brandId/client-bot/summary`, the right to read booking channels: «Итог за месяц» on the page of the bot.

```ts
interface ClientBotSummary {
  since: string; // the last 30 days: talks are not kept longer
  people: number; // wrote or pressed something, or got a message
  bookings: number; // made in the bot
  staffTalks: number; // questions and talks with a person of the salon
}
```

`GET /locations/:locationId/client-notifications` has `clientBot: { sendsNow: boolean } | null`: null without a bot opened
to clients; `sendsNow` is false while it is paused, stopped or broken.

## The booking page and the widget

`GET /public/locations/:locationId/client-bot` -> `{ url, acceptsDialogs } | null`: null without a working bot in this
location. One address for the page and the widget; a failure of it hides the button and nothing else.
`POST /public/bookings/me/bot-link` with the token of the booking -> `{ url }`: a one-time link of 7 days that opens this
booking in the bot; 404 `CLIENT_BOT_NOT_FOUND` without a bot.

After the list of «Мои записи» the bot sends a separate message with a button to the page «Мои записи и бонусы» (`/b/:slug/my`,
contract in `guest-page-api.md`). It is sent only when the business has a published page (the network one, else the earliest of a
location) and is paid, the phone of the chat is the phone of the client card and there are bonuses, abonements or certificates to
show. The page asks for a code by SMS: the bot gives no key to it.

### A chat without a phone and the page

While the client has not given the phone, the button of the booking page carries `?chat=<code>`: 12 letters and digits, one
use, 24 hours. The page takes it out of the address at once and sends it with the booking as `botChatCode` of
`POST /public/locations/:locationId/bookings` (optional, not a part of the idempotency hash). In the transaction of the booking crm-core spends the code
and gives the chat access to that booking, so the message about it comes there. A code of another business, an old or
a used one does nothing and is not an error.

## What a client may do with a visit

| The visit                                            | Buttons                                                                |
| ---------------------------------------------------- | ---------------------------------------------------------------------- |
| The rules of the location let the client change it   | «Перенести», «Отменить»                                                |
| Not any more, or online changes are off              | «Попросить перенести», «Попросить отменить» and the phone of the salon |
| From 3 hours before the start to 30 minutes after it | «Опаздываю» as well: 10, 20 or 30 minutes                              |

A request goes to the team of the location of the visit as a question of the client, once an hour for one visit, start and wish.
«Опаздываю» sends the team the notification `CLIENT_LATE`, up to 3 times for one start: then the client is asked to call. The
first «Ждём» is told to the client, later ones change nothing.
The booking itself is not changed by either.

## The admin panel

| Address                                           | What                                                  |
| ------------------------------------------------- | ----------------------------------------------------- |
| `GET /admin/client-bots`                          | Pages: business, address, status, the last error      |
| `POST /admin/client-bots/:id/stop`, `resume`      | `{ reason }`, the owner sees it                       |
| `GET`, `PUT /admin/ai-packs`                      | Sizes and prices by country, month and year           |
| `GET /admin/subscriptions/:id/ai`                 | Term, trial, spending, payments                       |
| `POST /admin/subscriptions/:id/ai/payments`       | A payment made by hand                                |
| `POST /admin/subscriptions/:id/ai/days`           | Gift days                                             |
| `POST /admin/subscriptions/:id/ai/return-dialogs` | Dialogues of this month, not repeated in the next one |
| `PUT /admin/subscriptions/:id/ai`                 | Own limit and price, on or off                        |

## What the bot accepts and refuses

| Who writes                             | What they get                                                                |
| -------------------------------------- | ---------------------------------------------------------------------------- |
| Anyone, the bot is `TESTING`           | The booking page. A person of the team with a connected Telegram - all of it |
| Anyone, the bot is `PAUSED` or stopped | The booking page. My bookings, moving and cancelling work                    |
| Anyone, the bot is `REPLACED`          | The address of the new one                                                   |
| A banned client                        | «Запишитесь, пожалуйста, по телефону» and the phone of the salon             |
| A brand closed for non-payment         | The phone. My bookings, moving and cancelling work                           |

## Inside crm-core

`client-bot` owns bots, chats, phones, links and the outbox and knows nothing of bookings or the AI. Owners register:

```ts
clientBotScreens.register(kind, builder); // the screen of a message by its row, built right before sending
clientBotHandlers.register(handler); // events of a person: presses and texts of its own
clientBotMessages.create(draft, tx): Promise<ClientBotMessage | null>; // null: a repeated dedupeKey
clientBotMessages.deliver(id): Promise<void>; // now, after the commit; the job of the queue is the safety net
```

A message is taken by one sender at a time: `PENDING -> SENDING -> SENT | FAILED`. A message left in `SENDING` for a minute goes
again: Telegram has no protection from a repeat, a second copy in the chat is better than silence.
