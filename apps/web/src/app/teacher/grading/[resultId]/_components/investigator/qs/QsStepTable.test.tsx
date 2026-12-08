import { fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { QsStepTable } from './QsStepTable';
import { buildQsView, type QsApproachView } from './qs-view';
import { QS_A, QS_D, RUBRIC, STRUCTURED, TOOL_CALLS, patchSelectedStep } from './qs-fixtures';

const scrollIntoView = vi.fn();
beforeAll(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
});
afterAll(() => {
  // @ts-expect-error - jsdom không có sẵn hàm này; dọn lại sau test.
  delete Element.prototype.scrollIntoView;
});

const swOf = (data: typeof QS_D, rubric: typeof RUBRIC | undefined = RUBRIC): QsApproachView =>
  buildQsView({ ...data, rubric }).approaches.find((a) => a.selected)!;

function renderTable(approach: QsApproachView, extra: Partial<React.ComponentProps<typeof QsStepTable>> = {}) {
  const props = {
    approach,
    calls: TOOL_CALLS,
    structuredResults: STRUCTURED,
    focus: null,
    onOpenSubmission: vi.fn(),
    ...extra,
  };
  return { ...render(<QsStepTable {...props} />), props };
}

const stepButton = (namePart: string) => screen.getByRole('button', { name: new RegExp(namePart) });
const bodyOf = (button: HTMLElement) => document.getElementById(button.getAttribute('aria-controls')!)!;

describe('QsStepTable - nhãn và điểm từng bước', () => {
  it('mỗi bước có CHỮ kết quả, không chỉ màu', () => {
    renderTable(swOf(QS_D));
    expect(within(stepButton('Khởi tạo biên cửa sổ')).getByText('Đạt')).toBeInTheDocument();
    expect(within(stepButton('Logic cửa sổ kích thước k')).getByText('Đạt một phần')).toBeInTheDocument();
    expect(within(stepButton('Cập nhật tích lớn nhất')).getByText('Không được tính')).toBeInTheDocument();
    expect(within(stepButton('Chia đúng phần tử')).getByText('Chưa được xét')).toBeInTheDocument();
  });

  it('điểm đạt / tối đa của từng bước', () => {
    renderTable(swOf(QS_D));
    expect(stepButton('Logic cửa sổ kích thước k')).toHaveTextContent('1,0 / 2,0');
    expect(stepButton('Khởi tạo biên cửa sổ')).toHaveTextContent('1,0 / 1,0');
    expect(stepButton('Cập nhật tích lớn nhất')).toHaveTextContent('0,0 / 1,0');
  });

  it('chip bằng chứng: Đã chạy, Chỉ đọc mã, Không có bằng chứng', () => {
    renderTable(swOf(QS_D));
    expect(within(stepButton('Logic cửa sổ kích thước k')).getByText('Đã chạy')).toBeInTheDocument();
    expect(within(stepButton('Khởi tạo biên cửa sổ')).getByText('Chỉ đọc mã')).toBeInTheDocument();
    expect(within(stepButton('Chia đúng phần tử')).getByText('Không có bằng chứng')).toBeInTheDocument();
  });

  it('bước nên xem kỹ có nhãn kèm lý do; bước đạt đủ chỉ đọc mã không có nhãn', () => {
    renderTable(swOf(QS_D));
    expect(stepButton('Logic cửa sổ kích thước k')).toHaveTextContent('Nên xem kỹ: chỉ đạt một phần');
    expect(stepButton('Khởi tạo biên cửa sổ')).not.toHaveTextContent('Nên xem kỹ');
  });

  it('dòng đếm: số bước và số bước nên xem kỹ', () => {
    renderTable(swOf(QS_D));
    expect(screen.getByText(/bước · 3 nên xem kỹ/)).toBeInTheDocument();
  });
});

