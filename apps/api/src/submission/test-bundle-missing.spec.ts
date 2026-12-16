import { countMissingBundles, MissingBundleCandidate } from './test-bundle-missing';

function cand(over: Partial<MissingBundleCandidate> = {}): MissingBundleCandidate {
  return { examSessionId: 's1', deliverableType: 'code_project', language: 'cpp', ...over };
}

describe('countMissingBundles', () => {
  it('cpp và python chưa có gói: mỗi yêu cầu nộp tính một', () => {
    const map = countMissingBundles([cand({ language: 'cpp' }), cand({ language: 'python' })]);

    expect(map.get('s1')).toBe(2);
  });

  it('Java không bao giờ được đếm (không gói thì one_shot)', () => {
    const map = countMissingBundles([cand({ language: 'java' })]);

    expect(map.size).toBe(0);
  });

  it('document, image và code chưa khai ngôn ngữ không được đếm', () => {
    const map = countMissingBundles([
      cand({ deliverableType: 'document', language: 'cpp' }),
      cand({ deliverableType: 'image', language: null }),
      cand({ deliverableType: 'code_project', language: null }),
    ]);

    expect(map.size).toBe(0);
  });

  it('đếm riêng từng phiên, phiên không thiếu không có khoá', () => {
    const map = countMissingBundles([
      cand({ examSessionId: 's1' }),
      cand({ examSessionId: 's1' }),
      cand({ examSessionId: 's2', language: 'java' }),
    ]);

    expect(map.get('s1')).toBe(2);
    expect(map.has('s2')).toBe(false);
  });
});
