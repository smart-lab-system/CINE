import { qsRecord, qsStoredWith, largestProductApproaches } from '../decision/testing/qs-result';
import { readStoredInvestigation } from './stored-investigation';

describe('readStoredInvestigation()', () => {
  it('hồ sơ cũ không có field challenge vẫn đọc được (bước 6 thêm SAU)', () => {
    const legacy = { version: 1, result: { kind: 'ungradable', ungradable: { class: 'system', reason: 'x' } }, rulesSeen: [], ruleTable: [], modelCeiling: 1 };
    expect(() => readStoredInvestigation(legacy)).not.toThrow();
    expect(readStoredInvestigation(legacy).challenge).toBeUndefined();
  });
});

/** Hồ sơ đi qua cột jsonb: khoá `undefined` rơi mất, như khi đọc lại từ DB. */
const roundTrip = <T>(x: T): unknown => JSON.parse(JSON.stringify(x));

describe('readStoredInvestigation() — khối qs của rubric theo câu hỏi (spec B, task 8)', () => {
  it('hồ sơ rubric chung cũ (không có khoá qs) đọc nguyên, không thêm khoá qs (Review Focus 4)', () => {
    const legacy = roundTrip({
      version: 1,
      result: { kind: 'ungradable', ungradable: { class: 'system', reason: 'x' } },
      rulesSeen: [{ ruleKey: 'sai_bien', checkedBy: 'machine' }],
      ruleTable: [{ ruleKey: 'sai_bien', checkedBy: 'machine' }],
      modelCeiling: 0.8,
      challenge: null,
    });
    const read = readStoredInvestigation(legacy);
    expect(read).toEqual(legacy);
    expect('qs' in read).toBe(false);
  });

  it('hồ sơ QS hợp lệ, chưa phản biện (challenge null) → đọc được, khối qs giữ nguyên', () => {
    const stored = roundTrip(qsStoredWith());
    const read = readStoredInvestigation(stored);
    expect(read).toEqual(stored);
    expect(read.qs?.version).toBe(1);
    expect(read.qs?.challenge).toBeNull();
  });

  it('hồ sơ QS có phản biện (perStep, caseNotes là mảng) và mục bị từ chối → đọc được', () => {
    const sw = largestProductApproaches()[0];
    const stored = roundTrip(
      qsStoredWith({
        approaches: [qsRecord(sw, 'met')],
        rejectedApproaches: [{ approachKey: 'la', reason: 'unknown_approach' }],
        rejectedSteps: [{ approachKey: sw.key, stepKey: 'sw_x', reason: 'unknown_step' }],
        challenge: {
          perStep: [{ approachKey: sw.key, stepKey: sw.steps[0].key, status: 'confirmed', toolCallIds: ['tinh_dung-tc-1'] }],
          caseNotes: [{ lens: 'bo_sot', suspected: false, concluded: true, note: 'không bỏ sót' }],
        },
      }),
    );
    expect(readStoredInvestigation(stored)).toEqual(stored);
  });

  it('qs là JSON null → coi như vắng mặt (hồ sơ thiếu dữ liệu bước), không ném', () => {
    const stored = { ...(roundTrip(qsStoredWith({ qs: null })) as object), qs: null };
    const read = readStoredInvestigation(stored);
    expect(read.qs).toBeUndefined();
    expect('qs' in read).toBe(false);
  });

  const valid = () => roundTrip(qsStoredWith()) as { qs: Record<string, unknown> } & Record<string, unknown>;
  const withQs = (patch: (qs: Record<string, unknown>) => unknown) => {
    const s = valid();
    return { ...s, qs: patch(s.qs) };
  };
  const without = (o: Record<string, unknown>, key: string) => {
    const copy = { ...o };
    delete copy[key];
    return copy;
  };
  it.each<[string, () => unknown]>([
    ['qs: { version: 2 }', () => ({ ...valid(), qs: { version: 2 } })],
    ['qs.version là 2, còn lại đúng khuôn', () => withQs((qs) => ({ ...qs, version: 2 }))],
    ['qs là chuỗi', () => ({ ...valid(), qs: 'qs' })],
    ['approaches không phải mảng', () => withQs((qs) => ({ ...qs, approaches: { sliding_window: [] } }))],
    ['approaches vắng mặt', () => withQs((qs) => without(qs, 'approaches'))],
    ['một cách giải thiếu mảng bước', () => withQs((qs) => ({ ...qs, approaches: [{ approachKey: 'sliding_window' }] }))],
    ['một cách giải thiếu khoá', () => withQs((qs) => ({ ...qs, approaches: [{ steps: [] }] }))],
    ['rejectedApproaches không phải mảng', () => withQs((qs) => ({ ...qs, rejectedApproaches: null }))],
    ['rejectedSteps không phải mảng', () => withQs((qs) => ({ ...qs, rejectedSteps: 'không' }))],
    ['challenge vắng mặt (không null, không đối tượng)', () => withQs((qs) => without(qs, 'challenge'))],
    ['challenge.perStep không phải mảng', () => withQs((qs) => ({ ...qs, challenge: { perStep: {}, caseNotes: [] } }))],
    ['challenge.caseNotes không phải mảng', () => withQs((qs) => ({ ...qs, challenge: { perStep: [], caseNotes: null } }))],
    ['challenge là mảng', () => withQs((qs) => ({ ...qs, challenge: [] }))],
  ])('qs sai khuôn (%s) → ném như hồ sơ sai khuôn hôm nay', (_label, build) => {
    expect(() => readStoredInvestigation(build())).toThrow(/không đúng khuôn/);
  });
});
