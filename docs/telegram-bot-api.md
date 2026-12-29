# Telegram bot of the team: contract between crm-core and klendo-bots

Status: 2026-12-24, steps 2-4 of `../crm-frontend/docs/team-bot-tech-plan.md`. The AI answers questions and offers
actions, the person does them by a button. This file is the single source for both sides: a change of an address or a
field changes it in the same commit.

`day` is `2026-12-05`, `time` is `14:00`, both in the time zone of the location. Every answer of crm-core is wrapped in
`BaseResponseDto`; addresses below show `data`.

## Changes and releases

crm-core is released first. A change only adds: a new field, a new `kind`. The bot ignores fields it does not know and gives
new ones a default; an unknown `kind` or a broken known field is 400, and the queue keeps the message until the bot is
updated. A field is removed only after the bot stopped reading it.

## Keys

- `TELEGRAM_BOT_KEY`: the bot sends it as `X-Bot-Key` with **every** request, with `X-Bot-User: <telegramUserId>`. With a
  right key the throttler counts by the person, otherwise by IP. `/telegram/links`,
  `/telegram/session` and `/telegram/support` require the key.
- `BOT_OUTBOX_KEY`: crm-core sends it as `X-Bot-Key` to `BOT_OUTBOX_URL` + `/outbox`.
- `TELEGRAM_BOT_USERNAME`: for the `t.me` link. Without all four settings the feature is off: the tab says so
  (`available: false`), nothing is queued, `/telegram/*` answers 404. Tests of CI run without them. With only some of them
  crm-core does not start and names the missing ones.
- `/telegram/*` is closed on the public nginx (`docker/nginx/lb.conf`).

## The cabinet (token of the person)

