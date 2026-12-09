import type { QsBreakdown, QsBreakdownStep, QsStepRecord, ResultDetailQs, ToolCallView } from '@/lib/api/grading';
import type { RubricApproachLite } from './qs-view';

/**
 * Dữ liệu mẫu cho test của hồ sơ rubric theo câu hỏi, lấy theo mock-up đã duyệt
 * (docs/superpowers/mockups/2026-12-01-qs-dossier.html): Sliding Window 7 điểm, Brute Force 5 điểm.
 * Chỉ test import file này; không dùng trong mã giao diện.
 */

export const SW_STEPS = [
  { key: 'sw_init', description: 'Khởi tạo biên cửa sổ (i, j)', maxPoints: 1 },
  { key: 'sw_prod', description: 'Khởi tạo biến tích và tích lớn nhất', maxPoints: 1 },
  { key: 'sw_window', description: 'Logic cửa sổ kích thước k: mở rộng và trượt', maxPoints: 2 },
  { key: 'sw_best', description: 'Cập nhật tích lớn nhất khi cửa sổ đạt k', maxPoints: 1 },
  { key: 'sw_slide', description: 'Chia đúng phần tử bên trái khi trượt', maxPoints: 1 },
  { key: 'sw_return', description: 'Trả về tích lớn nhất', maxPoints: 1 },
];

export const BF_STEPS = [
  { key: 'bf_loops', description: 'Vòng lặp lồng nhau xét mọi đoạn con độ dài k', maxPoints: 1 },
  { key: 'bf_prod', description: 'Tính tích từng đoạn con', maxPoints: 1 },
  { key: 'bf_best', description: 'Giữ và cập nhật tích lớn nhất', maxPoints: 1 },
  { key: 'bf_short', description: 'Xử lý mảng ngắn hơn k', maxPoints: 1 },
  { key: 'bf_complexity', description: 'Nêu độ phức tạp O(n·k), O(1)', maxPoints: 1 },
];

export const RUBRIC: RubricApproachLite[] = [
  { key: 'sliding_window', name: 'Sliding Window', maxPoints: 7, steps: SW_STEPS },
  { key: 'brute_force', name: 'Brute Force', maxPoints: 5, steps: BF_STEPS },
];

const rec = (
  stepKey: string,
  verdict: QsStepRecord['verdict'],
  evidenceKind: QsStepRecord['evidenceKind'],
  toolCallIds: string[],
  extra: Partial<QsStepRecord> = {},
): QsStepRecord => ({
  stepKey,
  verdict,
  claimedVerdict: verdict,
  toolCallIds,
  evidenceKind,
  note: null,
  ...extra,
});

const ps = (
  stepKey: string,
  maxHundredths: number,
  earnedHundredths: number,
  verdict: QsBreakdownStep['verdict'],
  evidenceKind: QsBreakdownStep['evidenceKind'],
  toolCallIds: string[],
  extra: Partial<QsBreakdownStep> = {},
): QsBreakdownStep => ({
  stepKey,
  description: RUBRIC.flatMap((a) => a.steps).find((s) => s.key === stepKey)?.description ?? stepKey,
  maxHundredths,
  earnedHundredths,
  verdict,
  claimedVerdict: verdict,
  mentioned: true,
  evidenceKind,
  toolCallIds,
  ...extra,
});

