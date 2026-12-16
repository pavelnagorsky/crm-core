import { ValidationPipe } from '@nestjs/common';
import { BusinessType } from '@prisma/client';
import { CreateBrandDto } from '../../brand/dto/create-brand.dto.js';
import { CreateLocationDto } from './create-location.dto.js';
import { UpdateLocationDto } from './update-location.dto.js';

describe('Location request contracts', () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true });

  it('accepts all advertised types both at creation and editing', async () => {
    for (const businessType of Object.values(BusinessType)) {
      await expect(
        pipe.transform(
          {
            name: 'Location',
            countryCode: 'BY',
            currency: 'BYN',
            timezone: 'Europe/Minsk',
            businessType,
          },
          { type: 'body', metatype: CreateLocationDto },
        ),
      ).resolves.toMatchObject({ businessType });
      await expect(
        pipe.transform(
          { businessType },
          { type: 'body', metatype: UpdateLocationDto },
        ),
      ).resolves.toMatchObject({ businessType });
    }
  });

  it('allows clearing the type and rejects unknown types on editing', async () => {
    await expect(
      pipe.transform(
        { businessType: null },
        { type: 'body', metatype: UpdateLocationDto },
      ),
    ).resolves.toMatchObject({ businessType: null });
    await expect(
      pipe.transform(
        { businessType: 'UNKNOWN' },
        { type: 'body', metatype: UpdateLocationDto },
      ),
    ).rejects.toThrow();
  });

  it.each([CreateLocationDto, UpdateLocationDto])(
    'rejects the removed OTHER type in %s',
    async (metatype) => {
      await expect(
        pipe.transform(
          {
            name: 'Location',
            countryCode: 'BY',
            currency: 'BYN',
            timezone: 'Europe/Minsk',
            businessType: 'OTHER',
          },
          { type: 'body', metatype },
        ),
      ).rejects.toThrow();
    },
  );

  it.each([undefined, null, []])(
    'requires a first location object: %j',
    async (location) => {
      await expect(
        pipe.transform(
          { name: 'Brand', location },
          { type: 'body', metatype: CreateBrandDto },
        ),
      ).rejects.toThrow();
    },
  );

  describe.each([CreateLocationDto, UpdateLocationDto])(
    '%s contacts',
    (metatype) => {
      const base = {
        name: 'Location',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      };
      const fields = [
        'phone',
        'instagram',
        'telegram',
        'whatsapp',
        'website',
        'googleReviewUrl',
        'yandexReviewUrl',
      ];
      const transform = (contacts: Record<string, unknown>) =>
        pipe.transform({ ...base, ...contacts }, { type: 'body', metatype });

      it('leaves omitted fields undefined', async () => {
        const dto = await transform({});
        for (const field of fields) expect(dto[field]).toBeUndefined();
      });

      it.each([null, '', '   '])(
        'clears all contacts with %j',
        async (value) => {
          const dto = await transform(
            Object.fromEntries(fields.map((field) => [field, value])),
          );
          for (const field of fields) expect(dto[field]).toBeNull();
        },
      );

      it.each([42, false, {}, []])(
        'rejects non-string contacts: %j',
        async (value) => {
          for (const field of fields) {
            await expect(transform({ [field]: value })).rejects.toThrow();
          }
        },
      );

      it.each(['+375292332000', '+79991234567', '+77011234567'])(
        'accepts a canonical supported phone: %s',
        async (phone) => {
          await expect(transform({ phone })).resolves.toMatchObject({ phone });
        },
      );

      it.each([
        '+12025550123',
        '+380501234567',
        '+37529233200',
        '+799912345678',
        '80292332000',
        '+375 29 233 20 00',
        'abc',
      ])('rejects a non-canonical or unsupported phone: %s', async (phone) => {
        await expect(transform({ phone })).rejects.toThrow();
      });

      describe.each(['instagram', 'telegram', 'whatsapp', 'website'])(
        '%s',
        (field) => {
          it.each([
            '@studio',
            'studio',
            'https://example.com/studio',
            'http://example.com',
            'HTTPS://example.com',
            'a'.repeat(255),
          ])('trims and preserves owner input: %s', async (value) => {
            await expect(
              transform({ [field]: '  ' + value + '  ' }),
            ).resolves.toMatchObject({ [field]: value });
          });

          it.each([
            'javascript:alert(1)',
            'data:text/html,test',
            'tg://resolve?domain=studio',
            'ftp://example.com',
            'mailto:test@example.com',
            'JaVaScRiPt:alert(1)',
            'a'.repeat(256),
          ])('rejects invalid contact: %s', async (value) => {
            await expect(transform({ [field]: value })).rejects.toThrow();
          });
        },
      );

      describe.each([
        {
          field: 'googleReviewUrl',
          valid: [
            'https://g.page/r/CexampleId_-1/review',
            'https://g.page/r/CexampleId/review/',
            'https://search.google.com/local/writereview?placeid=ChIJexample',
            'https://www.google.com/maps/place/Studio/@53.9,27.5,17z/data=!4m7',
            'https://google.com/maps/place/Studio',
            'HTTPS://G.PAGE/r/CexampleId/review',
          ],
          invalid: [
            'http://g.page/r/CexampleId/review',
            'https://g.page/CexampleId/review',
            'https://g.page/r/CexampleId',
            'https://evilgoogle.com/maps/place/Studio',
            'https://google.com.evil.ru/maps/place/Studio',
            'https://evil.ru/?u=https://g.page/r/CexampleId/review',
            'https://user@g.page/r/CexampleId/review',
            'https://g.page:8443/r/CexampleId/review',
            'https://maps.app.goo.gl/abc123',
            'https://goo.gl/maps/abc123',
            'https://www.google.com/search?q=studio',
            'https://www.google.com/maps/',
            'https://yandex.ru/maps/org/studio/1234567890/',
            'g.page/r/CexampleId/review',
            'javascript:alert(1)',
          ],
        },
        {
          field: 'yandexReviewUrl',
          valid: [
            'https://yandex.ru/maps/org/studio/1234567890/reviews/',
            'https://yandex.ru/maps/org/studio/1234567890',
            'https://www.yandex.ru/maps/org/studio/1234567890/',
            'https://yandex.by/maps/org/studio/1234567890/',
            'https://yandex.kz/maps/org/studio/1234567890/',
            'https://yandex.uz/maps/org/studio/1234567890/',
            'https://yandex.com/maps/org/studio/1234567890/',
            'https://yandex.ru/profile/1234567890',
            'https://yandex.ru/profile/1234567890/',
          ],
          invalid: [
            'http://yandex.ru/maps/org/studio/1234567890/',
            'https://evilyandex.ru/maps/org/studio/1234567890/',
            'https://yandex.ru.evil.com/maps/org/studio/1234567890/',
            'https://evil.com/?u=https://yandex.ru/maps/org/studio/1/',
            'https://user@yandex.ru/maps/org/studio/1234567890/',
            'https://yandex.ru:8443/maps/org/studio/1234567890/',
            'https://yandex.ru/maps/',
            'https://yandex.ru/maps/-/CCUexample',
            'https://yandex.ru/profile/abc',
            'https://yandex.ru/search/?text=studio',
            'https://yandex.fr/maps/org/studio/1234567890/',
            'https://g.page/r/CexampleId/review',
            'yandex.ru/maps/org/studio/1234567890/',
          ],
        },
      ])('$field', ({ field, valid, invalid }) => {
        it.each(valid)('accepts and trims %s', async (value) => {
          await expect(
            transform({ [field]: `  ${value}  ` }),
          ).resolves.toMatchObject({ [field]: value });
        });

        it.each(invalid)('rejects %s', async (value) => {
          await expect(transform({ [field]: value })).rejects.toThrow();
        });

        it('accepts a link up to 2048 characters', async () => {
          const prefix = valid[0].includes('?') ? valid[0] : `${valid[0]}?q=`;
          const value = prefix + 'a'.repeat(2048 - prefix.length);
          await expect(transform({ [field]: value })).resolves.toMatchObject({
            [field]: value,
          });
          await expect(transform({ [field]: value + 'a' })).rejects.toThrow();
        });
      });

      it.each([true, false])('accepts reviewsEnabled %j', async (value) => {
        await expect(
          transform({ reviewsEnabled: value }),
        ).resolves.toMatchObject({ reviewsEnabled: value });
      });

      it.each(['true', 1])(
        'rejects non-boolean reviewsEnabled %j',
        async (value) => {
          await expect(transform({ reviewsEnabled: value })).rejects.toThrow();
        },
      );
    },
  );
});

