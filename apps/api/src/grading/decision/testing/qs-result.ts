import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  InjectionSource,
  InvestigationResult,
  StopReason,
  StructuredResult,
  TestCaseResult,
  ToolCall,
} from '../../investigator/types';
import type {
  QsApproachRecord,
  QsInvestigation,
  QsStepRecord,
  QsStoredChallenge,
} from '../../qs/investigation-types';
import type { QsApproach, StepVerdict } from '../../qs/qs.types';
import type { StoredInvestigation } from '../../scoring/stored-investigation';
import { readFileCall, resultWith, runTestsCall } from './result';

type CallInput = { call: ToolCall; structured?: StructuredResult } | ToolCall;

/** Gói test của hồ sơ QS tự dựng: hai ca ở hai nhóm. */
export const QS_BUNDLE_CASES: { name: string; group: string }[] = [
  { name: 'c1', group: 'co_ban' },
  { name: 'c2', group: 'bien' },
];

/** Một `run_tests` thành công phủ đủ `QS_BUNDLE_CASES`, mọi ca cùng trạng thái. */
export function qsRunAll(
  id = 'tc-1',
  status: TestCaseResult['status'] = 'pass',
): { call: ToolCall; structured: StructuredResult } {
  return runTestsCall(id, null, QS_BUNDLE_CASES.map((c) => ({ ...c, status })));
}

/** Lời gọi mặc định: chạy đủ gói (tc-1) và đọc bài nộp (tc-2). Dựng mới mỗi lần, không dùng chung đối tượng. */
export function qsDefaultCalls(): CallInput[] {
  return [qsRunAll('tc-1'), readFileCall('tc-2', 'bai-nop/main.cpp')];
}

/**
 * Rubric "Tích lớn nhất" của fixture pilot, theo thứ tự rubric: Sliding Window 7, Brute Force 5, Prefix Products 6,
 * Two-Pointer 5, Logarithm 5 điểm; M = 700 hundredths, tổng mọi cách = 2800. Đọc mỗi lần gọi để test không dùng chung.
 */
export function largestProductApproaches(): QsApproach[] {
  const path = join(__dirname, '../../../../eval/fixtures/dsa-qs-01-largest-product/qs-pilot.json');
  return (JSON.parse(readFileSync(path, 'utf8')) as { approaches: QsApproach[] }).approaches;
}

/** Bản ghi một bước đã qua sàn bằng chứng; mặc định dẫn `tc-1` (chạy test) nên bằng chứng là `executed`. */
export function qsStep(stepKey: string, verdict: StepVerdict, extra: Partial<QsStepRecord> = {}): QsStepRecord {
  return {
    stepKey,
    verdict,
    claimedVerdict: verdict,
    toolCallIds: ['tc-1'],
    evidenceKind: 'executed',
    note: null,
    ...extra,
  };
}

/** Hồ sơ một cách giải: mọi bước của cách đó cùng `base`, trừ các bước ghi đè. */
export function qsRecord(
  approach: QsApproach,
  base: StepVerdict,
  overrides: Record<string, StepVerdict> = {},
): QsApproachRecord {
  return {
    approachKey: approach.key,
    steps: approach.steps.map((s) => qsStep(s.key, overrides[s.key] ?? base)),
  };
}

/**
 * Dựng một `StoredInvestigation` của đường điều tra rubric theo câu hỏi (dùng `resultWith` của `./result`).
 * Mặc định: chạy đủ gói, đọc bài nộp, Sliding Window của "Tích lớn nhất" đạt mọi bước, không phản biện,
 * `modelCeiling` 1. `verdict` luôn null: đường QS không có kết luận lỗi.
 * `qs: null` = hồ sơ cũ không có khối `qs` (khoá vắng mặt); `qs` khác null ghi đè cả khối.
 */
export function qsStoredWith(over: {
  calls?: CallInput[];
  kind?: InvestigationResult['kind'];
  ungradable?: InvestigationResult['ungradable'];
  flags?: InvestigationResult['flags'];
  injectionSources?: InjectionSource[];
  stopReason?: StopReason;
  confidenceCap?: number;
  /** Bản ghi cách giải của AGENT (`QsInvestigation.approaches`), không phải rubric. */
  approaches?: QsApproachRecord[];
  selectionReason?: string | null;
  rejectedApproaches?: QsInvestigation['rejectedApproaches'];
  rejectedSteps?: QsInvestigation['rejectedSteps'];
  challenge?: QsStoredChallenge | null;
  qs?: QsInvestigation | null;
  modelCeiling?: number;
} = {}): StoredInvestigation {
  const base = resultWith({
    calls: over.calls ?? qsDefaultCalls(),
    kind: over.kind,
    ungradable: over.ungradable,
    flags: over.flags,
    stopReason: over.stopReason,
    confidenceCap: over.confidenceCap,
  });
  const result: InvestigationResult = {
    ...base,
    verdict: null,
    ...(over.injectionSources ? { injectionSources: over.injectionSources } : {}),
  };
  const stored: StoredInvestigation = {
    version: 1,
    result,
    rulesSeen: [],
    ruleTable: [],
    modelCeiling: over.modelCeiling ?? 1,
    challenge: null,
  };
  if (over.qs === null) return stored;
  const qs: QsInvestigation = over.qs ?? {
    version: 1,
    approaches: over.approaches ?? [qsRecord(largestProductApproaches()[0], 'met')],
    selectionReason: over.selectionReason ?? null,
    rejectedApproaches: over.rejectedApproaches ?? [],
    rejectedSteps: over.rejectedSteps ?? [],
    challenge: over.challenge ?? null,
  };
  return { ...stored, qs };
}
