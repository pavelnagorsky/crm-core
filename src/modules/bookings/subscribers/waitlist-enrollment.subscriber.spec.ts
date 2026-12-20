import { WaitlistEnrollmentSubscriber } from './waitlist-enrollment.subscriber.js';

function setup() {
  const enrollment = { enroll: vi.fn().mockResolvedValue(undefined) };
  return {
    enrollment,
    subscriber: new WaitlistEnrollmentSubscriber(enrollment as never),
  };
}

describe('WaitlistEnrollmentSubscriber', () => {
  it('a participant booking that changed enrolls the waitlist of its session', async () => {
    const { subscriber, enrollment } = setup();
    await subscriber.onBookingChanged({
      data: { before: { groupSessionId: 's1' } },
    } as never);
    expect(enrollment.enroll).toHaveBeenCalledExactlyOnceWith('s1');
  });

  it('a booking outside group sessions enrolls nobody', async () => {
    const { subscriber, enrollment } = setup();
    await subscriber.onBookingChanged({
      data: { before: { groupSessionId: null } },
    } as never);
    expect(enrollment.enroll).not.toHaveBeenCalled();
  });

  it('a changed session or waitlist enrolls by the session key', async () => {
    const { subscriber, enrollment } = setup();
    await subscriber.onSessionChanged({ data: { sessionId: 's2' } } as never);
    expect(enrollment.enroll).toHaveBeenCalledExactlyOnceWith('s2');
  });
});