| Address                                      | Answer                                                                                                                                                |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /users/me/telegram`                     | `{ available, connection: { name, username, connectedAt } \| null }`                                                                                  |
| `POST /users/me/telegram/link-token`         | `{ url, expiresAt }`                                                                                                                                  |
| `DELETE /users/me/telegram`                  | 204                                                                                                                                                   |
| `PUT /users/me/telegram/brand` `{ brandId }` | 204; the current business of the bot; 403 for a business without access; an administrator of Klendo chooses any one, found with `GET /brands?search=` |

Settings of «Мои уведомления» (`staff-notifications` settings) get: `telegramConnected`, a `telegram` boolean per topic,
`tomorrowSchedule: boolean | null` (null - no shifts can come: hide), `daySummary: boolean | null` (null - no
`analytics.location`). In an update `telegram` of a topic, `tomorrowSchedule` and `daySummary` are optional: absent or
`null` keeps the saved value.

`PUT /users/me/telegram/state` `{ locationId?, screen?: { awaitedText, askedText, day? }, menuVersion? }` -> 204: what the bot
asks to remember about its chat, it has no memory of its own. Absent fields stay as they are; `screen` also marks the
moment a screen was opened, and its `day` (YYYY-MM-DD) is what «в этот день» means to the AI. A location of another business of the person chooses that business too, and the session
asked again is already about it. Another business forgets the location and the screen. 403: the person does not work there.

## The bot (its key)

`POST /telegram/links` `{ token, telegramUserId, chatId, username | null, name }` ->
`{ status: 'CONNECTED' | 'EXPIRED' | 'TAKEN', session: Session | null }`. `session` only with `CONNECTED`. The same link
from the same Telegram answers `CONNECTED` again.

`POST /telegram/session` `{ telegramUserId, chatId, username | null, name }` -> `Session`; no live link - 404
`TELEGRAM_NOT_CONNECTED`. Updates `chatId`, `username` and `name` when they changed.

`POST /telegram/links/blocked` `{ telegramUserId }` -> 204: the person blocked the bot, the link is deleted.

`POST /telegram/support/person` `{ telegramUserId }` -> `{ name, email | null, brands: { name, role, planName | null, state,
lastAccessDate | null, adminUrl }[] }`: who writes to the support bot (`klendo-bots/docs/support-bot.md`). No live link -
404 `TELEGRAM_NOT_CONNECTED`.

```ts
interface Session {
  accessToken: string; // 10 minutes, for this update only
  person: { firstName: string; name: string };
  admin: boolean; // an administrator of Klendo: any business may be chosen, the chosen one is in `brands`, none is closed
  brands: {
    id: string;
    name: string;
    owner: boolean;
    /** null - works. */
    closed: 'UNPAID' | 'PAYMENT_PENDING' | 'SUPPORT' | null;
    billingUrl: string; // where this business is paid for
  }[];
  /** Name of the business the person lost and had chosen; the bot asks again. Kept until a business is chosen; when
   *  only one is left, it is chosen by itself and the loss is said once. */
  lostBrand: string | null;
  /** null - several businesses and none chosen, or none at all. A single business is chosen by itself. */
  currentBrandId: string | null;
  /** Of the current business, where the person may see bookings or has any other access. Empty for a closed business. */
  locations: {
    id: string;
    name: string;
    timezone: string;
    today: string; // day
    can: {
      /** all bookings, own bookings, none */
      bookings: 'ALL' | 'OWN' | null;
      /** own shifts here and may close own time: calendar.blocks or calendar.blocks.own */
      closeOwnTime: boolean;
      /** calendar.blocks: closes the time of anyone and of the location */
      closeAnyTime: boolean;
      /** analytics.location */
      revenue: boolean;
      /** list of clients */
      clients: boolean;
      /** creates and changes bookings, at least own ones */
      book: boolean;
      /** to any master, not only to themselves */
      bookAnyone: boolean;
      /** «Кого позвать»: all bookings and the clients */
      invite: boolean;
      /** «Мой заработок»: a staff card here and own pay */
      earnings: boolean;
      /** «Что заканчивается»: inventory */
      stock: boolean;
    };
    /** The calendar of the branch in the cabinet, absolute; the bot adds `?date=<day>`. */
    calendarUrl: string;
    /** The person's staff card in this location. */
    staffId: string | null;
  }[];
  /** Chosen in the bot, one of `locations`. */
  currentLocationId: string | null;
  /** Up to five businesses an administrator of Klendo opened lately, the newest first; empty for others. */
  recentBrands: { id: string; name: string }[];
  /** What the next text is, up to 10 minutes after the screen was opened. */
  awaitedText: 'CLIENT' | 'BRAND' | 'BOOKING' | null;
  /** What the person typed on that screen, for «Спросить ИИ», 10 minutes too. */
  askedText: string | null;
  /** The menu under the field of text the chat has; 0 - the first one. */
  menuVersion: number;
  /** The AI of the chosen business; `allowance` is null when it is off and for an administrator: not counted. */
  assistant: {
    on: boolean;
    allowance: { used: number; limit: number; renewsOn: string | null } | null;
  };
  /** Pages of the cabinet, absolute. */
  links: {
    cabinet: string;
    notifications: string;
    support: string;
  };
}
```

## Cards (token of the person)

| Address                                                            | Answer                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /telegram/cards/:id`                                          | `CardDetails`; someone else's or older than 14 days, opened and closed since - 404                                                                                                                                                                                                                                   |
| `POST /telegram/cards/:id/refresh`                                 | 202: the card is drawn again without comparing the hash                                                                                                                                                                                                                                                              |
| `POST /telegram/cards/:id/wait`                                    | `{ isFirst }`: «Ждём» to a client who is late, `isFirst: false` - a colleague has answered before; no card of a booking - 404, the client is not late any more or has said other minutes than the card shows - 409 `CLIENT_NOT_LATE` |
| `POST /telegram/cards/open` `{ bookingId, messageId?, clientId? }` | 201 `{ locationId }` of the booking: it comes as the screen `booking`; 404 for one the person does not see; the refusals of `POST /telegram/cards`                                                                                                                                                                   |
| `POST /telegram/cards/:id/close`                                   | 204: the bot shows a screen of its own in the message of an opened card; 404 for a card that was sent to the person                                                                                                                                                                                                  |
| `GET /telegram/cards/opened`                                       | The details of the booking or the client on the last screen of the person, opened less than 30 minutes ago; null otherwise                                                                                                                                                                                           |
| `POST /telegram/cards` `{ locationId, day }`                       | 201 `{ count }`: a new card for every request of the day that waits for an answer and that the person may answer, the first 50 by time; no right to answer requests - 403; no live link - 404 `TELEGRAM_NOT_CONNECTED`; a closed business - 409 `TELEGRAM_BRAND_CLOSED` with `{ brandId }`, not for an administrator |

