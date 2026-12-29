import { Injectable } from '@nestjs/common';
import { TeamBookingDraft, TeamBookingDraftStep } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BookingHistoryReadService } from '../../bookings/services/read/booking-history-read.service.js';
import { ServiceCatalogKind } from '../../services/enums/service-catalog-kind.enum.js';
import {
  FOUND_SERVICES,
  NO_CATEGORY,
  POPULAR_SERVICES,
  SHORT_CATALOG,
} from '../constants/team-bot-booking.constants.js';
import { DraftLastVisitDto } from '../dto/draft-last-visit.dto.js';
import { DraftNamedDto } from '../dto/draft-named.dto.js';
import { DraftServiceDto } from '../dto/draft-service.dto.js';
import { DraftServicesStepDto } from '../dto/draft-services-step.dto.js';
import { DraftContext } from '../interfaces/draft-context.interface.js';
import { DraftExtras } from '../interfaces/draft-extras.interface.js';
import {
  chosenServices,
  DraftService,
  offeredServices,
} from '../rules/draft-services.js';
import { DraftVisits } from './draft-visits.service.js';

/** The steps «Услуга» and «Ещё услуга». */
@Injectable()
export class DraftServiceChoice {
  constructor(
    private readonly history: BookingHistoryReadService,
    private readonly visits: DraftVisits,
  ) {}

  offered(draft: TeamBookingDraft, { catalog }: DraftContext): DraftService[] {
    return offeredServices(
      catalog,
      draft.staffId,
      draft.editing === TeamBookingDraftStep.ADD_SERVICE
        ? chosenServices(catalog, draft.serviceIds)
        : [],
    );
  }

  /** Every typed word starts a word of the title; an exact title goes alone. */
  typed(
    draft: TeamBookingDraft,
    text: string,
    context: DraftContext,
  ): string[] {
    const query = fold(text);
    const words = query.split(' ').filter(Boolean);
    if (!words.length) return [];
    const offered = this.offered(draft, context);
    const exact = offered.filter(({ title }) => fold(title) === query);
    return (
      exact.length
        ? exact
        : offered.filter(({ title }) =>
            words.every((word) => ` ${fold(title)}`.includes(` ${word}`)),
          )
    ).map(({ id }) => id);
  }

  async view(
    draft: TeamBookingDraft,
    context: DraftContext,
    { categoryId, foundServiceIds }: DraftExtras,
  ): Promise<DraftServicesStepDto> {
    const offered = this.offered(draft, context);
    const categories = categoriesOf(offered, context);
    const category = categories.find(({ id }) => id === categoryId) ?? null;
    const isShort = offered.length <= SHORT_CATALOG;
    const isFirst = !category && !foundServiceIds;
    const [lastVisit, popular] = await Promise.all([
      isFirst && draft.editing !== TeamBookingDraftStep.ADD_SERVICE
        ? this.lastVisit(draft, context)
        : null,
      isFirst && !isShort ? this.popular(draft, offered, context) : [],
    ]);
    const listed = foundServiceIds
      ? chosenServices(
          { ...context.catalog, services: offered },
          foundServiceIds.slice(0, FOUND_SERVICES),
        )
      : category
        ? offered.filter((service) => categoryOf(service) === category.id)
        : isShort
          ? offered
          : [];
    return {
      lastVisit,
      popular: popular.map(serviceView),
      categories: isFirst && !isShort ? categories : [],
      category,
      services: listed.map(serviceView),
      totalFound: foundServiceIds?.length ?? null,
    };
  }

  private async lastVisit(
    { clientId, staffId }: TeamBookingDraft,
    context: DraftContext,
  ): Promise<DraftLastVisitDto | null> {
    const visit = clientId && (await this.visits.last(clientId, context));
    if (!visit) return null;
    const isOfMaster =
      !staffId || visit.booking.items.every((item) => item.staffId === staffId);
    if (!isOfMaster) return null;
    return {
      day: TimeUtils.zonedDateStr(
        visit.booking.startAt,
        context.location.timezone,
      ),
      services: chosenServices(context.catalog, visit.serviceIds).map(
        ({ title }) => title,
      ),
      staff:
        context.catalog.staff.find(({ id }) => id === visit.staffId)?.name ??
        null,
    };
  }

  /** Of the chosen master, or of the whole location. */
  private async popular(
    { staffId }: TeamBookingDraft,
    offered: DraftService[],
    { location, now }: DraftContext,
  ): Promise<DraftService[]> {
    const counts = new Map<string, number>();
    for (const row of await this.history.popularServices(location.id, now))
      if (!staffId || row.staffId === staffId)
        for (const { kind, id, count } of row.items)
          if (kind === ServiceCatalogKind.SERVICE)
            counts.set(id, (counts.get(id) ?? 0) + count);
    return offered
      .filter(({ id }) => counts.has(id))
      .sort((a, b) => counts.get(b.id)! - counts.get(a.id)!)
      .slice(0, POPULAR_SERVICES);
  }
}

export const serviceView = ({
  id,
  title,
  durationMinutes,
}: DraftService): DraftServiceDto => ({ id, title, minutes: durationMinutes });

const categoryOf = ({ categoryId }: DraftService) => categoryId ?? NO_CATEGORY;

function categoriesOf(
  offered: DraftService[],
  { catalog }: DraftContext,
): DraftNamedDto[] {
  const used = new Set(offered.map(categoryOf));
  const categories = [
    ...catalog.categories,
    { id: NO_CATEGORY, name: 'Без категории' },
  ].filter(({ id }) => used.has(id));
  return categories.length === 1
    ? [{ ...categories[0], name: 'Все услуги' }]
    : categories;
}

const fold = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[\s,.()-]+/g, ' ');
