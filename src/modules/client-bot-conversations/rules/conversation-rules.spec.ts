import { ConversationTimer } from '../enums/conversation-timer.enum.js';
import {
  after,
  conversation,
  led,
  NOON,
  SCHEDULE,
} from '../testing/fixtures.js';
import {
  afterClientCall,
  afterClientWords,
  afterStaffReply,
  afterTake,
  closed,
  isLed,
  nextStep,
  otherLeader,
} from './conversation-rules.js';

/** Wednesday 19:50 in Minsk, ten minutes before closing. */
const EVENING = new Date('2026-12-30T16:50:00Z');
const NIGHT = new Date('2026-12-30T20:00:00Z');

describe('who leads the talk', () => {
  it('a waiting question is nobody’s: the bot goes on', () => {
    expect(isLed(conversation(), SCHEDULE, after(1))).toBe(false);
  });

  it('two hours of silence of the client after the answer', () => {
    expect(isLed(led(), SCHEDULE, after(119))).toBe(true);
    expect(isLed(led(), SCHEDULE, after(120))).toBe(false);
  });

  it('an hour from the first unanswered text', () => {
    const state = led({ waitingSince: after(30) });
    expect(isLed(state, SCHEDULE, after(89))).toBe(true);
    expect(isLed(state, SCHEDULE, after(90))).toBe(false);
  });

  it('the bot answers from the closing of the salon', () => {
    const state = led({
      lastStaffAt: after(-30, EVENING),
      waitingSince: EVENING,
    });
    expect(isLed(state, SCHEDULE, after(9, EVENING))).toBe(true);
    expect(isLed(state, SCHEDULE, after(10, EVENING))).toBe(false);
  });

  it('a person who has just written in a closed salon is waited for 15 minutes', () => {
    const state = led({ lastStaffAt: NIGHT, waitingSince: after(2, NIGHT) });
    expect(isLed(state, SCHEDULE, after(14, NIGHT))).toBe(true);
    expect(isLed(state, SCHEDULE, after(15, NIGHT))).toBe(false);
  });
});

describe('what the time does', () => {
  it('a new question: a reminder in 15 minutes, the phone in an hour, then nothing', () => {
    expect(nextStep(conversation(), SCHEDULE)).toEqual({
      timer: ConversationTimer.REMIND,
      at: after(15),
    });
    const reminded = conversation({ remindedAt: after(15) });
    expect(nextStep(reminded, SCHEDULE)).toEqual({
      timer: ConversationTimer.GIVE_PHONE,
      at: after(60),
    });
    expect(
      nextStep({ ...reminded, releasedAt: after(60) }, SCHEDULE),
    ).toBeNull();
  });

  it('a question of the evening is reminded about the next morning', () => {
    expect(
      nextStep(conversation({ waitingSince: after(5, EVENING) }), SCHEDULE),
    ).toEqual({
      timer: ConversationTimer.REMIND,
      at: new Date('2026-12-31T07:10:00Z'),
    });
  });

  it('a led talk closes after two hours of silence', () => {
    expect(nextStep(led(), SCHEDULE)).toEqual({
      timer: ConversationTimer.CLOSE,
      at: after(120),
    });
  });

  it('the hour of a led talk gives the phone, not only the talk back', () => {
    const state = led({ waitingSince: after(30), remindedAt: after(45) });
    expect(nextStep(state, SCHEDULE)).toEqual({
      timer: ConversationTimer.GIVE_PHONE,
      at: after(90),
    });
  });

  it('at the closing the talk goes back to the bot and still waits', () => {
    const state = led({
      lastStaffAt: after(-30, EVENING),
      waitingSince: EVENING,
    });
    expect(nextStep(state, SCHEDULE)).toEqual({
      timer: ConversationTimer.END_LEAD,
      at: after(10, EVENING),
    });
  });

  it('a closed talk has no timers', () => {
    expect(
      nextStep({ ...conversation(), ...closed(NOON) }, SCHEDULE),
    ).toBeNull();
  });
});

describe('what the client changes', () => {
  it('words of a waiting question change nothing', () => {
    expect(afterClientWords(conversation(), SCHEDULE, after(5))).toBeNull();
  });

  it('the first text after an answer starts a wait, the second does not restart it', () => {
    expect(afterClientWords(led(), SCHEDULE, after(5))).toEqual({
      waitingSince: after(5),
      remindedAt: null,
      releasedAt: null,
    });
    expect(
      afterClientWords(led({ waitingSince: after(5) }), SCHEDULE, after(7)),
    ).toBeNull();
  });

  it('a text after two hours is not for the person any more', () => {
    expect(afterClientWords(led(), SCHEDULE, after(121))).toEqual(
      closed(after(121)),
    );
  });

  it('a text in a closed salon goes to the bot, the question waits', () => {
    const state = led({ lastStaffAt: after(-20, NIGHT) });
    expect(afterClientWords(state, SCHEDULE, NIGHT)).toMatchObject({
      status: 'WAITING',
      staffUserId: null,
      waitingSince: NIGHT,
    });
  });

  it('a repeated call after the hour starts the wait anew', () => {
    expect(
      afterClientCall(
        conversation({ releasedAt: after(60) }),
        SCHEDULE,
        after(70),
      ),
    ).toEqual({ waitingSince: after(70), remindedAt: null, releasedAt: null });
    expect(afterClientCall(conversation(), SCHEDULE, after(5))).toBeNull();
  });

  it('a repeated call 15 minutes after the reminder is told to the team again', () => {
    const reminded = conversation({ remindedAt: after(15) });
    expect(afterClientCall(reminded, SCHEDULE, after(29))).toBeNull();
    expect(afterClientCall(reminded, SCHEDULE, after(30))).toEqual({
      remindedAt: after(30),
    });
  });
});

describe('what staff changes', () => {
  it('an answer takes the talk and ends the wait', () => {
    expect(afterStaffReply('maria', NOON)).toMatchObject({
      status: 'HUMAN',
      staffUserId: 'maria',
      lastStaffAt: NOON,
      waitingSince: null,
    });
  });

  it('«Подхватить» leaves the client waiting', () => {
    expect(afterTake('maria', NOON)).not.toHaveProperty('waitingSince');
  });

  it('another person is told who leads, until the lead is over', () => {
    expect(otherLeader(led(), SCHEDULE, 'anna', after(5))).toBe('maria');
    expect(otherLeader(led(), SCHEDULE, 'maria', after(5))).toBeNull();
    expect(otherLeader(led(), SCHEDULE, 'anna', after(121))).toBeNull();
    expect(otherLeader(conversation(), SCHEDULE, 'anna', after(5))).toBeNull();
  });
});
