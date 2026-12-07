import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import {
  AnswerPane,
  hueFor,
  marksFor,
  marksWithoutLineBreakWhitespace,
} from './AnswerPane';
import type { SubmissionText } from '@/lib/api/grading';

const TEXT: SubmissionText = {
  paragraphs: ['Ưu điểm là mở rộng độc lập.', 'Nhược điểm là phân mảnh dữ liệu.'],
  spans: [
    { criterionId: 'c1', paragraph: 0, start: 11, end: 26 },
    // Giao hoàn toàn vào c1 - hai tiêu chí trích cùng một câu.
    { criterionId: 'c2', paragraph: 0, start: 19, end: 26 },
    { criterionId: 'c3', paragraph: 1, start: 0, end: 12 },
  ],
  unlocatable: ['c4'],
  truncatedByGrading: false,
};

const INDEX = new Map([
  ['c1', 0],
  ['c2', 1],
  ['c3', 2],
]);

function pane(over: Partial<SubmissionText> = {}, props: Record<string, unknown> = {}) {
  return render(
    <AnswerPane
      text={{ ...TEXT, ...over }}
      criterionIndexOf={(id) => INDEX.get(id) ?? 0}
      activeCriterionId={null}
      onSelectCriterion={vi.fn()}
      {...props}
    />,
  );
}

describe('hueFor', () => {
  it('tám màu riêng trước khi xoay vòng', () => {
    expect(hueFor(0)).toBe('hsl(var(--ev-1))');
    expect(hueFor(1)).toBe('hsl(var(--ev-2))');
    expect(hueFor(4)).toBe('hsl(var(--ev-5))');
    expect(hueFor(7)).toBe('hsl(var(--ev-8))');
    expect(hueFor(8)).toBe('hsl(var(--ev-1))');
  });

  it('index âm / không hữu hạn không trả undefined (tránh mark vàng UA)', () => {
    expect(hueFor(-1)).toBe('hsl(var(--ev-1))');
    expect(hueFor(Number.NaN)).toBe('hsl(var(--ev-1))');
  });
});

describe('marksFor', () => {
  it('chồng lấn: phần riêng giữ màu từng tiêu chí, vùng giao về span ngắn hơn', () => {
    // c1 [11,26], c2 [19,26] → [11,19]=c1, [19,26]=c2 (ngắn hơn thắng giao)
    expect(marksFor(TEXT.spans, 0)).toEqual([
      { criterionId: 'c1', paragraph: 0, start: 11, end: 19 },
      { criterionId: 'c2', paragraph: 0, start: 19, end: 26 },
    ]);
  });

  it('chồng lấn: tiêu chí đang chọn thắng vùng giao', () => {
    // prefer c1 → toàn [11,26] gộp về c1
    expect(marksFor(TEXT.spans, 0, 'c1')).toEqual([
      { criterionId: 'c1', paragraph: 0, start: 11, end: 26 },
    ]);
  });

  it('span bao trùm không nuốt màu của span con ở đoạn riêng', () => {
    // c1 bao cả hai dòng, c2 chỉ dòng 1 → dòng 1 màu c2, dòng 2 màu c1
    const spans = [
      { criterionId: 'c1', paragraph: 0, start: 0, end: 40 },
      { criterionId: 'c2', paragraph: 0, start: 0, end: 18 },
    ];
    expect(marksFor(spans, 0)).toEqual([
      { criterionId: 'c2', paragraph: 0, start: 0, end: 18 },
      { criterionId: 'c1', paragraph: 0, start: 18, end: 40 },
    ]);
  });

  it('ví dụ bài code: c1 (vowels) bao hai dòng, c2 (StringBuilder) lấy lại dòng 1', () => {
    const paragraph =
      '        StringBuilder sb = new StringBuilder();\n        String str = "aeiouAEIOU";';
    const sb = 'StringBuilder sb = new StringBuilder();';
    const sbAt = paragraph.indexOf(sb);
    const spans = [
      { criterionId: 'c1', paragraph: 0, start: 0, end: paragraph.length },
      { criterionId: 'c2', paragraph: 0, start: sbAt, end: sbAt + sb.length },
    ];
    expect(marksFor(spans, 0)).toEqual([
      { criterionId: 'c1', paragraph: 0, start: 0, end: sbAt },
      { criterionId: 'c2', paragraph: 0, start: sbAt, end: sbAt + sb.length },
      { criterionId: 'c1', paragraph: 0, start: sbAt + sb.length, end: paragraph.length },
    ]);
  });

  it('chỉ lấy span của đúng đoạn được hỏi', () => {
    expect(marksFor(TEXT.spans, 1)).toHaveLength(1);
    expect(marksFor(TEXT.spans, 1)[0].criterionId).toBe('c3');
  });

  it('đoạn không có span nào trả mảng rỗng', () => {
    expect(marksFor(TEXT.spans, 9)).toEqual([]);
  });

  it('chọn tiêu chí không xoá phần tô riêng của tiêu chí khác', () => {
    const spans = [
      { criterionId: 'c1', paragraph: 0, start: 0, end: 40 },
      { criterionId: 'c2', paragraph: 0, start: 0, end: 18 },
    ];
    // prefer c1 thắng vùng giao [0,18], nhưng [18,40] vẫn là c1 - c2 mất vì
    // toàn bộ nằm trong giao. prefer c2: [0,18]=c2, [18,40]=c1 vẫn còn.
    expect(marksFor(spans, 0, 'c2')).toEqual([
      { criterionId: 'c2', paragraph: 0, start: 0, end: 18 },
      { criterionId: 'c1', paragraph: 0, start: 18, end: 40 },
    ]);
  });
});