describe('bookingSlug', () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true });
  const transform = (value: unknown, metatype: unknown) =>
    pipe.transform(
      { name: 'Location', bookingSlug: value },
      { type: 'body', metatype: metatype as never },
    );

  it('trims and lowercases the address on update', async () => {
    await expect(
      transform('  North-Salon ', UpdateLocationDto),
    ).resolves.toMatchObject({ bookingSlug: 'north-salon' });
  });

  it('leaves an omitted address undefined', async () => {
    const dto = await pipe.transform(
      { name: 'Location' },
      { type: 'body', metatype: UpdateLocationDto },
    );
    expect(dto.bookingSlug).toBeUndefined();
  });

  it.each(['', 'a b', 'a--b', '-a', 'a-', 'салон', 'a_b', 'a'.repeat(49), 42, null])(
    'rejects an invalid address: %j',
    async (value) => {
      await expect(transform(value, UpdateLocationDto)).rejects.toThrow();
    },
  );

  it('accepts 48 characters', async () => {
    await expect(
      transform('a'.repeat(48), UpdateLocationDto),
    ).resolves.toMatchObject({ bookingSlug: 'a'.repeat(48) });
  });

  it('is not a field of creation', async () => {
    const dto = await pipe.transform(
      {
        name: 'Location',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
        bookingSlug: 'north-salon',
      },
      { type: 'body', metatype: CreateLocationDto },
    );
    expect(dto).not.toHaveProperty('bookingSlug');
  });
});
