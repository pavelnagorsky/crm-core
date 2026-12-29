import { MemorySlidingWindowStore } from '../../../../shared/rate-limit/stores/memory-sliding-window.store.js';
import { WHOLE_PHONES_PER_DAY } from '../constants/client-finder.constants.js';
import { ClientPhoneReach } from '../interfaces/client-phone-reach.interface.js';
import { ClientPhoneAccessService } from './client-phone-access.service.js';

const master: ClientPhoneReach = {
  all: false,
  locationIds: [],
  staffIds: ['s-1'],
};

describe('ClientPhoneAccessService', () => {
  it('counts whole numbers of one person in any form, not names and last digits', async () => {
    const service = new ClientPhoneAccessService(
      {} as never,
      new MemorySlidingWindowStore(),
    );
    const forms = ['+375291234567', '8 (029) 123-45-67', '291234567'];
    for (let i = 0; i < WHOLE_PHONES_PER_DAY; i++)
      await expect(
        service.mayTry('olga', forms[i % forms.length], master),
      ).resolves.toBe(true);
    await expect(service.mayTry('olga', forms[0], master)).resolves.toBe(false);
    await expect(service.mayTry('olga', 'Анна', master)).resolves.toBe(true);
    await expect(service.mayTry('olga', '45-67', master)).resolves.toBe(true);
    await expect(service.mayTry('maria', forms[0], master)).resolves.toBe(true);
    // An administrator books people who call all day long.
    await expect(
      service.mayTry('olga', forms[0], { ...master, locationIds: ['loc'] }),
    ).resolves.toBe(true);
  });
});
