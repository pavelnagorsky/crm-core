import { GroupSeries } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { GroupSeriesState } from '../interfaces/group-series-state.interface.js';

export function toGroupSeriesState(series: GroupSeries): GroupSeriesState {
  return {
    status: series.status,
    serviceId: series.serviceId,
    staffId: series.staffId,
    weekdays: series.weekdays,
    startMinute: series.startMinute,
    durationMinutes: series.durationMinutes,
    seats: series.seats,
    endsOn: series.endsOn ? TimeUtils.dateOnlyStr(series.endsOn) : null,
  };
}