```ts
interface CardDetails {
  id: string;
  brandId: string;
  /** The branch of the card, with its own clock: the card may be about another business than the current one. */
  location: {
    id: string;
    name: string;
    timezone: string;
    today: string;
  } | null;
  url: string | null;
  booking: {
    id: string;
    version: number;
    client: string; // «Анна К.»
    service: string; // «Маникюр с покрытием, 1 ч 30 мин»
    day: string;
    time: string;
    endTime: string;
    /** The master, or the room or table; null when there are several. */
    staff: { id: string; name: string; kind: 'PERSON' | 'RESOURCE' } | null;
    /** Everyone this person may move the booking to: exactly those `PUT bookings/:id` would accept. `staff` is not there
     *  when they stopped doing the service. */
    moveTo: { id: string; name: string }[];
    actions: (
      'wait' | 'confirm' | 'move' | 'cancel' | 'noShow' | 'restore'
    )[]; // `wait` for a client who is late, `noShow` and `restore` only for an opened booking
    /** The visit is completed: a no-show takes back the earnings of the master. */
    completed: boolean;
  } | null;
}
```

### Opened bookings and clients

The person opens them by a button, crm-core sends them through the outbox as `booking` and `client`. Every opening is a new
card with its own id, and the previous card of the same message is closed: a late press of an old button finds no card
and touches nothing. `messageId` is the message the button is in. Without it, or when the message holds a card that was
sent to the person (a notice, a question), the screen comes as a new message.

To go back to a screen of its own the bot reads the details of the card, reads the screen, closes the card
(`POST /telegram/cards/:id/close`), and only then edits the message: otherwise a change of the booking would draw the card
over it.

When Telegram has refused that edit, the bot opens the booking in the same message again: otherwise a closed card would
stay in the chat with working buttons and a number.

Opened cards follow the booking. Only time adds nothing: «Клиент не пришёл» appears when a card is opened or changed
after the start of the visit. Numbers and notes leave the chat with the access: every 10 minutes the access of people with
opened cards or questions of clients is compared with the one they were drawn by (`TelegramAccessSweep`), whatever the
reason of the change. After a password reset the last edit takes the client out of the message and closes the card.

## Clients and what waits (token of the person)

| Address                                                                            | Answer                                                                                                          |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `GET /telegram/clients?brandId&query`                                              | `Found`; 403 without access to clients; 429 `TOO_MANY_REQUESTS` after 300 searches in a day                     |
| `POST /telegram/clients/:id/open` `{ brandId, messageId? }`                        | 204: the client comes as the screen `client`; 404 for a client the person does not see                          |
| `GET /telegram/attention?brandId`                                                  | `{ locationId, requests, questions }[]`: only locations where something waits for this person, up to 50 of each |
| `POST /telegram/attention/cards` `{ locationId, kind: 'REQUESTS' \| 'QUESTIONS' }` | 201 `{ count }`: exactly those as cards                                                                         |

A closed business is 409 `TELEGRAM_BRAND_CLOSED` everywhere, not for an administrator.

```ts
interface Found {
  /** Up to five: those who come today first, then the latest ones. */
  clients: {
    id: string;
    name: string;
    phone: ShownPhone;
    lastVisit: string | null; // day
  }[];
  totalClients: number;
  /** Up to three people whose day the person may see. */
  staff: { id: string; name: string; locationId: string }[];
}

interface ShownPhone {
  text: string; // «+375 29 123-45-67», or «···-45-67»
  whole: boolean;
}
```

