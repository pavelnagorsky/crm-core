import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MoneyUtils } from '../../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../../shared/time/time.utils.js';
import { AnalyticsWeekService } from '../../../../dashboard/services/analytics-week.service.js';
import {
  calendarDayText,
  periodText,
} from '../../../../../shared/time/date-text.js';
import { moneyText } from '../../../format/money-text.js';
import { CabinetLinks } from '../../../services/cabinet-links.service.js';
import { ReportSection } from '../enums/report-section.enum.js';
import { ReportDay } from '../interfaces/report-day.interface.js';
import { ReportRequest } from '../interfaces/report-request.interface.js';
import { ReportSectionReader } from '../interfaces/report-section-reader.interface.js';
import { countWord } from '../report-text.js';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

/** A day with less free time is not worth filling, as on the week card. */
const FREE_MIN_MINUTES = 60;

/** «Неделя» of the location home: earned so far, booked ahead, against a usual week, free time left. */
@Injectable()
export class WeekReportSection implements ReportSectionReader {
  readonly section = ReportSection.WEEK;

  constructor(
    private readonly week: AnalyticsWeekService,
    private readonly links: CabinetLinks,
  ) {}

  async read({ location, ctx }: ReportRequest): Promise<string[]> {
    const week = await this.week.read(location.id, ctx.now);
    const { currency, days } = week;
    const tz = location.timezone;
    const today = TimeUtils.zonedDateStr(ctx.now, tz);
    const money = (value: Prisma.Decimal) => moneyText(value, currency);
    const sum = (pick: (day: (typeof days)[number]) => Prisma.Decimal) =>
      days.reduce((total, day) => total.plus(pick(day)), MoneyUtils.decimal(0));
    const earned = sum((day) => day.earned);
    const booked = sum((day) => day.booked);
    const expected = earned.plus(booked);
    const sunday = days[days.length - 1].date;
    const free = days.flatMap((day, index) =>
      day.date >= today && day.freeMinutes >= FREE_MIN_MINUTES
        ? [`${WEEKDAYS[index]} ${Math.floor(day.freeMinutes / 60)} ч`]
        : [],
    );
    return [
      `${location.name}, неделя ${periodText(days[0].date, TimeUtils.addDaysStr(sunday, 1), tz, ctx.now)}. Неделя ещё идёт: считаем по сегодня, а дальше - то, на что уже записаны.`,
      `Заработано: ${money(earned)}. Выручка дней по сегодня: услуги, товары, сертификаты и абонементы.`,
      `Уже записано: ${money(booked)}. Услуги в записях, которые ждут визита, с сегодня до воскресенья.`,
      `Ожидаем за неделю: ${money(expected)}.`,
      this.usualLine(week.usual, expected, money),
      ...days.map((day, index) =>
        this.dayLine(day, index, today, tz, ctx.now, money),
      ),
      free.length
        ? `Свободно у сотрудников: ${free.join(', ')}.`
        : 'Свободных окон на этой неделе почти нет.',
      this.links.check(this.links.location(location.id)),
    ];
  }

  private usualLine(
    usual: { amount: Prisma.Decimal; weeks: number } | null,
    expected: Prisma.Decimal,
    money: (value: Prisma.Decimal) => string,
  ): string {
    if (!usual)
      return 'Сравнение с обычной неделей появится после первой полной недели.';
    const amount = usual.amount;
    const diff = expected.minus(amount);
    const change = diff.abs().lessThan(0.005)
      ? 'столько же'
      : `на ${money(diff.abs())} ${diff.isNegative() ? 'меньше' : 'больше'}`;
    const average =
      usual.weeks < 4
        ? ` В среднем за ${countWord(usual.weeks, 'неделю', 'недели', 'недель')}.`
        : ` В среднем за 4 полные недели до этой.`;
    return `Обычно ${money(amount)}: ожидаем ${change}.${average}`;
  }

  private dayLine(
    day: ReportDay,
    index: number,
    today: string,
    tz: string,
    now: Date,
    money: (value: Prisma.Decimal) => string,
  ): string {
    const label = `${WEEKDAYS[index]}, ${calendarDayText(day.date, tz, now)}`;
    if (day.date < today) return `${label}: заработано ${money(day.earned)}.`;
    if (day.date > today)
      return day.booked.isZero()
        ? `${label}: записей пока нет.`
        : `${label}: записано ${money(day.booked)}.`;
    return `${label}, сегодня: заработано ${money(day.earned)}, записано ещё ${money(day.booked)}.`;
  }
}
