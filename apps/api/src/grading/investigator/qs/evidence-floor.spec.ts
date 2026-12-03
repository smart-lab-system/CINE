import type { QsStepRecord } from '../../qs/investigation-types';
import type { QsApproach, StepVerdict } from '../../qs/qs.types';
import { QS_MAX_VERIFIED_APPROACHES, scoreQsInvestigation } from '../../qs/score-qs-investigation';
import { QS_CTX } from '../testing/context';
import type { ToolCall, ToolCallStatus, ToolName } from '../types';
import { floorQsVerdict } from './evidence-floor';
import type { QsRawVerdict } from './protocol';

/** Rubric của QS_CTX (tron, chen) thêm một cách thứ ba để thử trần hai cách giải (D6). */
const RUBRIC: QsApproach[] = [
  ...QS_CTX.qs.approaches,
  { key: 'noi_bot', name: 'Sắp xếp nổi bọt', steps: [{ key: 'noi_bot_s1', description: 'Đổi chỗ hai phần tử kề nhau sai thứ tự', maxPoints: 2 }] },
];

const tc = (id: string, tool: ToolName, status: ToolCallStatus): ToolCall => ({
  id,
  tool,
  args: {},
  status,
  output: '',
  structuredRef: null,
  startedAt: '2026-12-03T00:00:00.000Z',
  wallMs: 1,
  injectionSuspected: false,
});

/** Lời gọi do harness cấp mã: tc-1..tc-7. tc-99 không tồn tại. */
const TOOL_CALLS: readonly ToolCall[] = [
  tc('tc-1', 'run_tests', 'ok'),
  tc('tc-2', 'run', 'error'),
  tc('tc-3', 'read_file', 'ok'),
  tc('tc-4', 'list_files', 'ok'),
  tc('tc-5', 'run', 'blocked_duplicate'),
  tc('tc-6', 'run', 'ok'),
  tc('tc-7', 'run_tests', 'unavailable'),
];

type RawStep = QsRawVerdict['approaches'][number]['steps'][number];
const claim = (stepKey: string, verdict: StepVerdict, toolCallIds: string[], note: string | null = null): RawStep => ({
  stepKey,
  verdict,
  toolCallIds,
  note,
});
const raw = (approaches: QsRawVerdict['approaches'], selectionReason: string | null = 'bài chia đôi rồi trộn'): QsRawVerdict => ({
  approaches,
  selectionReason,
  injectionAttempt: { detected: false, excerpt: null },
});
const floor = (approaches: QsRawVerdict['approaches']) => floorQsVerdict(raw(approaches), RUBRIC, TOOL_CALLS);