A number the person may not see is found only by its last four digits or whole; whole numbers are counted.

## Making a booking (token of the person)

A button of Telegram holds 64 bytes and the bot has no memory, so the booking being made is a draft in crm-core
(`TeamBotBookingModule`, table `TeamBookingDraft`): a button carries the id of the draft and one answer. The draft takes no
time in the calendar and is forgotten a day after the last answer. The rules (price, free time, rights, message to the
client) are those of the booking window of the cabinet: `BookingCommands`.

| Address                                                                                             | Answer                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /telegram/booking-drafts` `{ locationId, clientId?, bookingId?, staffId?, day?, from?, to? }` | a new draft; `bookingId` is «Записать ещё раз», `from` and `to` are a free window                                                                                              |
| `POST /telegram/booking-drafts/text` `{ text, day?, time? }`                                        | a text for the draft the person was busy with last; `day` and `time` are what the bot has read in it                                                                           |
| `DELETE /telegram/booking-drafts/current`                                                           | `{ bookingId, messageId }`: «отмена» as a text; the bot deletes the message                                                                                                    |
| `GET /telegram/booking-drafts/:id?categoryId`                                                       | the step again, services of a category                                                                                                                                         |
| `PATCH /telegram/booking-drafts/:id`                                                                | exactly one of `clientId`, `newClient`, `anonymous`, `lastVisit`, `serviceId`, `durationMinutes`, `staffId` (null - whoever is free), `day` and `time`, `step`, `serviceFirst` |
| `PUT /telegram/booking-drafts/:id/message` `{ messageId }`                                          | 204: the message that shows the step now; the next answer gives it back, so that the bot deletes it                                                                            |
| `POST /telegram/booking-drafts/:id/save` `{ version }`                                              | the step `DONE` with `bookingId`; the same one for a repeated press                                                                                                            |
| `DELETE /telegram/booking-drafts/:id`                                                               | the same; `bookingId` - it was booked already and stays                                                                                                                        |

All the others answer with `BookingDraft`. Neither `booking` nor `booking.own` write in the location - 403, a closed business -
409 `TELEGRAM_BRAND_CLOSED`, a dropped or old draft - 404 `BOOKING_DRAFT_GONE`. A booked draft answers `DONE` to everything.

Steps: `CLIENT`, `SERVICE`, `DURATION` (an hourly service), `TIME`, `CHECK`. With `serviceFirst` the client is asked before the check. The
first step without an answer is shown. `step` in `PATCH` goes back to one, also to `STAFF` and `ADD_SERVICE`; an answer or
`step: CHECK` closes it. Data of a step is in its own field, the fields of the others are null.

A text on the step `CLIENT`:

| Typed                      | What happens                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| a whole number of a client | the client is chosen                                                                         |
| a whole number nobody has  | a new client, `awaits: NAME`                                                                 |
| a name and a number        | the client of the number, else a new one; another name of a known client is on the check     |
| a name                     | up to five clients and `typedName` for «Новый клиент: Оля»; nobody - `awaits: PHONE` at once |
| the last four digits       | up to five clients                                                                           |
| anything else              | `notice: NOT_UNDERSTOOD`                                                                     |

A name has up to three words, none of them of a request («запиши», «завтра», «да»): such a text is not kept. A day or a time
is kept on any step; on the step `DURATION` «2 часа» is a length. With a time chosen another day is only looked at: the time
stays until another one is chosen. A title finds services: one is chosen at once, of many up to ten are shown and
`totalFound` counts all.

A new draft takes `messageId` of the one it drops; the unfinished one keeps its own message with working buttons. A message
shows one draft: `PUT .../message` takes it from the others. `performerKind` says whether the visit
is with a master or in a room or at a table.

`notice` says why the step is not the expected one: `TAKEN`, `NO_FIT` (another service, length or master does not fit the
time), `NOT_FREE` (the typed time is not a free one), `PAST`, `PRICE` and `STAFF` (nothing is booked, the check shows the new ones), `TOO_LONG` (does not fit the window),
`NOT_UNDERSTOOD`, `NOT_FOUND`, `CLIENT_GONE`, `SERVICE_GONE`, `STAFF_GONE`, `DURATION_GONE`. A lower price is booked without
asking.

Bundles, group classes, discounts and custom prices are for the cabinet.

## Whom to invite (token of the person)

`TeamBotInvitesModule`. The list is made by rules, without the AI. A client is in it when their own term has come (from
three visits), else the term of repeating the last service, else a month has passed, and their favourite or last master has
a window of at least 30 minutes that day. Left out: a booking ahead, banned, opted out of mailings, gone for a year, marked
by anybody of the team. Klendo sends nothing: the person writes from their own Telegram.

| Address                                                       | Answer                                                                                                                                                                                                    |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /telegram/invites?locationId&day&from`                   | `{ day, today, staff: { id, name, free }[], clients: { id, name, staffName, reason }[], total }`, five clients from `from`                                                                                |
| `GET /telegram/invites/:clientId?locationId&day`              | `{ id, name, phone, day, today, lastVisit, staff, reason, isBooked, refusesInvites, text, mark }`; `text` up to 256 characters, null when the master is busy, the client is booked or refuses invitations |
| `PUT /telegram/invites/:clientId/mark` `{ locationId, kind }` | 204: `INVITED` hides the client for 14 days, `PAUSED` for 30                                                                                                                                              |
| `DELETE /telegram/invites/:clientId/mark?locationId`          | 204                                                                                                                                                                                                       |