describe('marksWithoutLineBreakWhitespace', () => {
  it('tách mark khỏi xuống dòng và thụt lề hai đầu dòng', () => {
    const paragraph = '  foo\n  bar\n';
    const marks = [{ criterionId: 'c1', paragraph: 0, start: 0, end: 11 }];
    expect(marksWithoutLineBreakWhitespace(paragraph, marks)).toEqual([
      { criterionId: 'c1', paragraph: 0, start: 2, end: 5 },
      { criterionId: 'c1', paragraph: 0, start: 8, end: 11 },
    ]);
  });

  it('giữ khoảng trắng giữa các từ trên cùng một dòng', () => {
    const paragraph = 'mở rộng độc lập';
    const marks = [{ criterionId: 'c1', paragraph: 0, start: 0, end: 15 }];
    expect(marksWithoutLineBreakWhitespace(paragraph, marks)).toEqual([
      { criterionId: 'c1', paragraph: 0, start: 0, end: 15 },
    ]);
  });
});

describe('AnswerPane', () => {
  it('tô đúng đoạn theo span, không tự đi tìm chuỗi', () => {
    pane();
    const marks = screen.getAllByTestId('evidence-mark');
    // [11,19]=c1 "mở rộng ", [19,26]=c2 "độc lập"
    expect(marks[0]).toHaveTextContent('mở rộng');
    expect(marks[0]).toHaveAttribute('data-criterion', 'c1');
    expect(marks[1]).toHaveTextContent('độc lập');
    expect(marks[1]).toHaveAttribute('data-criterion', 'c2');
  });

  it('màu mark lấy từ criterionIndexOf - cùng hue với thẻ tiêu chí cùng index', () => {
    pane();
    const marks = screen.getAllByTestId('evidence-mark');
    expect(marks[0]).toHaveStyle({ backgroundColor: hueFor(0) });
    expect(marks[1]).toHaveStyle({ backgroundColor: hueFor(1) });
  });

  it('đoạn 0 tách hai vệt tô khi hai span chồng một phần', () => {
    pane();
    const paragraph = screen.getByTestId('paragraph-0');
    expect(paragraph.querySelectorAll('[data-testid="evidence-mark"]')).toHaveLength(2);
  });

  it('chọn tiêu chí bị chồng thì vùng giao đổi sang tiêu chí đó', () => {
    pane({}, { activeCriterionId: 'c2' });
    const marks = screen.getAllByTestId('evidence-mark');
    const inPara0 = marks.filter((m) => m.closest('[data-testid="paragraph-0"]'));
    // prefer c2: [11,19] vẫn c1 (không phủ bởi c2), [19,26] = c2
    expect(inPara0).toHaveLength(2);
    expect(inPara0[0]).toHaveAttribute('data-criterion', 'c1');
    expect(inPara0[1]).toHaveAttribute('data-criterion', 'c2');
  });

  it('bấm vào vệt tô thì báo tiêu chí ra ngoài', () => {
    const onSelectCriterion = vi.fn();
    pane({}, { onSelectCriterion });

    fireEvent.click(screen.getAllByTestId('evidence-mark')[0]);
    expect(onSelectCriterion).toHaveBeenCalledWith('c1');
  });

  it('đánh dấu vệt của tiêu chí đang chọn', () => {
    pane({}, { activeCriterionId: 'c3' });
    const marks = screen.getAllByTestId('evidence-mark');
    const active = marks.find((m) => m.getAttribute('data-criterion') === 'c3');
    expect(active).toHaveAttribute('data-active', 'true');
  });

  it('cảnh báo khi bài đã bị cắt LÚC CHẤM', () => {
    pane({ truncatedByGrading: true });
    // Phần không hiển thị ở đây cũng là phần AI chưa bao giờ đọc - giảng
    // viên cần biết cả hai vế.
    expect(screen.getByText(/phần cuối bài không được chấm/i)).toBeInTheDocument();
  });

  it('nội dung rỗng nói rõ lý do, không hiện khung trắng', () => {
    pane({ paragraphs: [''], spans: [] });
    expect(screen.getByText(/chưa đọc được nội dung/i)).toBeInTheDocument();
    expect(screen.queryByTestId('paragraph-0')).not.toBeInTheDocument();
  });

  it('layout code: giữ xuống dòng trong <pre>', () => {
    pane({ paragraphs: ['class A {\n  int x;\n}\n'], spans: [] }, { layout: 'code' });
    const block = screen.getByTestId('paragraph-0');
    expect(block.tagName).toBe('PRE');
    expect(block).toHaveClass('whitespace-pre-wrap');
    expect(block.textContent).toContain('\n');
  });

  it('layout code: không tô xuống dòng / thụt lề trong mark', () => {
    pane(
      {
        paragraphs: ['  foo\n  bar\n'],
        spans: [{ criterionId: 'c1', paragraph: 0, start: 0, end: 11 }],
      },
      { layout: 'code' },
    );
    const marks = screen.getAllByTestId('evidence-mark');
    expect(marks).toHaveLength(2);
    expect(marks[0]).toHaveTextContent('foo');
    expect(marks[1]).toHaveTextContent('bar');
    for (const mark of marks) {
      expect(mark.textContent).not.toMatch(/\n/);
    }
  });

  it('StringBuilder vs vowels: mỗi dòng đúng màu tiêu chí, không cùng vàng tiêu chí 1', () => {
    const paragraph =
      '        StringBuilder sb = new StringBuilder();\n        String str = "aeiouAEIOU";';
    const sb = 'StringBuilder sb = new StringBuilder();';
    const str = 'String str = "aeiouAEIOU";';
    const sbAt = paragraph.indexOf(sb);
    const strAt = paragraph.indexOf(str);
    pane(
      {
        paragraphs: [paragraph],
        spans: [
          { criterionId: 'c1', paragraph: 0, start: 0, end: paragraph.length },
          { criterionId: 'c2', paragraph: 0, start: sbAt, end: sbAt + sb.length },
        ],
      },
      {
        layout: 'code',
        visibleCriterionIds: new Set(['c1', 'c2']),
      },
    );
    const marks = screen.getAllByTestId('evidence-mark');
    const byCriterion = Object.fromEntries(
      marks.map((m) => [m.getAttribute('data-criterion'), m]),
    );
    expect(byCriterion.c2).toHaveTextContent(sb);
    expect(byCriterion.c2).toHaveAttribute('data-ev-index', '1');
    expect(byCriterion.c2).toHaveStyle({ backgroundColor: hueFor(1) });
    expect(byCriterion.c1).toHaveTextContent(str);
    expect(byCriterion.c1).toHaveAttribute('data-ev-index', '0');
    expect(byCriterion.c1).toHaveStyle({ backgroundColor: hueFor(0) });
  });

  it('ẩn span không thuộc visibleCriterionIds', () => {
    pane(
      {},
      { visibleCriterionIds: new Set(['c1']) },
    );
    const marks = screen.getAllByTestId('evidence-mark');
    expect(marks.every((m) => m.getAttribute('data-criterion') === 'c1')).toBe(true);
    expect(screen.queryByTestId('paragraph-1')?.querySelector('[data-testid="evidence-mark"]')).toBeNull();
  });

  it('bôi đen đủ dài thì đề nghị gán làm minh chứng', () => {
    const onPin = vi.fn();
    pane({}, { onPin });
    vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'mở rộng độc lập',
    } as unknown as Selection);

    fireEvent.mouseUp(screen.getByTestId('paragraph-0').parentElement!);
    expect(onPin).toHaveBeenCalledWith('mở rộng độc lập');
  });

  it('bôi đen quá ngắn thì bỏ qua', () => {
    const onPin = vi.fn();
    pane({}, { onPin });
    vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'là',
    } as unknown as Selection);

    fireEvent.mouseUp(screen.getByTestId('paragraph-0').parentElement!);
    // Cùng ngưỡng MIN_EVIDENCE_CHARS của server: dưới 10 ký tự thì một chuỗi
    // khớp bừa vào gần như mọi bài tiếng Việt.
    expect(onPin).not.toHaveBeenCalled();
  });
});
