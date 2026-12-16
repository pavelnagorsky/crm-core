import { BookingChannelEvent } from '../enums/booking-channel-event.enum.js';
import { ChannelTotalField } from '../enums/channel-total-field.enum.js';
import { ChannelEventInput } from '../interfaces/channel-event-input.interface.js';
import { ChannelEventTarget } from '../interfaces/channel-event-target.interface.js';

/**
 * Where an event is counted (docs/booking-network-tech.md, 2.7). The funnel of every location
 * starts when its form opens: the root of a network channel counts only in the channel totals,
 * a location pick counts as a view of the picked location.
 */
export function channelEventTarget(input: ChannelEventInput): ChannelEventTarget {
  const { event, locationId, network, anchorId } = input;
  switch (event) {
    case BookingChannelEvent.VIEW:
    case BookingChannelEvent.FORM_OPEN: {
      const total =
        event === BookingChannelEvent.VIEW
          ? ChannelTotalField.VIEWS
          : ChannelTotalField.FORM_OPENS;
      const at = locationId ?? (network ? null : anchorId);
      return { total, traffic: at ? { locationId: at, event } : null };
    }
    case BookingChannelEvent.BRANCH_SELECT:
      return {
        total: ChannelTotalField.BRANCH_SELECTS,
        traffic: locationId
          ? { locationId, event: BookingChannelEvent.VIEW }
          : null,
      };
    case BookingChannelEvent.SERVICE_SELECT:
    case BookingChannelEvent.SLOT_SELECT:
      return { total: null, traffic: { locationId: locationId ?? anchorId, event } };
  }
}