`reason` is `{ kind: 'USUAL' | 'SERVICE' | 'LONG_AGO', everyDays, passedDays }`. A past `day` is read as today. Needs the
right `invite` of the session, else 403.

## Numbers (token of the person)

`TeamBotReportsModule`: the numbers of the cabinet from its own services, money as text.

| Address                                       | Answer                                                                                                                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /telegram/reports/totals?brandId&period` | `{ from, to, total, locations: { id, name, totals }[], reviews: { locationId, count, url }[] }`; `period` - `TODAY`, `YESTERDAY`, `WEEK`, `MONTH`. `total` is null for different currencies |
| `GET /telegram/reports/earnings?brandId`      | by location: `{ locationId, name, today, week, month, lastPayout }`, each period `{ from, to, total, count }`                                                                               |
| `GET /telegram/reports/stock?locationId`      | `{ products: { name, left, minimum, isOut, daysLeft }[], total, url }`, up to 15                                                                                                            |

`before` of the totals is the same stretch of the week before (of the month before for `MONTH`), up to the same time of the
day; null when the business had no data then.

## The AI (token of the person)

The dialogue lives in `src/modules/assistant-chat`; what a business may spend - in `ai-allowance` over `billing`. The AI is
on only with `AI_API_KEY` and `AI_MODEL`. The service is OpenRouter; `AI_BASE_URL` replaces it with any other that speaks
OpenAI Chat Completions.

| Address                    | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /assistant/messages` | 202 `{ id, draftId }`. Body: `{ externalId }` and exactly one of `text` (up to 2000) with `brandId`, `choice` `{ requestId, index }`, `retry` (id of a failed request), `reviewCard` (id of the card, «Ответить с ИИ»). The same `externalId` asks once. A button asks about the business of its own message, not the chosen one. For `choice` the answer has `pressed` `{ chosen, answer, action, brand, records, copy, link }`: the message with the button as it is now. A `text` during an answer joins its question: one answer comes, `draftId` is the same |
| `POST /assistant/stop`     | 204. Body: `{ draftId? }`; without it, whatever is being answered. A finished or unknown one changes nothing                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `GET /assistant/waiting`   | `{ kind, brandId, actionId, openedSince }` of the last answer, up to 10 minutes old: `PRESS` - an offered action, `WORDS` - the AI asked something, `ANSWERING` - it is still answering, `null` - nothing. With `brandId` and `kind: null` the answer is fresh, and only «ещё» goes on with it. `openedSince`: the person opened a screen of the bot after it                                                                                                                                                                                                     |