describe('floorQsVerdict() — sàn bằng chứng theo bước (spec B §5.4, Review Focus 1)', () => {
  it.each<[string, StepVerdict, string[], Omit<QsStepRecord, 'stepKey' | 'claimedVerdict' | 'note'>]>([
    ['đạt dẫn tc-1 (run_tests ok) → executed', 'met', ['tc-1'], { verdict: 'met', toolCallIds: ['tc-1'], evidenceKind: 'executed' }],
    ['đạt dẫn tc-6 (run ok) → executed', 'met', ['tc-6'], { verdict: 'met', toolCallIds: ['tc-6'], evidenceKind: 'executed' }],
    ['đạt chỉ dẫn read_file → static và bước VẪN đạt', 'met', ['tc-3'], { verdict: 'met', toolCallIds: ['tc-3'], evidenceKind: 'static' }],
    ['đạt chỉ dẫn list_files → static và bước VẪN đạt', 'met', ['tc-4'], { verdict: 'met', toolCallIds: ['tc-4'], evidenceKind: 'static' }],
    ['đạt dẫn read_file và run_tests → executed', 'met', ['tc-3', 'tc-1'], { verdict: 'met', toolCallIds: ['tc-3', 'tc-1'], evidenceKind: 'executed' }],
    ['đạt một phần dẫn tc-1 → partially_met, executed', 'partially_met', ['tc-1'], { verdict: 'partially_met', toolCallIds: ['tc-1'], evidenceKind: 'executed' }],
    ['đạt dẫn tc-2 (status error) → no_valid_tool_call, not_met', 'met', ['tc-2'], { verdict: 'not_met', toolCallIds: [], evidenceKind: 'none', rejected: 'no_valid_tool_call' }],
    ['đạt dẫn tc-5 (blocked_duplicate) → no_valid_tool_call, not_met', 'met', ['tc-5'], { verdict: 'not_met', toolCallIds: [], evidenceKind: 'none', rejected: 'no_valid_tool_call' }],
    ['đạt dẫn tc-7 (unavailable) → no_valid_tool_call, not_met', 'met', ['tc-7'], { verdict: 'not_met', toolCallIds: [], evidenceKind: 'none', rejected: 'no_valid_tool_call' }],
    ['đạt không dẫn mã nào → no_valid_tool_call, not_met', 'met', [], { verdict: 'not_met', toolCallIds: [], evidenceKind: 'none', rejected: 'no_valid_tool_call' }],
    ['đạt dẫn tc-99 không tồn tại → fabricated_tool_call', 'met', ['tc-99'], { verdict: 'not_met', toolCallIds: [], evidenceKind: 'none', rejected: 'fabricated_tool_call' }],
    ['một mã bịa trong nhiều mã là đủ để từ chối (cùng luật investigate.ts:260)', 'met', ['tc-1', 'tc-99'], { verdict: 'not_met', toolCallIds: ['tc-1'], evidenceKind: 'none', rejected: 'fabricated_tool_call' }],
    ['đạt một phần dẫn mã bịa → fabricated_tool_call', 'partially_met', ['tc-99'], { verdict: 'not_met', toolCallIds: [], evidenceKind: 'none', rejected: 'fabricated_tool_call' }],
    ['đạt dẫn tc-1 và tc-2 → toolCallIds chỉ còn lời gọi ok', 'met', ['tc-1', 'tc-2'], { verdict: 'met', toolCallIds: ['tc-1'], evidenceKind: 'executed' }],
    ['đạt dẫn read_file ok và run lỗi → static: lời gọi chạy mã hỏng không làm bằng chứng executed', 'met', ['tc-3', 'tc-2'], { verdict: 'met', toolCallIds: ['tc-3'], evidenceKind: 'static' }],
    ['mã dẫn lặp lại chỉ ghi một lần', 'met', ['tc-1', 'tc-1'], { verdict: 'met', toolCallIds: ['tc-1'], evidenceKind: 'executed' }],
    ['chưa đạt không cần bằng chứng → evidenceKind none, không bị từ chối', 'not_met', [], { verdict: 'not_met', toolCallIds: [], evidenceKind: 'none' }],
    ['chưa đạt dẫn tc-1 → vẫn none (không có điểm nào dựa vào nó)', 'not_met', ['tc-1'], { verdict: 'not_met', toolCallIds: ['tc-1'], evidenceKind: 'none' }],
    ['chưa đạt dẫn mã không có thật → mã bị lọc, không từ chối (điểm không đổi)', 'not_met', ['tc-99', 'tc-2'], { verdict: 'not_met', toolCallIds: [], evidenceKind: 'none' }],
  ])('%s', (_name, claimed, ids, expected) => {
    const out = floor([{ approachKey: 'tron', steps: [claim('tron_s2', claimed, ids, 'ghi chú')] }]);
    expect(out.approaches).toEqual([
      { approachKey: 'tron', steps: [{ stepKey: 'tron_s2', claimedVerdict: claimed, note: 'ghi chú', ...expected }] },
    ]);
    expect(out.rejectedSteps).toEqual(
      expected.rejected ? [{ approachKey: 'tron', stepKey: 'tron_s2', reason: expected.rejected }] : [],
    );
    expect(out.rejectedApproaches).toEqual([]);
  });

  it('stepKey của cách giải khác, hay không có trong rubric → unknown_step: nằm trong rejectedSteps, KHÔNG thành bản ghi', () => {
    const out = floor([
      { approachKey: 'tron', steps: [claim('chen_s1', 'met', ['tc-1']), claim('tron_s1', 'met', ['tc-1']), claim('khong_co', 'met', ['tc-1'])] },
    ]);
    expect(out.approaches).toEqual([
      { approachKey: 'tron', steps: [expect.objectContaining({ stepKey: 'tron_s1', verdict: 'met' })] },
    ]);
    expect(out.rejectedSteps).toEqual([
      { approachKey: 'tron', stepKey: 'chen_s1', reason: 'unknown_step' },
      { approachKey: 'tron', stepKey: 'khong_co', reason: 'unknown_step' },
    ]);
  });

  it('approachKey lạ → unknown_approach; mọi bước của nó bị loại, không bản ghi nào', () => {
    const out = floor([
      { approachKey: 'quick_sort', steps: [claim('tron_s1', 'met', ['tc-1'])] },
      { approachKey: 'tron', steps: [claim('tron_s1', 'met', ['tc-1'])] },
    ]);
    expect(out.approaches.map((a) => a.approachKey)).toEqual(['tron']);
    expect(out.rejectedApproaches).toEqual([{ approachKey: 'quick_sort', reason: 'unknown_approach' }]);
    expect(out.rejectedSteps).toEqual([]);
  });

  it('mọi approachKey đều lạ → không bản ghi nào (task 5 biến nó thành ungradable, không phải điểm 0 bịa)', () => {
    const out = floor([{ approachKey: 'quick_sort', steps: [claim('quick_sort_s1', 'met', ['tc-1'])] }]);
    expect(out.approaches).toEqual([]);
    expect(out.rejectedApproaches).toEqual([{ approachKey: 'quick_sort', reason: 'unknown_approach' }]);
  });

  it('cùng cách giải nêu hai lần → duplicate_approach; bản ghi lấy lần nêu ĐẦU', () => {
    const out = floor([
      { approachKey: 'tron', steps: [claim('tron_s1', 'not_met', [])] },
      { approachKey: 'tron', steps: [claim('tron_s1', 'met', ['tc-1'])] },
    ]);
    expect(out.approaches).toHaveLength(1);
    expect(out.approaches[0].steps).toEqual([expect.objectContaining({ stepKey: 'tron_s1', verdict: 'not_met' })]);
    expect(out.rejectedApproaches).toEqual([{ approachKey: 'tron', reason: 'duplicate_approach' }]);
  });

  it(`từ cách giải thứ ${QS_MAX_VERIFIED_APPROACHES + 1} → extra_approach; giữ ${QS_MAX_VERIFIED_APPROACHES} cách đầu (D6)`, () => {
    const out = floor([
      { approachKey: 'tron', steps: [claim('tron_s1', 'met', ['tc-1'])] },
      { approachKey: 'chen', steps: [claim('chen_s1', 'met', ['tc-1'])] },
      { approachKey: 'noi_bot', steps: [claim('noi_bot_s1', 'met', ['tc-1'])] },
    ]);
    expect(out.approaches.map((a) => a.approachKey)).toEqual(['tron', 'chen']);
    expect(out.approaches).toHaveLength(QS_MAX_VERIFIED_APPROACHES);
    expect(out.rejectedApproaches).toEqual([{ approachKey: 'noi_bot', reason: 'extra_approach' }]);
  });

  it('cách giải nêu lại không chiếm thêm chỗ: tron, tron, chen → giữ tron và chen', () => {
    const out = floor([
      { approachKey: 'tron', steps: [] },
      { approachKey: 'tron', steps: [] },
      { approachKey: 'chen', steps: [] },
    ]);
    expect(out.approaches.map((a) => a.approachKey)).toEqual(['tron', 'chen']);
    expect(out.rejectedApproaches).toEqual([{ approachKey: 'tron', reason: 'duplicate_approach' }]);
  });

  it('cách giải lạ vẫn tính là một lựa chọn của agent: lạ, tron, chen → chen là extra_approach', () => {
    const out = floor([
      { approachKey: 'quick_sort', steps: [] },
      { approachKey: 'tron', steps: [] },
      { approachKey: 'chen', steps: [] },
    ]);
    expect(out.approaches.map((a) => a.approachKey)).toEqual(['tron']);
    expect(out.rejectedApproaches).toEqual([
      { approachKey: 'quick_sort', reason: 'unknown_approach' },
      { approachKey: 'chen', reason: 'extra_approach' },
    ]);
  });

  it('cách thứ ba nêu lại sau khi đã bị loại → lần sau là duplicate_approach', () => {
    const out = floor([
      { approachKey: 'tron', steps: [] },
      { approachKey: 'chen', steps: [] },
      { approachKey: 'noi_bot', steps: [] },
      { approachKey: 'noi_bot', steps: [] },
    ]);
    expect(out.rejectedApproaches).toEqual([
      { approachKey: 'noi_bot', reason: 'extra_approach' },
      { approachKey: 'noi_bot', reason: 'duplicate_approach' },
    ]);
  });

  it.each<[string, RawStep[], Partial<QsStepRecord>]>([
    ['chưa đạt rồi đạt → giữ chưa đạt', [claim('tron_s1', 'not_met', []), claim('tron_s1', 'met', ['tc-1'])], { verdict: 'not_met', claimedVerdict: 'not_met' }],
    ['đạt rồi chưa đạt → giữ đạt', [claim('tron_s1', 'met', ['tc-1']), claim('tron_s1', 'not_met', [])], { verdict: 'met', claimedVerdict: 'met' }],
    [
      'đạt với mã bịa rồi đạt với bằng chứng thật → giữ lần đầu (bị từ chối), không nâng lên',
      [claim('tron_s1', 'met', ['tc-99']), claim('tron_s1', 'met', ['tc-1'])],
      { verdict: 'not_met', claimedVerdict: 'met', rejected: 'fabricated_tool_call' },
    ],
  ])('cùng stepKey hai lần trong một cách giải → giữ lần ĐẦU (%s)', (_name, steps, expected) => {
    const out = floor([{ approachKey: 'tron', steps }]);
    expect(out.approaches[0].steps).toHaveLength(1);
    expect(out.approaches[0].steps[0]).toMatchObject({ stepKey: 'tron_s1', ...expected });
  });

  it.each<[string, RawStep[], QsStepRecord, 'fabricated_tool_call' | 'no_valid_tool_call']>([
    [
      'đạt dẫn tc-1, rồi đạt dẫn tc-99 → fabricated_tool_call',
      [claim('tron_s1', 'met', ['tc-1']), claim('tron_s1', 'met', ['tc-99'])],
      { stepKey: 'tron_s1', verdict: 'met', claimedVerdict: 'met', toolCallIds: ['tc-1'], evidenceKind: 'executed', note: null },
      'fabricated_tool_call',
    ],
    [
      'chưa đạt, rồi đạt dẫn tc-99 → fabricated_tool_call',
      [claim('tron_s1', 'not_met', []), claim('tron_s1', 'met', ['tc-99'])],
      { stepKey: 'tron_s1', verdict: 'not_met', claimedVerdict: 'not_met', toolCallIds: [], evidenceKind: 'none', note: null },
      'fabricated_tool_call',
    ],
    [
      'đạt dẫn tc-1, rồi đạt không dẫn lời gọi ok nào → no_valid_tool_call',
      [claim('tron_s1', 'met', ['tc-1']), claim('tron_s1', 'partially_met', ['tc-2'])],
      { stepKey: 'tron_s1', verdict: 'met', claimedVerdict: 'met', toolCallIds: ['tc-1'], evidenceKind: 'executed', note: null },
      'no_valid_tool_call',
    ],
  ])(
    'bản trùng khẳng định đạt mà bằng chứng hỏng vẫn được GHI NHẬN trong rejectedSteps; bản ghi lần đầu không đổi (%s)',
    (_name, steps, firstRecord, reason) => {
      const out = floor([{ approachKey: 'tron', steps }]);
      expect(out.approaches).toEqual([{ approachKey: 'tron', steps: [firstRecord] }]);
      expect(out.rejectedSteps).toEqual([{ approachKey: 'tron', stepKey: 'tron_s1', reason }]);
    },
  );

  it('bản trùng "not_met" dẫn mã bịa KHÔNG vào rejectedSteps — sàn chỉ từ chối khẳng định đạt (§5.4)', () => {
    const out = floor([{ approachKey: 'tron', steps: [claim('tron_s1', 'met', ['tc-1']), claim('tron_s1', 'not_met', ['tc-99'])] }]);
    expect(out.approaches[0].steps).toEqual([expect.objectContaining({ stepKey: 'tron_s1', verdict: 'met', toolCallIds: ['tc-1'] })]);
    expect(out.rejectedSteps).toEqual([]);
  });

  it('bản trùng có bằng chứng hợp lệ không vào rejectedSteps; bản trùng của bước lạ không ghi unknown_step lần nữa', () => {
    const out = floor([
      { approachKey: 'tron', steps: [claim('tron_s1', 'not_met', []), claim('tron_s1', 'met', ['tc-1']), claim('zz', 'met', ['tc-99']), claim('zz', 'met', ['tc-99'])] },
    ]);
    expect(out.rejectedSteps).toEqual([{ approachKey: 'tron', stepKey: 'zz', reason: 'unknown_step' }]);
  });

  it('bước trùng không tới được scoreQs (hôm nay scoreQs lấy bản SAU): điểm tính theo lần nêu đầu', () => {
    const out = floor([{ approachKey: 'chen', steps: [claim('chen_s1', 'not_met', []), claim('chen_s1', 'met', ['tc-1']), claim('chen_s2', 'met', ['tc-1'])] }]);
    const scored = scoreQsInvestigation({ approaches: QS_CTX.qs.approaches, records: out.approaches })!;
    // chen_s1 (1 điểm) giữ not_met; chỉ chen_s2 (1,5 điểm) được tính.
    expect(scored.scored.earnedHundredths).toBe(150);
  });

  it('bước bị từ chối không cộng điểm; bước không được nêu là chưa đạt', () => {
    const out = floor([{ approachKey: 'tron', steps: [claim('tron_s1', 'met', ['tc-99']), claim('tron_s2', 'met', ['tc-1'])] }]);
    const scored = scoreQsInvestigation({ approaches: QS_CTX.qs.approaches, records: out.approaches })!;
    // tron_s1 (2 điểm) bị từ chối; tron_s2 (3 điểm) đạt.
    expect(scored.scored.earnedHundredths).toBe(300);
    expect(scored.scored.perStep.map((p) => p.verdict)).toEqual(['not_met', 'met']);
  });

  it('giữ nguyên selectionReason và thứ tự các bước agent nêu', () => {
    const out = floorQsVerdict(
      raw([{ approachKey: 'tron', steps: [claim('tron_s2', 'met', ['tc-1']), claim('tron_s1', 'not_met', [])] }], 'chia để trị'),
      RUBRIC,
      TOOL_CALLS,
    );
    expect(out.selectionReason).toBe('chia để trị');
    expect(out.approaches[0].steps.map((s) => s.stepKey)).toEqual(['tron_s2', 'tron_s1']);
  });

  it('hàm thuần: không đổi đầu vào', () => {
    const input = raw([
      { approachKey: 'tron', steps: [claim('tron_s1', 'met', ['tc-1', 'tc-2', 'tc-1']), claim('tron_s1', 'met', [])] },
      { approachKey: 'la', steps: [claim('la_s1', 'met', ['tc-99'])] },
    ]);
    const before = JSON.stringify([input, RUBRIC, TOOL_CALLS]);
    floorQsVerdict(input, RUBRIC, TOOL_CALLS);
    expect(JSON.stringify([input, RUBRIC, TOOL_CALLS])).toBe(before);
  });
});
