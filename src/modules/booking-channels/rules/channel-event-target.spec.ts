import { BookingChannelEvent } from '../enums/booking-channel-event.enum.js';
import { ChannelTotalField } from '../enums/channel-total-field.enum.js';
import { channelEventTarget } from './channel-event-target.js';

const { VIEW, FORM_OPEN, BRANCH_SELECT, SERVICE_SELECT, SLOT_SELECT } = BookingChannelEvent;

describe('channelEventTarget', () => {
  it.each([
    ['root view of a network', VIEW, undefined, true, ChannelTotalField.VIEWS, null],
    ['root form open of a network', FORM_OPEN, undefined, true, ChannelTotalField.FORM_OPENS, null],
    ['view of a one-location channel', VIEW, undefined, false, ChannelTotalField.VIEWS, { locationId: 'anchor', event: VIEW }],
    ['form open of a one-location channel', FORM_OPEN, undefined, false, ChannelTotalField.FORM_OPENS, { locationId: 'anchor', event: FORM_OPEN }],
    ['view of a location address', VIEW, 'b', true, ChannelTotalField.VIEWS, { locationId: 'b', event: VIEW }],
    ['form open at a location', FORM_OPEN, 'b', true, ChannelTotalField.FORM_OPENS, { locationId: 'b', event: FORM_OPEN }],
    ['location pick', BRANCH_SELECT, 'b', true, ChannelTotalField.BRANCH_SELECTS, { locationId: 'b', event: VIEW }],
    ['service pick at a location', SERVICE_SELECT, 'b', true, null, { locationId: 'b', event: SERVICE_SELECT }],
    ['slot pick at a location', SLOT_SELECT, 'b', true, null, { locationId: 'b', event: SLOT_SELECT }],
    ['service pick without a location', SERVICE_SELECT, undefined, false, null, { locationId: 'anchor', event: SERVICE_SELECT }],
    ['slot pick without a location', SLOT_SELECT, undefined, true, null, { locationId: 'anchor', event: SLOT_SELECT }],
  ])('%s', (_, event, locationId, network, total, traffic) => {
    expect(
      channelEventTarget({ event, locationId, network, anchorId: 'anchor' }),
    ).toEqual({ total, traffic });
  });
});
