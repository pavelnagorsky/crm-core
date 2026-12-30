import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ChangePasswordDto } from './change-password.dto.js';

describe('ChangePasswordDto', () => {
  const invalid = async (body: object) =>
    (await validate(plainToInstance(ChangePasswordDto, body))).map(
      ({ property }) => property,
    );
  const password = 'NewPassword2';

  it('takes the current password or a code', async () => {
    expect(await invalid({ password, currentPassword: 'old' })).toEqual([]);
    expect(await invalid({ password, code: '123456' })).toEqual([]);
  });

  it('needs one of them', async () => {
    expect(await invalid({ password })).toEqual(['currentPassword']);
    expect(await invalid({ password, currentPassword: '' })).toEqual([
      'currentPassword',
    ]);
    expect(await invalid({ password, code: '12ab' })).toEqual(['code']);
  });

  it('checks the new password by the common rule', async () => {
    const currentPassword = 'old';
    for (const weak of ['Short1', 'nocapitals1', 'NoDigitsHere', undefined])
      expect(await invalid({ currentPassword, password: weak })).toEqual([
        'password',
      ]);
  });
});
