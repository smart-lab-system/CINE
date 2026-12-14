import { confirmVerdict, parseConfirmKey, QS_CONFIRM_KEY_PREFIX, type ConfirmCandidate } from './review-group-confirm';

const C1 = 'c0000000-0000-4000-8000-000000000001';

/** Bài đủ điều kiện: gắn cờ, đường điều tra, rubric chung, không chấm thủ công, chấm được, có lượt tính mang điểm, nằm trong nhóm. */
function eligible(over: Partial<ConfirmCandidate> = {}): ConfirmCandidate {
  return {
    status: 'flagged_for_review',
    pipeline: 'investigator',
    rubricKind: 'qa',
    ungradableClass: null,
    hasManualScore: false,
    latestComputation: { id: C1, score: '8.50' },
    inGroup: true,
    ...over,
  };
}

describe('confirmVerdict', () => {
  it('bài đủ điều kiện → xác nhận, trỏ lượt tính mới nhất', () => {
    expect(confirmVerdict(eligible())).toEqual({ kind: 'confirm', computationId: C1 });
  });

  it.each(['auto_approved', 'audit_pending', 'teacher_reviewed', 'finalized', 'exported', 'ai_grading', 'ai_graded'])(
    'trạng thái %s → not_flagged',
    (status) => {
      expect(confirmVerdict(eligible({ status }))).toEqual({ kind: 'skip', reason: 'not_flagged' });
    },
  );

  it('bài một-phát → not_investigator', () => {
    expect(confirmVerdict(eligible({ pipeline: 'one_shot', latestComputation: null }))).toEqual({
      kind: 'skip',
      reason: 'not_investigator',
    });
  });

  it('có dòng chấm thủ công → has_manual', () => {
    expect(confirmVerdict(eligible({ hasManualScore: true }))).toEqual({ kind: 'skip', reason: 'has_manual' });
  });

  it('lớp không chấm được → ungradable, kể cả khi chưa có lượt tính nào', () => {
    expect(confirmVerdict(eligible({ ungradableClass: 'system' }))).toEqual({ kind: 'skip', reason: 'ungradable' });
    expect(confirmVerdict(eligible({ ungradableClass: 'submission', latestComputation: null }))).toEqual({
      kind: 'skip',
      reason: 'ungradable',
    });
  });

  it('lượt tính mới nhất dưới sàn (điểm null) → ungradable', () => {
    expect(confirmVerdict(eligible({ latestComputation: { id: C1, score: null } }))).toEqual({
      kind: 'skip',
      reason: 'ungradable',
    });
  });

  it('chưa có lượt tính → no_computation', () => {
    expect(confirmVerdict(eligible({ latestComputation: null }))).toEqual({ kind: 'skip', reason: 'no_computation' });
  });

  it('đủ điều kiện nhưng không thuộc nhóm → other_group (người gọi từ chối cả lô)', () => {
    expect(confirmVerdict(eligible({ inGroup: false }))).toEqual({ kind: 'other_group' });
  });

  it('nhiều lý do cùng lúc: báo theo thứ tự trạng thái → đường → chấm thủ công → không chấm được → không lượt tính', () => {
    const all = { ungradableClass: 'system', hasManualScore: true, latestComputation: null, inGroup: false };
    expect(confirmVerdict(eligible({ ...all, status: 'teacher_reviewed', pipeline: 'one_shot' }))).toMatchObject({ reason: 'not_flagged' });
    expect(confirmVerdict(eligible({ ...all, pipeline: 'one_shot' }))).toMatchObject({ reason: 'not_investigator' });
    expect(confirmVerdict(eligible(all))).toMatchObject({ reason: 'has_manual' });
    expect(confirmVerdict(eligible({ ...all, hasManualScore: false }))).toMatchObject({ reason: 'ungradable' });
    expect(confirmVerdict(eligible({ latestComputation: null, inGroup: false }))).toMatchObject({ reason: 'no_computation' });
  });

  it('bài không đủ điều kiện nằm ngoài nhóm vẫn là skipped, không phải other_group', () => {
    expect(confirmVerdict(eligible({ status: 'finalized', inGroup: false }))).toEqual({ kind: 'skip', reason: 'not_flagged' });
  });
});

