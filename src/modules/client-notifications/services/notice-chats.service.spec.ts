import { NoticeChats } from './notice-chats.service.js';

function setup() {
  const findForNews = vi.fn().mockResolvedValue({ id: 'chat1' });
  const chats = new NoticeChats(
    { findForNews } as never,
    { getBookingSettings: async () => ({ brandId: 'br1' }) } as never,
  );
  return { chats, findForNews };
}

describe('NoticeChats', () => {
  it('looks by the phone in one form, the client and the booking', async () => {
    const { chats, findForNews } = setup();
    await chats.ofBooking({
      id: 'b1',
      locationId: 'l1',
      clientId: 'c1',
      clientPhone: '+375 29 111-22-33',
    });
    expect(findForNews).toHaveBeenCalledWith(
      'br1',
      { phone: '+375291112233', clientId: 'c1', bookingId: 'b1' },
      undefined,
    );
  });

  it('a booking not written yet and a client without a phone', async () => {
    const { chats, findForNews } = setup();
    await chats.ofBooking({
      id: null,
      locationId: 'l1',
      clientId: 'c1',
      clientPhone: null,
    });
    expect(findForNews.mock.calls[0][1]).toEqual({
      phone: null,
      clientId: 'c1',
      bookingId: undefined,
    });
  });
});
