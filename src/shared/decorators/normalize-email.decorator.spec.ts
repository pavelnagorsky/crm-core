import { plainToInstance } from 'class-transformer';
import { LoginDto } from '../../modules/auth/dto/login.dto.js';

describe('NormalizeEmail', () => {
  it('trims and lowercases the email', () => {
    const dto = plainToInstance(LoginDto, {
      email: ' Anna@Example.COM ',
      password: 'secret',
    });
    expect(dto.email).toBe('anna@example.com');
  });

  it('leaves non-string values to validation', () => {
    const dto = plainToInstance(LoginDto, { email: 123, password: 'secret' });
    expect(dto.email).toBe(123);
  });
});