describe('QsStepTable - mở và gập', () => {
  it('bước nên xem kỹ có lượt hoặc bị loại thì mở sẵn; bước chưa xét không có lượt thì gập', () => {
    renderTable(swOf(QS_D));
    expect(stepButton('Logic cửa sổ kích thước k')).toHaveAttribute('aria-expanded', 'true');
    expect(stepButton('Cập nhật tích lớn nhất')).toHaveAttribute('aria-expanded', 'true');
    expect(stepButton('Chia đúng phần tử')).toHaveAttribute('aria-expanded', 'false');
    expect(stepButton('Khởi tạo biên cửa sổ')).toHaveAttribute('aria-expanded', 'false');
  });

  it('nút bước là nút thật, có aria-controls trỏ tới thân bước; bấm để mở và gập', () => {
    renderTable(swOf(QS_D));
    const btn = stepButton('Khởi tạo biên cửa sổ');
    expect(btn.tagName).toBe('BUTTON');
    expect(bodyOf(btn)).not.toBeVisible();
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'true');
    expect(bodyOf(btn)).toBeVisible();
    expect(bodyOf(btn)).toHaveTextContent('Bước này chỉ dựa trên đọc file (nội dung hoặc danh sách file), chưa chạy thử.');
    fireEvent.click(btn);
    expect(btn).toHaveAttribute('aria-expanded', 'false');
  });

  it('thân bước gập mang lớp `hidden`, không mang `flex` (flex đè thuộc tính hidden trong trình duyệt thật)', () => {
    renderTable(swOf(QS_D));
    const classesOf = (el: HTMLElement) => el.className.split(/\s+/);
    const closed = classesOf(bodyOf(stepButton('Khởi tạo biên cửa sổ')));
    expect(closed).toContain('hidden');
    expect(closed).not.toContain('flex');
    const open = classesOf(bodyOf(stepButton('Logic cửa sổ kích thước k')));
    expect(open).toContain('flex');
    expect(open).not.toContain('hidden');
  });

  it('bước đã chấm nhưng không có lời nhận định không bị nói là "không nhận định"; bước chưa xét thì có', () => {
    renderTable(swOf(QS_D));
    const met = bodyOf(stepButton('Khởi tạo biên cửa sổ'));
    expect(met).toHaveTextContent('Hệ thống không ghi lý do bằng lời cho bước này.');
    expect(met).not.toHaveTextContent('Hệ thống không nhận định bước này');
    const unmentioned = bodyOf(stepButton('Chia đúng phần tử'));
    expect(unmentioned).toHaveTextContent('Hệ thống không nhận định bước này nên không có điểm.');
  });

  it('Mở hết và Thu gọn hết', () => {
    renderTable(swOf(QS_D));
    const stepToggles = () => Array.from(document.querySelectorAll<HTMLElement>('button[aria-controls]'));
    expect(stepToggles()).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Mở hết' }));
    for (const b of stepToggles()) expect(b).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Thu gọn hết' }));
    for (const b of stepToggles()) expect(b).toHaveAttribute('aria-expanded', 'false');
  });

  it('"Xem bằng chứng bước N" từ thẻ điểm (focus): mở đúng bước đang gập và cuộn tới', () => {
    const { rerender, props } = renderTable(swOf(QS_D), { focus: null });
    expect(stepButton('Khởi tạo biên cửa sổ')).toHaveAttribute('aria-expanded', 'false');
    rerender(<QsStepTable {...props} focus={{ index: 0, nonce: 1 }} />);
    expect(stepButton('Khởi tạo biên cửa sổ')).toHaveAttribute('aria-expanded', 'true');
    expect(scrollIntoView).toHaveBeenCalled();
  });
});

