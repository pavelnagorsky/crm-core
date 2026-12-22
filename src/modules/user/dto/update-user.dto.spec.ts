import { ValidationPipe } from '@nestjs/common';
import { UpdateUserDto } from './update-user.dto.js';

describe('Profile update', () => {
  const pipe = new ValidationPipe({ transform: true, whitelist: true });

  it('drops the email: a session alone must not be able to take over the account', async () => {
    const dto = await pipe.transform(
      { firstName: 'Анна', email: 'attacker@example.com' },
      { type: 'body', metatype: UpdateUserDto },
    );
    expect(dto).toEqual({ firstName: 'Анна' });
  });
});