| Refusal                      | When                                                                    |
| ---------------------------- | ----------------------------------------------------------------------- |
| 402 `AI_OFF`                 | no key, or the limit of the business is 0; payload `{ brandId }`        |
| 429 `AI_PAUSED`              | the AI cost Klendo as much as a day may cost: paused till midnight      |
| 409 `TELEGRAM_BRAND_CLOSED`  | the business is closed, not for an administrator; payload `{ brandId }` |
| 402 `AI_ALLOWANCE_OVER`      | the business used all requests; payload `{ brandId, limit, renewsOn }`  |
| 429 `AI_DAILY_LIMIT`         | the person asked 200 times in 24 hours                                  |
| 409 `AI_BUSY`                | a button was pressed while the previous question has no answer yet      |
| 410 `AI_BUTTON_OLD`          | the button is from a message that is not kept any more                  |
| 409 `REVIEW_ALREADY_REPLIED` | `reviewCard`: somebody has answered the review                          |
| 403                          | the business, or the review is not of the person                        |
| 400                          | none or several of the fields of the question                           |

One request takes one from the allowance, whatever the number of steps. It is given back when the answer failed or was
stopped before the start, and when the answer was of no use (`off_topic`, «Не получилось ответить»). The answer of the
person to a clarifying question is free, once: a button, or words typed within 10 minutes with no screen opened in
between. So is the retry of a free request that failed. While the answer is made, crm-core sends what
the AI is doing to `POST /draft` of the bot; the end comes through the outbox as `answer`, `answerStopped` or
`answerFailed`. One answer takes at most 60 seconds and 6 steps of the model. Texts are erased in 30 days.

### Actions

The AI never changes anything itself. A tool that writes is only checked (`AssistantTool.preview`), and the person gets the
screen `action` with the words of crm-core and the buttons. The press does it with the rights the person has then.

| Address                               | What                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------- |
| `POST /assistant/actions/:id/confirm` | Body: `{ index }`, the place of the button in `confirm`. Does it once                 |
| `POST /assistant/actions/:id/drop`    | «Не записывать»                                                                       |
| `POST /assistant/actions/:id/check`   | An `expired` action is checked again and gets fresh buttons; any other stays as it is |

`drop` also comes from «нет» written in the chat: the card of the action is drawn again without its buttons. A new action
drops the earlier ones that still wait: one card with buttons at a time. Asked for several things at once, the AI offers
the first, and the others become `next` under it once it has ended.

Each answers the action as it is now, so a second press shows the same end. A foreign or unknown id is 404. An action
waits 15 minutes; a refusal of the domain is a `final` view with its reason, not an HTTP error. A person who has lost the
business gets 403, a closed business - 409 `TELEGRAM_BRAND_CLOSED`, and the action stays as it was. An action that
is still running, or was cut off in the middle, is `unclear` for up to two minutes, then `final` with the words that nobody knows whether it was saved.

## New addresses of the domain (token of the person)

| Address                                                                       | Answer                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /locations/:locationId/day-board?day=`                                   | `DayBoard`                                                                                                                                                                                                                                           |
| `GET /locations/:locationId/bookings/:bookingId/move-preview?startAt&staffId` | `{ available, notifiesClient }`; `startAt` is local time without an offset, as in the calendar. `available` is false for a taken time and for a start that is not after now, although `available-slots` of the cabinet has the passed hours of today |

```ts
interface DayBoard {
  day: string;
  /** Own scope and no shift on this day: the next one within 14 days. */
  nextShift: { day: string; from: string; to: string } | null;
  /** Who the person may see: everyone with `ALL`, only themselves with `OWN`. Masters first, then rooms and tables. */
  staff: {
    id: string;
    name: string;
    kind: 'PERSON' | 'RESOURCE';
    /** null - no shift. */
    shift: { from: string; to: string } | null;
    bookings: DayBooking[];
    /** `freeWindows` of `calendar/load`; today the first one starts at the current moment rounded up to 5 minutes. */
    free: { from: string; to: string }[];
  }[];
}

