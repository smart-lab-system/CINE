import type {
  QsApproachRecord,
  QsEvidenceKind,
  QsInvestigation,
  QsStepRecord,
  QsStepRejectReason,
} from '../../qs/investigation-types';
import type { QsApproach } from '../../qs/qs.types';
import { QS_MAX_VERIFIED_APPROACHES } from '../../qs/score-qs-investigation';
import type { ToolCall } from '../types';
import type { QsRawVerdict } from './protocol';

export type QsFlooredVerdict = Pick<QsInvestigation, 'approaches' | 'rejectedApproaches' | 'rejectedSteps' | 'selectionReason'>;

/**
 * Sàn bằng chứng theo bước (spec B §5.4) — biến lời khẳng định của model thành hồ sơ bước. Cùng luật với sàn lỗi của
 * `investigate.ts` (T-AG-2), áp ở mức bước. Hàm thuần: không đổi đầu vào; mã `tc-N` là của harness, không của model.
 *
 * Cách giải, theo thứ tự agent nêu:
 * - `approachKey` không có trong rubric → `unknown_approach`; mọi bước của nó bị loại (không bản ghi nào).
 * - nêu lại một `approachKey` đã nêu → `duplicate_approach`; bản ghi là lần nêu ĐẦU.
 * - từ khoá phân biệt thứ `QS_MAX_VERIFIED_APPROACHES + 1` → `extra_approach` (D6). Khoá lạ cũng chiếm một chỗ: nó
 *   là một lựa chọn của agent, chỉ là lựa chọn hỏng.
 *
 * Bước của một cách giải được nhận:
 * - nêu lại một `stepKey` → không thành bản ghi, giữ lần nêu ĐẦU (kể cả khi lần đầu bị từ chối): `scoreQs` lấy bản SAU
 *   nếu thấy trùng, nên bản trùng không được tới đó. Bản trùng khẳng định đạt mà bằng chứng hỏng vẫn vào
 *   `rejectedSteps` (cùng hai lý do dưới), để mã bịa không bị giấu sau bản ghi đầu.
 * - `stepKey` không thuộc CHÍNH cách giải này → `unknown_step`, chỉ nằm trong `rejectedSteps`, không thành bản ghi.
 * - khẳng định `met`/`partially_met`: một mã dẫn không có thật là đủ để từ chối (`fabricated_tool_call`); không mã
 *   nào dẫn tới lời gọi `ok` → `no_valid_tool_call`. Bị từ chối thì `verdict = 'not_met'`, `claimedVerdict` giữ lời
 *   agent, và nằm trong `rejectedSteps`.
 * - khẳng định `not_met` không cần bằng chứng và không bị từ chối (spec chỉ từ chối khẳng định đạt): điểm không đổi.
 *
 * `toolCallIds` của bản ghi chỉ còn lời gọi `ok`. `evidenceKind` do CODE suy ra: bước có điểm dẫn ít nhất một lời gọi
 * `run`/`run_tests` `ok` → `executed`, còn lại (`read_file`/`list_files`) → `static`; bước `not_met` → `none`.
 */
export function floorQsVerdict(raw: QsRawVerdict, rubric: QsApproach[], toolCalls: readonly ToolCall[]): QsFlooredVerdict {
  const allIds = new Set(toolCalls.map((t) => t.id));
  const okById = new Map(toolCalls.filter((t) => t.status === 'ok').map((t) => [t.id, t]));
  const rubricByKey = new Map(rubric.map((a) => [a.key, a]));

  const approaches: QsApproachRecord[] = [];
  const rejectedApproaches: QsFlooredVerdict['rejectedApproaches'] = [];
  const rejectedSteps: QsFlooredVerdict['rejectedSteps'] = [];
  const named = new Set<string>();

  for (const claimed of raw.approaches) {
    const approachKey = claimed.approachKey;
    const firstMention = !named.has(approachKey);
    named.add(approachKey);
    const approach = rubricByKey.get(approachKey);
    if (!approach) {
      rejectedApproaches.push({ approachKey, reason: 'unknown_approach' });
      continue;
    }
    if (!firstMention) {
      rejectedApproaches.push({ approachKey, reason: 'duplicate_approach' });
      continue;
    }
    if (named.size > QS_MAX_VERIFIED_APPROACHES) {
      rejectedApproaches.push({ approachKey, reason: 'extra_approach' });
      continue;
    }

    const stepKeys = new Set(approach.steps.map((s) => s.key));
    const seenSteps = new Set<string>();
    const steps: QsStepRecord[] = [];
    for (const s of claimed.steps) {
      const okCited = [...new Set(s.toolCallIds.filter((id) => okById.has(id)))];
      const positive = s.verdict !== 'not_met';
      const rejected = positive ? positiveClaimRejection(s.toolCallIds, okCited, allIds) : undefined;

      if (seenSteps.has(s.stepKey)) {
        // Bản trùng không thành bản ghi (lần đầu thắng), nhưng một khẳng định đạt có bằng chứng hỏng vẫn được ghi
        // nhận — không thì agent giấu được mã bịa sau một bản ghi sạch. Bản trùng của bước lạ đã có `unknown_step`.
        if (rejected && stepKeys.has(s.stepKey)) rejectedSteps.push({ approachKey, stepKey: s.stepKey, reason: rejected });
        continue;
      }
      seenSteps.add(s.stepKey);
      if (!stepKeys.has(s.stepKey)) {
        rejectedSteps.push({ approachKey, stepKey: s.stepKey, reason: 'unknown_step' });
        continue;
      }
      if (rejected) rejectedSteps.push({ approachKey, stepKey: s.stepKey, reason: rejected });

      const earns = positive && rejected === undefined;
      steps.push({
        stepKey: s.stepKey,
        verdict: earns ? s.verdict : 'not_met',
        claimedVerdict: s.verdict,
        toolCallIds: okCited,
        evidenceKind: earns ? evidenceKindOf(okCited, okById) : 'none',
        note: s.note,
        ...(rejected ? { rejected } : {}),
      });
    }
    approaches.push({ approachKey, steps });
  }

  return { approaches, rejectedApproaches, rejectedSteps, selectionReason: raw.selectionReason };
}

/** Luật T-AG-2 cho một khẳng định đạt: một mã dẫn không có thật là đủ; không mã nào trỏ tới lời gọi `ok` cũng vậy. */
function positiveClaimRejection(
  cited: readonly string[],
  okCited: readonly string[],
  allIds: ReadonlySet<string>,
): QsStepRejectReason | undefined {
  if (cited.some((id) => !allIds.has(id))) return 'fabricated_tool_call';
  if (okCited.length === 0) return 'no_valid_tool_call';
  return undefined;
}

function evidenceKindOf(ids: readonly string[], okById: ReadonlyMap<string, ToolCall>): QsEvidenceKind {
  return ids.some((id) => {
    const tool = okById.get(id)?.tool;
    return tool === 'run' || tool === 'run_tests';
  })
    ? 'executed'
    : 'static';
}