/** Kịch bản A: Sliding Window đạt đủ 7/7; Brute Force được kiểm tra, đạt 2/5. */
export const QS_A: { qs: ResultDetailQs; breakdown: QsBreakdown } = {
  qs: {
    selectionReason: 'Sliding Window có lượt kiểm tra cho cửa sổ kích thước k và cho ca biên.',
    approaches: [
      {
        approachKey: 'sliding_window',
        steps: [
          rec('sw_init', 'met', 'static', ['tc-1'], { note: 'Dòng 10 khai báo i = 0.' }),
          rec('sw_prod', 'met', 'static', ['tc-1']),
          rec('sw_window', 'met', 'executed', ['tc-1', 'tc-2']),
          rec('sw_best', 'met', 'executed', ['tc-2', 'tc-3']),
          rec('sw_slide', 'met', 'static', ['tc-1']),
          rec('sw_return', 'met', 'static', ['tc-1']),
        ],
      },
      {
        approachKey: 'brute_force',
        steps: [
          rec('bf_loops', 'not_met', 'static', ['tc-1'], { note: 'Chỉ có một vòng lặp chính.' }),
          rec('bf_prod', 'not_met', 'static', ['tc-1']),
          rec('bf_best', 'met', 'static', ['tc-1']),
          rec('bf_short', 'met', 'executed', ['tc-3']),
        ],
      },
    ],
    rejectedApproaches: [],
    rejectedSteps: [],
    challenge: null,
  },
  breakdown: {
    selectedApproachKey: 'sliding_window',
    selectionSource: 'code_highest_earned',
    approachMaxHundredths: 700,
    scaleMaxHundredths: 700,
    earnedHundredths: 700,
    problemPointsHundredths: 700,
    candidates: [
      { approachKey: 'sliding_window', earnedHundredths: 700, approachMaxHundredths: 700 },
      { approachKey: 'brute_force', earnedHundredths: 200, approachMaxHundredths: 500 },
    ],
    perStep: [
      ps('sw_init', 100, 100, 'met', 'static', ['tc-1']),
      ps('sw_prod', 100, 100, 'met', 'static', ['tc-1']),
      ps('sw_window', 200, 200, 'met', 'executed', ['tc-1', 'tc-2']),
      ps('sw_best', 100, 100, 'met', 'executed', ['tc-2', 'tc-3']),
      ps('sw_slide', 100, 100, 'met', 'static', ['tc-1']),
      ps('sw_return', 100, 100, 'met', 'static', ['tc-1']),
    ],
  },
};

/**
 * Kịch bản D: Sliding Window bị loại một bước (ghi Đạt, dẫn một lượt không có thật), một bước đạt một phần có phản
 * biện xác nhận, một bước không được xét. Chỉ có một cách được kiểm tra; Brute Force là cách chưa kiểm tra.
 * Điểm đạt 4/7.
 */
export const QS_D: { qs: ResultDetailQs; breakdown: QsBreakdown } = {
  qs: {
    selectionReason: 'Sliding Window đúng về ý tưởng.',
    approaches: [
      {
        approachKey: 'sliding_window',
        steps: [
          rec('sw_init', 'met', 'static', ['tc-1']),
          rec('sw_prod', 'met', 'static', ['tc-1']),
          rec('sw_window', 'partially_met', 'executed', ['tc-1', 'tc-2'], {
            note: 'Dòng 14 nhân lại cả cửa sổ ở mỗi lần trượt.',
          }),
          // Máy chủ chỉ giữ lượt `ok` trong `toolCallIds`: lượt tc-9 không có thật nên bước bị loại không còn lượt nào.
          rec('sw_best', 'not_met', 'none', [], {
            claimedVerdict: 'met',
            rejected: 'fabricated_tool_call',
            note: 'Đạt: dòng 14 chỉ cập nhật best khi cửa sổ đủ k.',
          }),
          rec('sw_return', 'met', 'static', ['tc-1']),
        ],
      },
    ],
    rejectedApproaches: [],
    rejectedSteps: [{ approachKey: 'sliding_window', stepKey: 'sw_best', reason: 'fabricated_tool_call' }],
    challenge: {
      perStep: [
        {
          approachKey: 'sliding_window',
          stepKey: 'sw_window',
          status: 'confirmed',
          toolCallIds: ['tc-1'],
          reason: 'Kiểm lại: dòng 14 đúng là nhân lại cả cửa sổ.',
        },
      ],
      caseNotes: [],
    },
  },
  breakdown: {
    selectedApproachKey: 'sliding_window',
    selectionSource: 'code_highest_earned',
    approachMaxHundredths: 700,
    scaleMaxHundredths: 700,
    earnedHundredths: 400,
    problemPointsHundredths: 700,
    candidates: [{ approachKey: 'sliding_window', earnedHundredths: 400, approachMaxHundredths: 700 }],
    perStep: [
      ps('sw_init', 100, 100, 'met', 'static', ['tc-1']),
      ps('sw_prod', 100, 100, 'met', 'static', ['tc-1']),
      ps('sw_window', 200, 100, 'partially_met', 'executed', ['tc-1', 'tc-2'], { challenge: 'confirmed' }),
      ps('sw_best', 100, 0, 'not_met', 'none', [], { claimedVerdict: 'met', rejected: 'fabricated_tool_call' }),
      ps('sw_slide', 100, 0, 'not_met', 'none', [], { mentioned: false }),
      ps('sw_return', 100, 100, 'met', 'static', ['tc-1']),
    ],
  },
};