interface DayBooking {
  visit: string; // the same for every master of one visit: a visit is counted once
  time: string;
  endTime: string;
  title: string; // client, or the name of a group class
  note: string; // service, or «6 из 10 мест»
  waiting: boolean; // a request without an answer; in `tomorrow` only when the person may answer it
  noShow: boolean; // the client did not come
  past: boolean;
  group: boolean; // a group class: `visit` is not a booking to open
}
```

The rest are existing addresses: status, `cancel-preview`, `cancel`, `calendar/available-slots`, `PUT bookings/:id`,
`calendar/load`, `block-conflicts`, `POST calendar`, `DELETE calendar/:eventId`.

## Outbox: crm-core -> bot

`POST /outbox` `{ chatId, messageId | null, silent, screen }`. The bot answers `{ status }`:

| Status                 | What crm-core does                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `sent` `{ messageId }` | saves `messageId` and the hash                                                           |
| `blocked`              | deletes the link                                                                         |
| `gone`                 | the message is deleted by the person: closes the card                                    |
| `retry` `{ after }`    | Telegram refused for its limit: puts the job off for so many seconds                     |
| `rejected`             | closes the card, an error in the log                                                     |
| not 200                | an error or no clear answer of Telegram (502): the queue repeats a few times with pauses |

`POST /draft` `{ chatId, draftId, text }`, the same key: the growing message with the «stop» button. Telegram hides it after 30
seconds, so it is repeated. The bot answers 204; a lost one is not repeated.

`screen` is `{ kind, data }`:

```ts
/** A notification or a booking. */
interface CardScreen {
  kind: 'card';
  data: {
    id: string;
    version: string | null; // of the booking
    text: CardText;
    actions: (
      'wait' | 'confirm' | 'move' | 'cancel' | 'reviewReply' | 'invite'
    )[]; // `wait` for a client who is late, `reviewReply` comes with the AI, `invite` with the rights
    phoneUnverified: boolean;
    url: string | null;
    supportUrl: string | null; // «Написать нам», only on the notices about the AI
    links: { label: string; url: string }[]; // instead of «Открыть в Klendo» when there are any, otherwise []
    freed: { location: string; day: string } | null;
    opens: string | null; // id of the booking for «Открыть запись»
  };
}

/** A booking the person opened, as they may see it. */
interface BookingScreen {
  kind: 'booking';
  data: {
    id: string; // of the card
    brand: string;
    version: string; // of the booking
    text: CardText;
    phone: ShownPhone | null;
    note: string | null; // of the team about the visit
    clientNote: string | null; // of the team about the client
    hint: string | null; // why a button people look for is not there
    actions: ('confirm' | 'move' | 'cancel' | 'noShow' | 'restore')[];
    canRepeat: boolean; // «Записать ещё раз»
    client: string | null; // id of the client card it was opened from
    url: string | null;
  };
}

/** A client the person opened. */
interface ClientScreen {
  kind: 'client';
  data: {
    id: string; // of the card
    client: string | null; // id of the client, null when nothing of them is left here
    name: string;
    phone: ShownPhone | null;
    lines: string[];
    note: string | null;
    booking: string | null; // the nearest visit when the person may open it
    brand: string;
    canBook: boolean;
    draft: { id: string; day: string; time: string | null } | null; // a booking that waits for its client
    url: string | null;
  };
}

/** The bell shows the same words. */
interface CardText {
  tone: 'good' | 'wait' | 'bad' | 'check';
  title: string;
  subject: string | null;
  when: string | null;
  changes: { label: string; value: string }[];
  lines: string[];
  quote: string | null;
  place: string | null;
}

/** A question of a client of the salon's bot: `ClientQuestionCard` of client-bot-api.md. */
interface ClientQuestionScreen {
  kind: 'clientQuestion';
  data: ClientQuestionCard;
}

