import { AppException } from '../../../shared/exceptions/app.exception.js';

/** The AppException a call throws, sync or async; fails the test when it throws nothing else. */
export function thrown(call: () => unknown): AppException {
  try {
    call();
  } catch (error) {
    if (error instanceof AppException) return error;
    throw error;
  }
  throw new Error('did not throw');
}

/** As `thrown` for an async call. */
export async function thrownAsync(call: () => Promise<unknown>): Promise<AppException> {
  try {
    await call();
  } catch (error) {
    if (error instanceof AppException) return error;
    throw error;
  }
  throw new Error('did not throw');
}
