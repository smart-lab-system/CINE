import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { QsScoreCard } from './QsScoreCard';
import { buildQsView } from './qs-view';
import { BF_STEPS, QS_A, QS_D, RUBRIC } from './qs-fixtures';

const card = () => screen.getByRole('region', { name: 'Điểm của câu' });

function viewOf(data: typeof QS_A) {
  return buildQsView({ ...data, rubric: RUBRIC });
}

describe('QsScoreCard', () => {
  it('hiện con số điểm hiện hành và câu tóm tắt theo cách được chấm', () => {
    const onShowEvidence = vi.fn();
    render(
      <QsScoreCard currentScore={7} currentScoreSource="computation" view={viewOf(QS_A)} caseFlagCodes={[]} onShowEvidence={onShowEvidence} />,
    );
    expect(card()).toHaveTextContent('Điểm tạm tính');
    expect(card()).toHaveTextContent('7,0');
    expect(card()).toHaveTextContent('Chấm theo cách Sliding Window: đạt 7,0 trên 7,0 điểm của cách này.');
    expect(card()).toHaveTextContent('Đạt đủ cả 6 bước, không mất điểm nào.');
  });

  it('nêu "Mất … điểm ở … bước" khi có bước mất điểm', () => {
    render(
      <QsScoreCard currentScore={4} currentScoreSource="computation" view={viewOf(QS_D)} caseFlagCodes={[]} onShowEvidence={vi.fn()} />,
    );
    expect(card()).toHaveTextContent('Mất 3,0 điểm ở 3 trong 6 bước.');
    expect(card()).toHaveTextContent('Cộng các bước');
  });

  it('bước mất điểm có lý do và nút mở bằng chứng gọi callback với đúng chỉ số bước (từ 0)', () => {
    const onShowEvidence = vi.fn();
    render(
      <QsScoreCard currentScore={4} currentScoreSource="computation" view={viewOf(QS_D)} caseFlagCodes={[]} onShowEvidence={onShowEvidence} />,
    );
    expect(card()).toHaveTextContent(
      'Mất 1,0 điểm: hệ thống ghi Đạt, nhưng dẫn tới một lượt kiểm tra không có trong hồ sơ chạy thật nên bước này không được tính.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xem bằng chứng bước 4' }));
    expect(onShowEvidence).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByRole('button', { name: 'Xem bằng chứng bước 3' }));
    expect(onShowEvidence).toHaveBeenLastCalledWith(2);
  });

  it('bước bị loại nêu đúng điều hệ thống đã ghi, kể cả "Đạt một phần" (không mặc định là "Đạt")', () => {
    const partial = structuredClone(QS_D);
    partial.breakdown.perStep = partial.breakdown.perStep.map((p) =>
      p.stepKey === 'sw_best' ? { ...p, claimedVerdict: 'partially_met' as const } : p,
    );
    partial.qs.approaches[0].steps = partial.qs.approaches[0].steps.map((s) =>
      s.stepKey === 'sw_best' ? { ...s, claimedVerdict: 'partially_met' as const } : s,
    );
    render(
      <QsScoreCard currentScore={4} currentScoreSource="computation" view={viewOf(partial)} caseFlagCodes={[]} onShowEvidence={vi.fn()} />,
    );
    expect(card()).toHaveTextContent('hệ thống ghi Đạt một phần, nhưng dẫn tới một lượt kiểm tra không có trong hồ sơ chạy thật');
    expect(card()).not.toHaveTextContent('hệ thống ghi Đạt,');
  });

  it('lý do bị loại đi theo mã của máy chủ: "không dẫn lượt hợp lệ nào" khác "dẫn lượt không có thật", và không nói "khi kiểm lại"', () => {
    const none = structuredClone(QS_D);
    none.breakdown.perStep = none.breakdown.perStep.map((p) =>
      p.stepKey === 'sw_best' ? { ...p, rejected: 'no_valid_tool_call' as const } : p,
    );
    render(
      <QsScoreCard currentScore={4} currentScoreSource="computation" view={viewOf(none)} caseFlagCodes={[]} onShowEvidence={vi.fn()} />,
    );
    expect(card()).toHaveTextContent('hệ thống ghi Đạt, nhưng không dẫn lượt kiểm tra hợp lệ nào nên bước này không được tính.');
    expect(card()).not.toHaveTextContent('không có trong hồ sơ chạy thật');
    expect(card()).not.toHaveTextContent('Khi kiểm lại');
  });

  it('bước bị loại không có nhận định nào được ghi: nói bước không được tính, không bịa điều hệ thống ghi', () => {
    const noClaim = structuredClone(QS_D);
    noClaim.breakdown.perStep = noClaim.breakdown.perStep.map((p) =>
      p.stepKey === 'sw_best' ? { ...p, claimedVerdict: null } : p,
    );
    render(
      <QsScoreCard currentScore={4} currentScoreSource="computation" view={viewOf(noClaim)} caseFlagCodes={[]} onShowEvidence={vi.fn()} />,
    );
    expect(card()).toHaveTextContent('bước này không được tính vì dẫn tới một lượt kiểm tra không có trong hồ sơ chạy thật.');
    expect(card()).not.toHaveTextContent('hệ thống ghi');
  });

  it('phần "cách chọn" nói thật: điểm tính từ nhận định của AI ở từng bước; chỉ lời giải thích chọn cách không được dùng', () => {
    render(
      <QsScoreCard currentScore={7} currentScoreSource="computation" view={viewOf(QS_A)} caseFlagCodes={[]} onShowEvidence={vi.fn()} />,
    );
    expect(card()).toHaveTextContent('chọn cách có điểm đạt cao nhất');
    expect(card()).toHaveTextContent('Điểm đó được tính từ nhận định của AI ở từng bước, sau khi bỏ bước không có bằng chứng hợp lệ và bước bị bác bỏ.');
    expect(card()).toHaveTextContent('Lời giải thích của AI về việc chọn cách không được dùng để chọn.');
    // Câu cũ ngụ ý AI không ảnh hưởng gì đến việc chọn: sai, vì điểm từng cách đến từ nhận định từng bước của AI.
    expect(card()).not.toHaveTextContent('không dựa vào nhận xét của AI');
    expect(card()).not.toHaveTextContent('lời AI nêu về cách nào đúng không được dùng');
  });

  it('bước chưa được xét và không có lượt nào thì KHÔNG có nút xem bằng chứng', () => {
    render(
      <QsScoreCard currentScore={4} currentScoreSource="computation" view={viewOf(QS_D)} caseFlagCodes={[]} onShowEvidence={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: 'Xem bằng chứng bước 5' })).not.toBeInTheDocument();
    expect(card()).toHaveTextContent('Mất 1,0 điểm: hệ thống chưa xét bước này.');
  });

  it('hai cách sát điểm (cờ approach_ambiguous) → cảnh báo cần bạn xem', () => {
    const near = structuredClone(QS_A);
    near.qs.approaches[1].steps = BF_STEPS.map((s) => ({
      stepKey: s.key, verdict: 'met' as const, claimedVerdict: 'met' as const, toolCallIds: ['tc-1'], evidenceKind: 'static' as const, note: null,
    }));
    near.breakdown.candidates[1] = { approachKey: 'brute_force', earnedHundredths: 500, approachMaxHundredths: 500 };
    render(
      <QsScoreCard
        currentScore={7}
        currentScoreSource="computation"
        view={buildQsView({ ...near, rubric: RUBRIC })}
        caseFlagCodes={['approach_ambiguous']}
        onShowEvidence={vi.fn()}
      />,
    );
    expect(card()).toHaveTextContent('Hai cách chỉ cách nhau 2,0 điểm: cần bạn xem bài khớp cách nào');
  });

  it('còn cách chưa kiểm (cờ approach_unverified) → cảnh báo nêu tên cách chưa xem', () => {
    render(
      <QsScoreCard
        currentScore={4}
        currentScoreSource="computation"
        view={viewOf(QS_D)}
        caseFlagCodes={['approach_unverified']}
        onShowEvidence={vi.fn()}
      />,
    );
    expect(card()).toHaveTextContent('Còn 1 cách chưa được kiểm tra (Brute Force). Điểm này có thể thấp hơn thực tế.');
  });

  it('không có cờ thì không có cảnh báo sát điểm hay chưa kiểm', () => {
    render(
      <QsScoreCard currentScore={4} currentScoreSource="computation" view={viewOf(QS_D)} caseFlagCodes={[]} onShowEvidence={vi.fn()} />,
    );
    expect(card()).not.toHaveTextContent('Điểm này có thể thấp hơn thực tế');
    expect(card()).not.toHaveTextContent('cần bạn xem bài khớp cách nào');
  });

  it('chấm tay thắng: nhãn "do bạn chấm tay", con số là điểm chấm tay, điểm hệ thống đã tính được nêu là không còn hiệu lực', () => {
    render(
      <QsScoreCard currentScore={5} currentScoreSource="manual" view={viewOf(QS_A)} caseFlagCodes={[]} onShowEvidence={vi.fn()} />,
    );
    expect(card()).toHaveTextContent('Điểm - do bạn chấm tay');
    expect(card()).toHaveTextContent('5,0');
    expect(card()).toHaveTextContent('Hệ thống đã tính 7,0 điểm. Điểm đó không còn hiệu lực vì bạn đã chấm tay.');
    expect(card().querySelector('details')).not.toBeNull();
  });

  it('tối đa của cách khác thang chung → công thức nêu thang chung', () => {
    const bfSelected = structuredClone(QS_A);
    bfSelected.breakdown = {
      ...bfSelected.breakdown,
      selectedApproachKey: 'brute_force',
      approachMaxHundredths: 500,
      earnedHundredths: 200,
      candidates: [{ approachKey: 'brute_force', earnedHundredths: 200, approachMaxHundredths: 500 }],
      perStep: [
        { stepKey: 'bf_loops', description: 'Vòng lặp', maxHundredths: 100, earnedHundredths: 0, verdict: 'not_met', claimedVerdict: 'not_met', mentioned: true, evidenceKind: 'static', toolCallIds: ['tc-1'] },
        { stepKey: 'bf_prod', description: 'Tích', maxHundredths: 100, earnedHundredths: 0, verdict: 'not_met', claimedVerdict: 'not_met', mentioned: true, evidenceKind: 'static', toolCallIds: ['tc-1'] },
        { stepKey: 'bf_best', description: 'Giữ best', maxHundredths: 100, earnedHundredths: 100, verdict: 'met', claimedVerdict: 'met', mentioned: true, evidenceKind: 'static', toolCallIds: ['tc-1'] },
        { stepKey: 'bf_short', description: 'Mảng ngắn', maxHundredths: 100, earnedHundredths: 100, verdict: 'met', claimedVerdict: 'met', mentioned: true, evidenceKind: 'executed', toolCallIds: ['tc-3'] },
        { stepKey: 'bf_complexity', description: 'Độ phức tạp', maxHundredths: 100, earnedHundredths: 0, verdict: 'not_met', claimedVerdict: null, mentioned: false, evidenceKind: 'none', toolCallIds: [] },
      ],
    };
    render(
      <QsScoreCard
        currentScore={2}
        currentScoreSource="computation"
        view={buildQsView({ ...bfSelected, rubric: RUBRIC })}
        caseFlagCodes={[]}
        onShowEvidence={vi.fn()}
      />,
    );
    expect(card()).toHaveTextContent('Điểm câu = điểm đạt ÷ tổng điểm cao nhất của rubric × điểm của câu = 2,0 ÷ 7,0 × 7,0 = 2,0.');
    expect(card()).toHaveTextContent('thang chung lấy theo cách có tổng điểm cao nhất trong rubric (7,0)');
  });

  it('dưới sàn: không có con số điểm, nêu lý do của hệ thống', () => {
    render(
      <QsScoreCard
        currentScore={null}
        currentScoreSource="computation"
        view={viewOf(QS_A)}
        caseFlagCodes={[]}
        ungradableReason="Điểm thấp hơn sàn của rubric."
        onShowEvidence={vi.fn()}
      />,
    );
    expect(card()).toHaveTextContent('Điểm thấp hơn sàn của rubric.');
  });
});