describe('QsStepTable - thân bước', () => {
  it('bước bị loại vì dẫn lượt không có thật: nêu đúng lý do đó, không nói "khi kiểm lại" (đây là kiểm của mã, không phải lượt kiểm lại)', () => {
    renderTable(swOf(QS_D));
    const body = bodyOf(stepButton('Cập nhật tích lớn nhất'));
    expect(body).toHaveTextContent(
      'Hệ thống ghi: Đạt, nhưng dẫn tới một lượt kiểm tra không có trong hồ sơ chạy thật nên bước này không được tính (0 điểm).',
    );
    expect(body).not.toHaveTextContent('Khi kiểm lại');
    expect(body).not.toHaveTextContent('không dẫn lượt kiểm tra nào');
  });

  it('bước bị loại vì không dẫn lượt nào ở trạng thái "Xong": câu riêng, khác câu của lượt không có thật', () => {
    renderTable(swOf(patchSelectedStep(QS_D, 'sw_best', { rejected: 'no_valid_tool_call' })));
    const body = bodyOf(stepButton('Cập nhật tích lớn nhất'));
    expect(body).toHaveTextContent(
      'Hệ thống ghi: Đạt, nhưng không dẫn lượt kiểm tra nào ở trạng thái “Xong” nên bước này không được tính (0 điểm).',
    );
    expect(body).not.toHaveTextContent('không có trong hồ sơ chạy thật');
  });

  it('bước bị loại vì dẫn lượt không có thật NHƯNG còn dẫn một lượt hợp lệ: không nói "không dẫn lượt nào", thẻ lượt hợp lệ vẫn hiện', () => {
    renderTable(swOf(patchSelectedStep(QS_D, 'sw_best', { toolCallIds: ['tc-1'] })));
    const btn = stepButton('Cập nhật tích lớn nhất');
    const body = bodyOf(btn);
    expect(body).toHaveTextContent('dẫn tới một lượt kiểm tra không có trong hồ sơ chạy thật nên bước này không được tính');
    expect(body).not.toHaveTextContent('không dẫn lượt kiểm tra nào');
    expect(within(body).getByText('#1')).toBeInTheDocument();
    // Có lượt dẫn thì chip không được nói "Không có bằng chứng".
    expect(within(btn).getByText('Có lượt dẫn')).toBeInTheDocument();
    expect(within(btn).queryByText('Không có bằng chứng')).toBeNull();
    expect(body).not.toHaveTextContent('Chưa có bằng chứng');
  });

  it('bước không đạt có dẫn lượt chạy hợp lệ: chip "Có lượt dẫn", không nói "Chưa có bằng chứng kèm theo"', () => {
    // Máy chủ ghi evidenceKind = "none" cho mọi bước không có điểm, kể cả khi bước dẫn một lượt ok (evidence-floor.ts).
    const data = patchSelectedStep(QS_A, 'sw_prod', {
      verdict: 'not_met',
      claimedVerdict: 'not_met',
      evidenceKind: 'none',
      toolCallIds: ['tc-2'],
      earnedHundredths: 0,
    });
    renderTable(swOf(data));
    const btn = stepButton('Khởi tạo biến tích');
    const body = bodyOf(btn);
    expect(within(btn).getByText('Có lượt dẫn')).toBeInTheDocument();
    expect(within(btn).queryByText('Không có bằng chứng')).toBeNull();
    expect(body).toHaveTextContent('Các lượt bên dưới là lượt hệ thống dẫn. Bước này không có điểm nên chúng không được dùng để tính điểm.');
    expect(body).not.toHaveTextContent('Chưa có bằng chứng kèm theo');
    expect(body).not.toHaveTextContent('Chưa có bằng chứng hợp lệ');
    expect(body).toHaveTextContent('Bạn kiểm: đối chiếu các lượt ở trên với bài nộp.');
    expect(within(body).getByText('#2')).toBeInTheDocument();
  });

  it('bước không đạt không dẫn lượt nào vẫn là "Không có bằng chứng" (nhận định của hệ thống)', () => {
    const data = patchSelectedStep(QS_A, 'sw_prod', {
      verdict: 'not_met',
      claimedVerdict: 'not_met',
      evidenceKind: 'none',
      toolCallIds: [],
      earnedHundredths: 0,
    });
    renderTable(swOf(data));
    const btn = stepButton('Khởi tạo biến tích');
    expect(within(btn).getByText('Không có bằng chứng')).toBeInTheDocument();
    expect(bodyOf(btn)).toHaveTextContent('Chưa có bằng chứng kèm theo; đây mới là nhận định của hệ thống.');
  });

  it('bước chưa được xét: không nói "đây mới là nhận định của hệ thống" (hệ thống không nhận định gì)', () => {
    renderTable(swOf(QS_D));
    const body = bodyOf(stepButton('Chia đúng phần tử'));
    expect(body).toHaveTextContent('Hệ thống không nhận định bước này nên không có điểm.');
    expect(body).toHaveTextContent('Hệ thống không xét bước này nên không có bằng chứng.');
    expect(body).not.toHaveTextContent('đây mới là nhận định của hệ thống');
  });

  it('lượt dẫn mà hồ sơ chạy thật không có (hàng rào dự phòng): nói rõ không dùng làm bằng chứng', () => {
    renderTable(swOf(patchSelectedStep(QS_D, 'sw_best', { toolCallIds: ['tc-9'] })));
    expect(bodyOf(stepButton('Cập nhật tích lớn nhất'))).toHaveTextContent(
      'Hệ thống trích lượt #9 làm căn cứ, nhưng hồ sơ chạy thật không có lượt này, nên không dùng làm bằng chứng.',
    );
  });

  it('lượt hiện là chữ "#N", không phải liên kết neo (một lượt xuất hiện ở nhiều bước)', () => {
    const { container } = renderTable(swOf(QS_D));
    expect(within(bodyOf(stepButton('Logic cửa sổ kích thước k'))).getByText('#1')).toBeInTheDocument();
    expect(container.querySelector('a[href="#tc-1"]')).toBeNull();
  });

  it('run_tests: ca không đạt đứng trước, ca đạt gập sau nút "Xem N ca đạt"', () => {
    renderTable(swOf(QS_D));
    const body = bodyOf(stepButton('Logic cửa sổ kích thước k'));
    const failing = within(body).getByText(/k_bang_n/);
    expect(failing).toHaveTextContent('k_bang_n · nhóm bien · Không đạt');
    expect(within(body).queryByText(/vd1/)).toBeNull();
    fireEvent.click(within(body).getByRole('button', { name: 'Xem 3 ca đạt' }));
    expect(within(body).getByText(/vd1/)).toBeInTheDocument();
  });

  it('phản biện xác nhận: hiện "Giữ nguyên" và lý do', () => {
    renderTable(swOf(QS_D));
    const body = bodyOf(stepButton('Logic cửa sổ kích thước k'));
    expect(body).toHaveTextContent('Hệ thống tự kiểm tra lại: “Bước này có đạt thật không?”');
    expect(body).toHaveTextContent('Giữ nguyên');
    expect(body).toHaveTextContent('Kiểm lại: dòng 14 đúng là nhân lại cả cửa sổ.');
  });

  it('phản biện bác bỏ: hiện "Bác bỏ", kết quả bước là "Chưa đạt" (0 điểm)', () => {
    const refuted = structuredClone(QS_A);
    refuted.qs.challenge = {
      caseNotes: [],
      perStep: [{ approachKey: 'sliding_window', stepKey: 'sw_prod', status: 'refuted', toolCallIds: ['tc-1'], reason: 'Không khởi tạo prod.' }],
    };
    refuted.breakdown.perStep = refuted.breakdown.perStep.map((p) =>
      p.stepKey === 'sw_prod' ? { ...p, verdict: 'not_met', earnedHundredths: 0, challenge: 'refuted' } : p,
    );
    renderTable(swOf(refuted as typeof QS_D));
    const btn = stepButton('Khởi tạo biến tích');
    expect(within(btn).getByText('Chưa đạt')).toBeInTheDocument();
    expect(btn).toHaveTextContent('0,0 / 1,0');
    expect(bodyOf(btn)).toHaveTextContent('Bác bỏ');
    expect(bodyOf(btn)).toHaveTextContent('Không khởi tạo prod.');
  });

  it('có nút "Mở bài nộp" trong từng bước và gọi onOpenSubmission', () => {
    const onOpenSubmission = vi.fn();
    renderTable(swOf(QS_D), { onOpenSubmission });
    fireEvent.click(within(bodyOf(stepButton('Logic cửa sổ kích thước k'))).getByRole('button', { name: 'Mở bài nộp' }));
    expect(onOpenSubmission).toHaveBeenCalledTimes(1);
  });

  it('tóm tắt ca của run_tests dùng "chưa đạt", khối diff của ca không đạt cuộn ngang trong khung', () => {
    renderTable(swOf(QS_D));
    const body = bodyOf(stepButton('Logic cửa sổ kích thước k'));
    expect(body).toHaveTextContent('3/4 ca đạt, 1 ca chưa đạt');
    const diff = within(body).getByText(/\+ 4/);
    expect(diff.tagName).toBe('PRE');
    expect(diff.className.split(/\s+/)).toEqual(expect.arrayContaining(['max-w-full', 'overflow-x-auto']));
  });

  it('ca chưa có đáp án để so sánh (ran) và ca hết giờ cũng nằm trong "chưa đạt", mỗi dòng ca giữ đúng nhãn của nó', () => {
    const structured = {
      'tc-2': {
        ...STRUCTURED['tc-2'],
        cases: [
          { name: 'vd1', group: 'mau', status: 'pass', diff: null, ms: 4 },
          { name: 'k_bang_n', group: 'bien', status: 'fail', diff: null, ms: 4 },
          { name: 'khong_dap_an', group: 'bien', status: 'ran', diff: null, ms: 4 },
          { name: 'chay_lau', group: 'lon', status: 'timeout', diff: null, ms: 9000 },
        ],
      },
    };
    renderTable(swOf(QS_D), { structuredResults: structured });
    const body = bodyOf(stepButton('Logic cửa sổ kích thước k'));
    expect(body).toHaveTextContent('1/4 ca đạt, 3 ca chưa đạt');
    expect(body).not.toHaveTextContent('3 ca không đạt');
    expect(within(body).getByText(/k_bang_n/)).toHaveTextContent('Không đạt');
    expect(within(body).getByText(/khong_dap_an/)).toHaveTextContent('Chưa có đáp án để so sánh');
    expect(within(body).getByText(/chay_lau/)).toHaveTextContent('Hết giờ');
  });

  it('dòng "Bạn kiểm" đổi theo loại bằng chứng: đã chạy, chỉ đọc mã (nêu rõ phần bị cắt), không có bằng chứng', () => {
    renderTable(swOf(QS_D));
    expect(bodyOf(stepButton('Logic cửa sổ kích thước k'))).toHaveTextContent(
      'Bạn kiểm: đối chiếu kết quả chạy và đầu ra ở trên với bài nộp.',
    );
    const staticBody = bodyOf(stepButton('Khởi tạo biên cửa sổ'));
    expect(staticBody).toHaveTextContent('Bạn kiểm: mở bài nộp, đọc đúng các dòng mà nhận định nêu.');
    expect(staticBody).toHaveTextContent('nếu có dòng “còn tiếp” hoặc “đã cắt” thì phần đó chưa được xem');
    expect(staticBody).not.toHaveTextContent('là toàn bộ file hệ thống đã đọc');
    expect(bodyOf(stepButton('Chia đúng phần tử'))).toHaveTextContent(
      'Chưa có bằng chứng hợp lệ. Nếu bạn thấy bước này đạt, mở bài nộp để kiểm rồi chấm tay.',
    );
  });

  it('lượt mà phản biện dẫn nhưng bước không dẫn: hiện thẻ lượt đó ngay trong khối phản biện', () => {
    const data = structuredClone(QS_A);
    data.qs.challenge = {
      caseNotes: [],
      perStep: [{ approachKey: 'sliding_window', stepKey: 'sw_prod', status: 'confirmed', toolCallIds: ['tc-3'], reason: 'Chạy thử xác nhận.' }],
    };
    data.breakdown.perStep = data.breakdown.perStep.map((p) => (p.stepKey === 'sw_prod' ? { ...p, challenge: 'confirmed' as const } : p));
    renderTable(swOf(data));
    const body = bodyOf(stepButton('Khởi tạo biến tích'));
    // Bước chỉ dẫn tc-1; tc-3 (probe) chỉ do phản biện dẫn tới.
    expect(within(body).getByText('#1')).toBeInTheDocument();
    expect(within(body).getByText('#3')).toBeInTheDocument();
    expect(body).toHaveTextContent('Căn cứ #3');
    expect(body).toHaveTextContent('Chạy thử xác nhận.');
  });

  it('lượt do chính lần kiểm tra lại chạy (mã có tiền tố, máy chủ không lưu nội dung): nói đúng như vậy, không bảo là "không có trong hồ sơ"', () => {
    const data = structuredClone(QS_A);
    data.qs.challenge = {
      caseNotes: [],
      perStep: [
        { approachKey: 'sliding_window', stepKey: 'sw_prod', status: 'refuted', toolCallIds: ['tinh_dung-tc-1', 'tinh_dung-tc-2'], reason: 'Tự chạy thử, kết quả khác.' },
      ],
    };
    data.breakdown.perStep = data.breakdown.perStep.map((p) => (p.stepKey === 'sw_prod' ? { ...p, challenge: 'refuted' as const } : p));
    renderTable(swOf(data));
    const body = bodyOf(stepButton('Khởi tạo biến tích'));
    expect(body).toHaveTextContent('Căn cứ riêng của lần kiểm tra lại là các lượt do chính nó chạy');
    expect(body).toHaveTextContent('Tự chạy thử, kết quả khác.');
    // Không in mã thô của lăng kính, không báo hồ sơ thiếu lượt.
    expect(body).not.toHaveTextContent('tinh_dung');
    expect(body).not.toHaveTextContent('không có lượt này');
    expect(body).not.toHaveTextContent(/Căn cứ #/);
  });

  it('phản biện dẫn lẫn mã lượt của lần chấm chính và mã lượt riêng: Căn cứ chỉ liệt kê mã tra được', () => {
    const data = structuredClone(QS_A);
    data.qs.challenge = {
      caseNotes: [],
      perStep: [{ approachKey: 'sliding_window', stepKey: 'sw_prod', status: 'confirmed', toolCallIds: ['tc-3', 'tinh_dung-tc-1'], reason: 'Xác nhận.' }],
    };
    data.breakdown.perStep = data.breakdown.perStep.map((p) => (p.stepKey === 'sw_prod' ? { ...p, challenge: 'confirmed' as const } : p));
    renderTable(swOf(data));
    const body = bodyOf(stepButton('Khởi tạo biến tích'));
    expect(body).toHaveTextContent('Căn cứ #3');
    expect(body).toHaveTextContent('Căn cứ riêng của lần kiểm tra lại là các lượt do chính nó chạy');
    expect(body).not.toHaveTextContent('tinh_dung');
  });

  it('phản biện dẫn trùng một mã: Căn cứ chỉ liệt kê một lần; mã lượt riêng trùng vẫn chỉ là một dòng giải thích', () => {
    const data = structuredClone(QS_A);
    data.qs.challenge = {
      caseNotes: [],
      perStep: [{ approachKey: 'sliding_window', stepKey: 'sw_prod', status: 'confirmed', toolCallIds: ['tc-3', 'tc-3', 'tinh_dung-tc-1', 'tinh_dung-tc-1'], reason: 'Xác nhận.' }],
    };
    data.breakdown.perStep = data.breakdown.perStep.map((p) => (p.stepKey === 'sw_prod' ? { ...p, challenge: 'confirmed' as const } : p));
    renderTable(swOf(data));
    const body = bodyOf(stepButton('Khởi tạo biến tích'));
    expect(body.textContent).toContain('Căn cứ #3');
    expect(body.textContent).not.toContain('#3, #3');
    expect(body.textContent?.match(/Căn cứ riêng của lần kiểm tra lại/g)).toHaveLength(1);
  });

  it('cách không được chấm mà rubric không có mô tả bước: báo "Không tải được mô tả bước của cách này"', () => {
    const view = buildQsView({ ...QS_A, rubric: undefined });
    const bf = view.approaches.find((a) => a.key === 'brute_force')!;
    renderTable(bf);
    expect(screen.getByText('Không tải được mô tả bước của cách này')).toBeInTheDocument();
  });
});