/** 20:00, schedule of tomorrow. */
interface TomorrowScreen {
  kind: 'tomorrow';
  data: {
    day: string;
    brand: string | null; // a name, when the person has several businesses
    shifts: {
      location: { id: string; name: string };
      hours: { from: string; to: string };
      bookings: DayBooking[];
    }[];
    canInvite: boolean;
    calendarUrl: string;
  };
}

/** 22:00, totals of the day. */
interface DaySummaryScreen {
  kind: 'daySummary';
  data: {
    day: string;
    brand: string | null;
    location: { id: string; name: string };
    revenue: string; // «1 240,00 BYN»
    visits: number;
    newClients: number;
    cancelled: number;
    tomorrow: {
      bookings: number;
      loadPercent: number;
      requests: number;
    } | null; // null - closed; requests: 0 when the person may not answer them
    canInvite: boolean;
  };
}

/** The end of a request to the AI. */
interface AnswerScreen {
  kind: 'answer';
  data: {
    request: string;
    markdown: string;
    choices: string[]; // up to 6 buttons, `choice.index` is the place
    brand: string; // of the records
    records: { kind: 'booking' | 'client'; id: string; label: string }[]; // up to 5 the answer names, buttons that open them
    copy: { label: string; text: string } | null; // a message for a client, up to 256 characters, not a part of `markdown`
    link: { label: string; url: string } | null; // the page of the cabinet for what the AI does not do
  };
}
interface AnswerStoppedScreen {
  kind: 'answerStopped';
  data: {};
}
interface AnswerFailedScreen {
  kind: 'answerFailed';
  data: { request: string }; // for `retry`
}

/** What the AI offers to do; the same view answers a press under it. */
interface ActionScreen {
  kind: 'action';
  data: {
    id: string;
    state: 'waiting' | 'expired' | 'unclear' | 'final';
    text: CardText;
    notice: string | null; // «Клиент узнает о записи из SMS»
    confirm: { label: string; danger: boolean }[]; // empty unless `waiting`
    other: { label: string; request: string } | null; // «Другое время»: `choice` `{ requestId: request, index: 0 }`
    drop: string; // «Не записывать»
    next: { label: string; request: string; index: number } | null; // `final`: the rest of the request, a `choice`
  };
}

/** To the previous chat after another Telegram was connected. */
interface ReplacedScreen {
  kind: 'replaced';
  data: { account: string; url: string };
}
```

`replaced` has no card: the old link and its cards are deleted, so the job itself carries the chat and the text.

## Inside crm-core

`TelegramModule` owns `TelegramLink`, `TelegramLinkToken`, `TelegramCard` and does not know how notifications,
bookings and answers of the AI are made: it shows them, and what is left of the AI allowance. Owners of a kind register a builder and create cards:

```ts
telegramCards.registerBuilder(kind, builder); // in onModuleInit of the owner
telegramCards.liveLinks(userIds): Promise<Map<userId, TelegramRecipient>>;
telegramCards.create(drafts, tx): Promise<number>; // rows and jobs in one transaction, a repeated dedupeKey is skipped
telegramCards.open(draft, messageId): Promise<void>; // what the person opened, in the message of the button
telegramCards.refreshBooking(bookingId, tx): Promise<void>; // jobs for open cards of the booking, not sent yet too
telegramCards.showDraft(userId, draftId, text): Promise<void>; // the growing message, past the queue
telegramCards.findOwn(cardId, userId): Promise<TelegramCard | null>; // null: someone else's, deleted, opened and closed since, or the link is dead
```

A card is sent and edited by one job at a time (queue `telegram-card`, the key is the card). The job builds the view again
and does nothing when its hash is the one shown. Without `messageId` it closes the card instead of sending it when the link
is dead, `expiresAt` has passed, the business is closed or `build` gave null; a sent card stays as it is, unless its
builder has `withdrawn`: what is left in the chat of a dead link. A builder with
`sendsWhenClosed` lets a card of a closed business through: the notice about the subscription, a card the person asked for, the end
of a request to the AI. The notices about the AI are not sent then.

`closed` of a business in the session is `BillingFacade.closedReason(brandId)`.

Interfaces are in `src/modules/telegram/interfaces`.
