import { Injectable } from '@nestjs/common';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { CABINET_PAGES } from '../../assistant-tools/constants/cabinet-pages.js';
import { CabinetPage } from '../../assistant-tools/enums/cabinet-page.enum.js';
import { ToolContext } from '../../assistant-tools/interfaces/tool-context.interface.js';
import { CabinetLinks } from '../../assistant-tools/services/cabinet-links.service.js';
import { AnswerLink } from '../interfaces/answer-link.interface.js';

/** Pages of the cabinet for what the AI does not do: only those the person may open. */
@Injectable()
export class AssistantPagesService {
  constructor(private readonly links: CabinetLinks) {}

  open(ctx: ToolContext): CabinetPage[] {
    return Object.values(CabinetPage).filter(
      (page) => this.locationsOf(page, ctx).length > 0,
    );
  }

  /** Null: which of several locations it is about is not said. */
  link(
    page: CabinetPage,
    ctx: ToolContext,
    locationId?: string,
  ): AnswerLink | null {
    const locations = this.locationsOf(page, ctx);
    const chosen =
      CABINET_PAGES[page].ofBrand || locations.length === 1
        ? locations[0]
        : locations.find((id) => id === locationId);
    return chosen
      ? {
          label: CABINET_PAGES[page].button,
          url: this.links.page(page, {
            brandId: ctx.brandId!,
            locationId: chosen,
          }),
        }
      : null;
  }

  private locationsOf(
    page: CabinetPage,
    { user, brandId, locationIds }: ToolContext,
  ): string[] {
    const { permission } = CABINET_PAGES[page];
    return locationIds.filter((locationId) =>
      hasRequiredPermissions(user, [permission], { brandId, locationId }),
    );
  }
}
