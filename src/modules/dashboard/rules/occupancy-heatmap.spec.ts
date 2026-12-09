import { occupancyHeatmap } from './occupancy-heatmap.js';

const metric = (capacityMinutes: number, bookedMinutes: number) => ({
  capacityMinutes,
  bookedMinutes,
  pct: 0,
  closed: false,
});

describe('occupancyHeatmap', () => {
  const heatmap = occupancyHeatmap({
    '1-10': metric(60, 30),
    '1-11': metric(60, 60),
    '2-11': metric(120, 0),
  });

  it('shows only the hours somebody works at', () => {
    expect(heatmap.hours).toEqual([10, 11]);
  });

  it('rounds the percent and leaves hours nobody works at empty', () => {
    expect(heatmap.rows[0].cells).toEqual([
      { hour: 10, pct: 50 },
      { hour: 11, pct: 100 },
    ]);
    expect(heatmap.rows[1].cells).toEqual([
      { hour: 10, pct: null },
      { hour: 11, pct: 0 },
    ]);
  });

  it('marks a weekday without working time as closed', () => {
    expect(heatmap.rows.map((row) => row.closed)).toEqual([
      false, false, true, true, true, true, true,
    ]);
    expect(heatmap.rows).toHaveLength(7);
  });
});
