import { describe, expect, it } from 'vitest';
import { validateRegistration } from './validation';

describe('validateRegistration', () => {
  it('accepts a valid customer registration', () => {
    expect(validateRegistration('customer', {
      username: 'customer1',
      password: 'Password1',
      businessName: '',
      owner: '',
      fullName: 'Customer Name',
      mobile: '9999999999',
      address: '',
    })).toEqual({});
  });

  it('requires dealer business details and validates mobile', () => {
    const errors = validateRegistration('dealer', {
      username: 'dealer1',
      password: 'Password1',
      businessName: '',
      owner: '',
      fullName: '',
      mobile: '123',
      address: '',
    });

    expect(errors.businessName).toBeTruthy();
    expect(errors.owner).toBeTruthy();
    expect(errors.address).toBeTruthy();
    expect(errors.mobile).toBeTruthy();
  });
});