/** Phần của một bước nằm ở CẢ bản ghi `qs.approaches[].steps[]` lẫn `breakdown.perStep[]`. */
type SharedStepPatch = Partial<Pick<QsStepRecord, 'verdict' | 'claimedVerdict' | 'toolCallIds' | 'evidenceKind' | 'rejected'>>;

/**
 * Bản sao của `data` với một bước của cách được chấm đã sửa ở CẢ HAI nguồn (bản ghi `qs` và `breakdown.perStep`),
 * và `rejectedSteps` khớp theo. Hai nguồn cùng một kết quả sàn bằng chứng, nên test chỉ sửa một nguồn dễ chạy trên dữ
 * liệu không thể có. Giao diện đọc điểm từ `perStep` và ghi chú từ bản ghi.
 *
 * GIỚI HẠN (không phải mô hình đầy đủ của máy chủ): (1) phản biện bác bỏ chỉ đổi `perStep` (bản ghi giữ lời đạt),
 * hàm này không diễn tả được; (2) không tự giữ các bất biến (bị loại thì not_met, 0 điểm, evidenceKind none) và
 * không tính lại tổng `breakdown.earnedHundredths`; (3) không cho `claimedVerdict` null (máy chủ luôn ghi nó).
 */
export function patchSelectedStep(
  data: { qs: ResultDetailQs; breakdown: QsBreakdown },
  stepKey: string,
  patch: SharedStepPatch & { earnedHundredths?: number },
): { qs: ResultDetailQs; breakdown: QsBreakdown } {
  const next = structuredClone(data);
  const { earnedHundredths, ...shared } = patch;
  const approach = next.qs.approaches.find((a) => a.approachKey === next.breakdown.selectedApproachKey);
  if (approach) approach.steps = approach.steps.map((s) => (s.stepKey === stepKey ? { ...s, ...shared } : s));
  next.breakdown.perStep = next.breakdown.perStep.map((p) =>
    p.stepKey === stepKey ? { ...p, ...shared, ...(earnedHundredths !== undefined ? { earnedHundredths } : {}) } : p,
  );
  if (shared.rejected) {
    next.qs.rejectedSteps = [
      ...next.qs.rejectedSteps.filter((r) => !(r.approachKey === next.breakdown.selectedApproachKey && r.stepKey === stepKey)),
      { approachKey: next.breakdown.selectedApproachKey, stepKey, reason: shared.rejected },
    ];
  }
  return next;
}

/** Lời gọi công cụ của hồ sơ mẫu. `tc-2` là gói test 12 ca, có một ca không đạt. */
export const TOOL_CALLS: ToolCallView[] = [
  {
    id: 'tc-1', tool: 'read_file', args: { path: 'main.cpp' }, status: 'ok', output: '01  #include <bits/stdc++.h>\n02  using namespace std;',
    structuredRef: null, startedAt: '', wallMs: 12, injectionSuspected: false,
  },
  {
    id: 'tc-2', tool: 'run_tests', args: {}, status: 'ok', output: '11/12 ca đạt',
    structuredRef: 'tc-2', startedAt: '', wallMs: 340, injectionSuspected: false,
  },
  {
    id: 'tc-3', tool: 'probe', args: { n: 2, k: 3 }, status: 'ok', output: 'ca 1: n=2 k=3 a=[4 5] -> in -1',
    structuredRef: null, startedAt: '', wallMs: 22, injectionSuspected: false,
  },
  {
    id: 'tc-4', tool: 'run_scaled', args: {}, status: 'ok', output: 'Thời gian / (n·k) gần như không đổi',
    structuredRef: null, startedAt: '', wallMs: 1240, injectionSuspected: false,
  },
];

export const STRUCTURED = {
  'tc-2': {
    kind: 'run_tests',
    aborted: false,
    cases: [
      { name: 'vd1', group: 'mau', status: 'pass', diff: null, ms: 4 },
      { name: 'vd2', group: 'mau', status: 'pass', diff: null, ms: 3 },
      { name: 'k_bang_n', group: 'bien', status: 'fail', diff: '- 3\n+ 4', ms: 4 },
      { name: 'so_am_le', group: 'thuong', status: 'pass', diff: null, ms: 4 },
    ],
  },
};
