import { describe, expect, it } from 'vitest';
import { generateIdentities, mssvPrefixError } from './mock-identities';

describe('generateIdentities', () => {
  it('keeps the MSSVTEST default when no prefix is given', () => {
    const ids = generateIdentities(3, undefined);
    expect(ids.map((i) => i.studentId)).toEqual(['MSSVTEST01', 'MSSVTEST02', 'MSSVTEST03']);
  });

  it('builds 8-digit MSSVs from a 6-digit prefix, matching a roster', () => {
    const ids = generateIdentities(20, '200000');
    expect(ids[0]).toEqual({ fullName: 'Sinh viên test 01', studentId: '20000001' });
    expect(ids[19].studentId).toBe('20000020');
    for (const id of ids) {
      expect(id.studentId).toMatch(/^\d{8}$/);
    }
  });

  it('reaches 20000099 at count 99, the largest count that keeps 8 digits', () => {
    const ids = generateIdentities(99, '200000');
    expect(ids[98].studentId).toBe('20000099');
    for (const id of ids) {
      expect(id.studentId).toHaveLength(8);
    }
  });
});

describe('mssvPrefixError', () => {
  it('accepts exactly six digits', () => {
    expect(mssvPrefixError('200000', 40)).toBeNull();
  });

  it('rejects a prefix that is not six digits', () => {
    expect(mssvPrefixError('20000', 5)).not.toBeNull();
    expect(mssvPrefixError('2000001', 5)).not.toBeNull();
    expect(mssvPrefixError('20000a', 5)).not.toBeNull();
  });

  it('rejects more than 99 machines, since the suffix is two digits and 100 would give 9 digits', () => {
    expect(mssvPrefixError('200000', 99)).toBeNull();
    expect(mssvPrefixError('200000', 100)).toContain('tối đa 99');
  });
});
