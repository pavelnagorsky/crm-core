import { CabinetPage } from '../../assistant-tools/enums/cabinet-page.enum.js';
import { notHereSpec, readNotHere } from './not-here.js';

const pages = [CabinetPage.SERVICES];

describe('not_here', () => {
  it('says it in the words of the server', () => {
    expect(
      readNotHere({ what: 'изменить цену услуги.', page: 'services' }, pages),
    ).toEqual({
      text: 'Изменить цену услуги здесь нельзя, это делают в Klendo.',
      page: CabinetPage.SERVICES,
      locationId: undefined,
    });
  });

  it('knows only the pages the person may open', () => {
    expect(readNotHere({ what: 'Удалить', page: 'payroll' }, pages)).toBeNull();
    expect(JSON.stringify(notHereSpec(pages))).toContain('"services"');
    expect(JSON.stringify(notHereSpec([]))).not.toContain('"page"');
  });

  it('sends a person without the page to those who have it', () => {
    expect(readNotHere({ what: 'Удалить клиента' }, pages)?.text).toBe(
      'Удалить клиента здесь нельзя. Попросите владельца или администратора: это делают в Klendo.',
    );
    expect(
      readNotHere({ what: 'Удалить клиента' }, Object.values(CabinetPage))
        ?.text,
    ).toBe('Удалить клиента здесь нельзя, это делают в Klendo.');
  });
});
