import { describe, expect, it } from 'vitest';
import { ApiError, errorMessage, isApiError } from '@/api/errors';

describe('ApiError', () => {
  it('carries the status, code, message and field errors', () => {
    const error = new ApiError(400, 'VALIDATION', 'Check the form.', { question: 'Too short' });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ApiError');
    expect(error).toMatchObject({ status: 400, code: 'VALIDATION', message: 'Check the form.', fields: { question: 'Too short' } });
  });

  it('is told apart from other errors', () => {
    expect(isApiError(new ApiError(404, 'NOT_FOUND', 'Gone'))).toBe(true);
    expect(isApiError(new Error('Gone'))).toBe(false);
    expect(isApiError({ status: 404, code: 'NOT_FOUND' })).toBe(false);
  });
});

describe('the message shown to the user', () => {
  it("uses the API's message", () => {
    expect(errorMessage(new ApiError(409, 'MENTOR_FULL', 'Meera has no free places.'))).toBe('Meera has no free places.');
  });

  it("uses any other error's message", () => {
    expect(errorMessage(new Error('Offline'))).toBe('Offline');
  });

  it('falls back to a generic message for anything else', () => {
    const generic = 'Something went wrong. Please try again.';
    expect(errorMessage(new Error(''))).toBe(generic);
    expect(errorMessage('boom')).toBe(generic);
    expect(errorMessage(undefined)).toBe(generic);
  });
});