/**
 * Rubric theo câu hỏi (spec B §5.9): bài QS không có lỗi để gom nhóm, nên không thuộc nhóm lỗi nào; nó chỉ được xác
 * nhận qua khoá `qs:<id>` của chính nó (nhóm một bài, `inGroup` đúng với đúng bài đó).
 */
describe('confirmVerdict - bài rubric theo câu hỏi', () => {
  const qs = (over: Partial<ConfirmCandidate> = {}) => eligible({ rubricKind: 'qs', ...over });

  it('bài QS gắn cờ đi qua khoá nhóm thường (nằm ngoài nhóm) → other_group: người gọi từ chối cả lô', () => {
    expect(confirmVerdict(qs({ inGroup: false }))).toEqual({ kind: 'other_group' });
  });

  it('bài QS gắn cờ ngoài nhóm vẫn là other_group dù vướng lý do bỏ qua khác - không bị bỏ qua im lặng', () => {
    for (const over of [
      { hasManualScore: true },
      { ungradableClass: 'system' },
      { latestComputation: null },
      { latestComputation: { id: C1, score: null } },
      { pipeline: 'one_shot', latestComputation: null },
    ] satisfies Partial<ConfirmCandidate>[]) {
      expect(confirmVerdict(qs({ ...over, inGroup: false }))).toEqual({ kind: 'other_group' });
    }
  });

  it('bài QS đã rời flagged_for_review → not_flagged như mọi bài, kể cả khi ngoài nhóm (không có gì để xác nhận)', () => {
    expect(confirmVerdict(qs({ status: 'teacher_reviewed', inGroup: false }))).toEqual({ kind: 'skip', reason: 'not_flagged' });
    expect(confirmVerdict(qs({ status: 'finalized' }))).toEqual({ kind: 'skip', reason: 'not_flagged' });
  });

  it('bài QS trong nhóm một bài của chính nó → qua đủ các cửa như bài rubric chung', () => {
    expect(confirmVerdict(qs())).toEqual({ kind: 'confirm', computationId: C1 });
    expect(confirmVerdict(qs({ hasManualScore: true }))).toEqual({ kind: 'skip', reason: 'has_manual' });
    expect(confirmVerdict(qs({ ungradableClass: 'submission' }))).toEqual({ kind: 'skip', reason: 'ungradable' });
    expect(confirmVerdict(qs({ latestComputation: { id: C1, score: null } }))).toEqual({ kind: 'skip', reason: 'ungradable' });
    expect(confirmVerdict(qs({ latestComputation: null }))).toEqual({ kind: 'skip', reason: 'no_computation' });
    expect(confirmVerdict(qs({ pipeline: 'one_shot', latestComputation: null }))).toEqual({ kind: 'skip', reason: 'not_investigator' });
  });

  it('bài rubric chung: loại rubric không đổi thứ tự lý do - ngoài nhóm mà vướng lý do bỏ qua vẫn là skipped', () => {
    expect(confirmVerdict(eligible({ hasManualScore: true, inGroup: false }))).toEqual({ kind: 'skip', reason: 'has_manual' });
    expect(confirmVerdict(eligible({ inGroup: false }))).toEqual({ kind: 'other_group' });
  });
});

describe('parseConfirmKey', () => {
  const ID = '0a1b2c3d-1111-4111-8111-000000000001';

  it('khoá nhóm lỗi (single, multi, none) đi nguyên, server không tách', () => {
    for (const key of [`${ID}:5e6f7a8b-3333-4333-8333-000000000003`, 'multi', 'none', 'qs']) {
      expect(parseConfirmKey(key)).toEqual({ kind: 'group', key });
    }
  });

  it('qs:<uuid> → nhóm một bài của bài đó; uuid quy về chữ thường', () => {
    expect(QS_CONFIRM_KEY_PREFIX).toBe('qs:');
    expect(parseConfirmKey(`qs:${ID}`)).toEqual({ kind: 'qs', resultId: ID });
    expect(parseConfirmKey(`qs:${ID.toUpperCase()}`)).toEqual({ kind: 'qs', resultId: ID });
  });

  it('qs: mà phần sau không phải uuid → resultId null (không nhóm nào khớp), không đưa chuỗi lạ vào câu SQL', () => {
    for (const key of ['qs:', 'qs:khong-phai-uuid', `qs:${ID}x`, `qs: ${ID}`, `qs:${ID}:${ID}`]) {
      expect(parseConfirmKey(key)).toEqual({ kind: 'qs', resultId: null });
    }
  });
});
