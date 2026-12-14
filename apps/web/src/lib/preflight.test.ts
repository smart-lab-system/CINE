import { describe, expect, it } from 'vitest';
import { preflightOf, type PreflightInput } from './preflight';
import { criterion, overview } from '@/app/teacher/rules/_components/fixtures';
import type { Rubric } from './api/grading';

const rubric: Rubric = {
  id: 'ru-1', teacherId: 't', name: 'CTDL', version: 2, isActive: true, totalPoints: 10,
  criteria: [
    { id: 'c1', key: 'tinh_dung', description: 'Tính đúng', maxPoints: 6 },
    { id: 'c2', key: 'trinh_bay', description: 'Trình bày', maxPoints: 4 },
  ],
};

const base = (over: Partial<PreflightInput> = {}): PreflightInput => ({
  counts: { fullySubmitted: 30, partial: 2, attendedNoSubmission: 0, neverAttended: 0 },
  hasRubricId: true,
  rubric,
  readiness: { hasQuestion: true, hasModelAnswer: true },
  deliverables: [],
  bundle: { pinned: false, total: 0, approved: 0 },
  board: overview({
    rubricName: 'CTDL',
    criteria: [
      criterion({ key: 'tinh_dung', description: 'Tính đúng', maxPoints: 6, errorCount: 1 }),
      criterion({ key: 'trinh_bay', description: 'Trình bày', maxPoints: 4, errorCount: 1 }),
    ],
  }),
  dirty: false,
  ...over,
});

const codeDeliverable = (over: Partial<PreflightInput['deliverables'][number]> = {}): PreflightInput['deliverables'][number] => ({
  deliverableType: 'code_project', language: 'python', pipeline: 'investigator', ...over,
});

const row = (input: PreflightInput, key: string) => preflightOf(input).rows.find((r) => r.key === key)!;

describe('preflightOf - the "Trước khi bắt đầu" column (spec §3.7)', () => {
  it('a session that is fully prepared can start, and says how many results it will grade', () => {
    const out = preflightOf(base());
    expect(out.canStart).toBe(true);
    expect(out.reason).toBeNull();
    expect(out.collected).toBe(32);
  });

  describe('ceiling (Rubric)', () => {
    it('ok: names the rubric, its version, total and number of criteria', () => {
      expect(row(base(), 'ceiling')).toMatchObject({ status: 'ok', text: 'CTDL - phiên bản 2, 10,0 điểm, 2 tiêu chí' });
    });
    it('blocks when no rubric is pinned', () => {
      const input = base({ hasRubricId: false, rubric: undefined });
      expect(row(input, 'ceiling').status).toBe('block');
      expect(preflightOf(input).canStart).toBe(false);
      expect(preflightOf(input).reason).toMatch(/chưa gắn rubric/);
    });
    it('blocks when the pinned rubric cannot be found', () => {
      expect(row(base({ rubric: undefined }), 'ceiling').text).toMatch(/Không tìm thấy rubric/);
    });
    it('blocks a rubric with no criteria (the server refuses it too)', () => {
      expect(row(base({ rubric: { ...rubric, criteria: [] } }), 'ceiling').status).toBe('block');
    });
    it('QS: ceiling nói cách giải / bước, không đếm tiêu chí QA', () => {
      const qsRubric: Rubric = {
        ...rubric,
        kind: 'qs',
        approaches: [
          {
            key: 'a1',
            name: 'Quy hoạch động',
            maxPoints: 10,
            steps: [
              { key: 's1', description: 'Công thức', maxPoints: 6 },
              { key: 's2', description: 'Cài đặt', maxPoints: 4 },
            ],
          },
          {
            key: 'a2',
            name: 'Tham lam',
            maxPoints: 8,
            steps: [{ key: 's3', description: 'Chứng minh', maxPoints: 8 }],
          },
        ],
        criteria: [
          { id: 'c1', key: 's1', description: 'Công thức', maxPoints: 6, approachKey: 'a1' },
          { id: 'c2', key: 's2', description: 'Cài đặt', maxPoints: 4, approachKey: 'a1' },
          { id: 'c3', key: 's3', description: 'Chứng minh', maxPoints: 8, approachKey: 'a2' },
        ],
      };
      const r = row(
        base({
          rubric: qsRubric,
          board: overview({ rubricName: 'CTDL', kind: 'qs', approaches: qsRubric.approaches }),
        }),
        'ceiling',
      );
      expect(r.label).toBe('Rubric QS');
      expect(r.text).toMatch(/2 cách giải/);
      expect(r.text).toMatch(/3 bước/);
      expect(r.text).toMatch(/max một cách giải/);
      expect(r.text).not.toMatch(/tiêu chí/);
    });
  });

  describe('rules row for QS', () => {
    it('QS: ok với nhãn Cấu trúc QS, không nói bảng lỗi QA', () => {
      const qsBoard = overview({
        rubricName: 'CTDL',
        kind: 'qs',
        errorCount: 0,
        unpricedCount: 0,
        criteria: [],
      });
      const r = row(base({ board: qsBoard, rubric: { ...rubric, kind: 'qs', approaches: [] } }), 'rules');
      expect(r.label).toBe('Cấu trúc QS');
      expect(r.status).toBe('ok');
      expect(r.text).toMatch(/QS/);
      expect(r.text).toMatch(/AI chọn/);
      expect(r.link?.label).toBe('Mở cấu trúc QS');
      expect(r.text).not.toMatch(/mọi tiêu chí đã có lỗi/i);
    });
  });

  describe('question (Đề bài) - required by the spec', () => {
    it('ok when chosen', () => {
      expect(row(base(), 'question').status).toBe('ok');
    });
    it('blocks when not chosen, pointing at where to choose it', () => {
      const input = base({ readiness: { hasQuestion: false, hasModelAnswer: false } });
      expect(row(input, 'question').status).toBe('block');
      expect(row(input, 'question').text).toMatch(/khối "Đề bài"/);
    });
    it('blocks while readiness is still loading - no guessing', () => {
      const r = row(base({ readiness: undefined }), 'question');
      expect(r.status).toBe('block');
      expect(r.text).toMatch(/Đang đọc/);
    });
  });

  describe('model answer (Đáp án mẫu) - not required', () => {
    it('ok when present', () => {
      expect(row(base(), 'answer').status).toBe('ok');
    });
    it('a warning, not a block, when missing; says how to add one, and no "cần backend" label', () => {
      const input = base({ readiness: { hasQuestion: true, hasModelAnswer: false } });
      const r = row(input, 'answer');
      expect(r).toMatchObject({ status: 'warn' });
      expect(r.text).toMatch(/Tải mã đáp án|sinh đáp án mẫu/);
      expect(preflightOf(input).canStart).toBe(true);
    });
    it('code only (mã để chạy thử, không có tài liệu): a warning that says the grader cannot read it', () => {
      const input = base({ readiness: { hasQuestion: true, hasModelAnswer: false, hasAnswerSource: true } });
      const r = row(input, 'answer');
      expect(r.status).toBe('warn');
      expect(r.text).toMatch(/chạy thử/);
      expect(r.text).toMatch(/AI chấm chưa có tài liệu/);
    });
  });

  describe('test bundle (Gói test) - the server needs a PINNED bundle for code submissions', () => {
    it('not needed without a code deliverable', () => {
      expect(row(base(), 'bundle')).toMatchObject({ status: 'ok' });
    });
    // G1 §3: the server only demands a bundle for investigator-path submissions, so the UI must not ask for more.
    it('not needed when every code deliverable is graded by reading', () => {
      const input = base({ deliverables: [codeDeliverable({ language: 'java', pipeline: 'one_shot' }), codeDeliverable({ language: null, pipeline: 'one_shot' })] });
      expect(row(input, 'bundle')).toMatchObject({ status: 'ok' });
      expect(preflightOf(input).canStart).toBe(true);
    });
    it('ok when a bundle is pinned', () => {
      expect(row(base({ deliverables: [codeDeliverable()], bundle: { pinned: true, total: 1, approved: 1 } }), 'bundle').status).toBe('ok');
    });
    it.each([
      [{ pinned: false, total: 0, approved: 0 }, /Chưa có gói test nào/],
      [{ pinned: false, total: 2, approved: 0 }, /chưa duyệt/],
      [{ pinned: false, total: 2, approved: 1 }, /chưa ghim/],
    ])('blocks and says the next step (%j)', (bundle, text) => {
      const input = base({ deliverables: [codeDeliverable()], bundle });
      expect(row(input, 'bundle').status).toBe('block');
      expect(row(input, 'bundle').text).toMatch(text);
      expect(row(input, 'bundle').text).toMatch(/khối "Gói test"/);
      expect(preflightOf(input).canStart).toBe(false);
    });
    it('môn chấm thủ công: không đòi gói test dù có deliverable investigator', () => {
      const input = base({
        usesAiGrading: false,
        deliverables: [codeDeliverable()],
        bundle: { pinned: false, total: 0, approved: 0 },
      });
      expect(row(input, 'bundle')).toMatchObject({ status: 'ok' });
      expect(row(input, 'bundle').text).toMatch(/chấm thủ công theo rubric/);
      expect(preflightOf(input).canStart).toBe(true);
    });
  });

  describe('Bảng lỗi của rubric đã ghim - cảnh báo, không bao giờ chặn', () => {
    const board = (over: Parameters<typeof overview>[0]) => overview({ rubricName: 'CTDL', ...over });

    it('ok khi mọi lỗi có điểm trừ và mọi tiêu chí có lỗi', () => {
      expect(row(base(), 'rules').status).toBe('ok');
    });
    it('đếm lỗi chưa có điểm trừ và nói bài dính chúng sẽ cần giảng viên', () => {
      const input = base({ board: board({ unpricedCount: 2 }) });
      expect(row(input, 'rules')).toMatchObject({ status: 'warn' });
      expect(row(input, 'rules').text).toMatch(/2 lỗi chưa có điểm trừ/);
      expect(preflightOf(input).canStart).toBe(true);
    });
    it('gọi tên tiêu chí chưa có lỗi, và dẫn thẳng tới đúng rubric', () => {
      const input = base({
        board: board({ criteria: [criterion({ key: 'tinh_dung', description: 'Tính đúng', errorCount: 1 }), criterion({ key: 'trinh_bay', description: 'Trình bày', errorCount: 0 })] }),
      });
      expect(row(input, 'rules').text).toMatch(/Trình bày chưa có lỗi nào/);
      expect(row(input, 'rules').link).toEqual({ href: '/teacher/rules?rubric=CTDL', label: 'Mở Bảng lỗi' });
    });
    it('tiêu chí đã đánh dấu không trừ điểm thì không bị nhắc', () => {
      const input = base({
        board: board({ criteria: [criterion({ key: 'tinh_dung', errorCount: 1 }), criterion({ key: 'trinh_bay', description: 'Trình bày', errorCount: 0, waiverId: 'w1' })] }),
      });
      expect(row(input, 'rules').status).toBe('ok');
    });
    it('rubric chưa có lỗi nào: nói bài sẽ chuyển sang "Cần bạn xem"', () => {
      const input = base({ board: board({ criteria: [criterion({ errorCount: 0 })] }) });
      expect(row(input, 'rules').text).toMatch(/chưa có lỗi nào/);
      expect(row(input, 'rules').text).toMatch(/Cần bạn xem/);
    });
    it('chưa đọc xong Bảng lỗi: cảnh báo "đang đọc", không chặn', () => {
      const input = base({ board: undefined });
      expect(row(input, 'rules')).toMatchObject({ status: 'warn' });
      expect(row(input, 'rules').text).toMatch(/Đang đọc Bảng lỗi/);
      expect(preflightOf(input).canStart).toBe(true);
    });
  });

  describe('results to grade (Số bài sẽ chấm)', () => {
    it('blocks with nothing collected - the server would answer "queued: 0" and look like it worked', () => {
      const input = base({ counts: { fullySubmitted: 0, partial: 0, attendedNoSubmission: 3, neverAttended: 2 } });
      expect(row(input, 'count').status).toBe('block');
      expect(preflightOf(input).canStart).toBe(false);
    });
    it('says the number graded, and the students who will NOT be', () => {
      const input = base({ counts: { fullySubmitted: 30, partial: 2, attendedNoSubmission: 3, neverAttended: 5 } });
      expect(row(input, 'count').text).toBe('32 bài đã thu sẽ được chấm. 3 sinh viên vào phòng nhưng không có bài, 5 vắng - không chấm.');
    });
    it('says only what is true when nobody is missing', () => {
      expect(row(base(), 'count').text).toBe('32 bài đã thu sẽ được chấm.');
    });
  });

  describe('code language (G1 §3) - counted by the backend pipeline, never blocking', () => {
    it('no row without a code deliverable', () => {
      expect(preflightOf(base()).rows.some((r) => r.key === 'language')).toBe(false);
    });
    it('all run in the run environment → ok, no warning', () => {
      const r = row(base({ deliverables: [codeDeliverable(), codeDeliverable({ language: 'cpp' })], bundle: { pinned: true, total: 1, approved: 1 } }), 'language');
      expect(r.status).toBe('ok');
      expect(r.text).toBe('2 bài code chạy trong môi trường chạy bài.');
    });
    it('some graded by reading → warns with the counts, and how many never declared a language', () => {
      const input = base({
        deliverables: [codeDeliverable(), codeDeliverable({ language: 'java', pipeline: 'one_shot' }), codeDeliverable({ language: null, pipeline: 'one_shot' })],
        bundle: { pinned: true, total: 1, approved: 1 },
      });
      const r = row(input, 'language');
      expect(r.status).toBe('warn');
      expect(r.text).toBe('1 bài code chạy trong môi trường chạy bài; 2 bài code chấm bằng đọc mã, không chạy (1 bài chưa khai ngôn ngữ).');
      expect(preflightOf(input).canStart).toBe(true);
    });
    it('documents and images are not counted as code', () => {
      const input = base({ deliverables: [{ deliverableType: 'document', language: null, pipeline: 'one_shot' }] });
      expect(preflightOf(input).rows.some((r) => r.key === 'language')).toBe(false);
    });
  });

  describe('unsaved reference (Review Focus 2)', () => {
    it('blocks starting while the reference form has unsaved changes', () => {
      const input = base({ dirty: true });
      expect(row(input, 'reference').status).toBe('block');
      expect(preflightOf(input).reason).toMatch(/Lưu tài liệu chấm/);
      expect(preflightOf(input).canStart).toBe(false);
    });
    it('no such row when clean', () => {
      expect(preflightOf(base()).rows.some((r) => r.key === 'reference')).toBe(false);
    });
  });

  describe('blueprint - phiên nhiều file bắt buộc', () => {
    it('chưa xác nhận thì chặn, và không có dòng này khi phiên một file', () => {
      expect(preflightOf(base()).rows.some((r) => r.key === 'blueprint')).toBe(false);
      const pending = base({ blueprintConfirmed: false });
      expect(row(pending, 'blueprint').status).toBe('block');
      expect(preflightOf(pending).canStart).toBe(false);
      expect(preflightOf(pending).reason).toMatch(/Xác nhận đề cương/);
    });

    it('đã xác nhận thì dòng ổn và được bắt đầu', () => {
      const confirmed = base({ blueprintConfirmed: true });
      expect(row(confirmed, 'blueprint')).toMatchObject({ status: 'ok', text: 'Đề cương đã xác nhận.' });
      expect(preflightOf(confirmed).canStart).toBe(true);
    });
  });

  describe('mode review - “Đã dùng để chấm”', () => {
    it('states facts and drops the instructions to go fix something', () => {
      const input = base({
        mode: 'review',
        hasRubricId: false,
        rubric: undefined,
        readiness: { hasQuestion: false, hasModelAnswer: false },
        deliverables: [codeDeliverable()],
        bundle: { pinned: false, total: 0, approved: 0 },
        dirty: true,
      });
      const out = preflightOf(input);
      expect(out.rows.map((r) => r.text).join(' ')).not.toMatch(/hãy|bên trái|Lưu tài liệu|Không chặn việc bắt đầu/);
      expect(row(input, 'ceiling').text).toBe('Phiên chưa gắn rubric.');
      expect(row(input, 'question').text).toBe('Chưa chỉ định đề bài.');
      expect(row(input, 'answer').text).toBe('Chưa có đáp án mẫu.');
      expect(row(input, 'bundle').text).toBe('Chưa có gói test nào.');
      expect(row(input, 'count').label).toBe('Số bài đã thu');
      expect(out.rows.some((r) => r.key === 'reference')).toBe(false);
    });

    it('a prepared session recaps the collected count in the past', () => {
      const input = base({ mode: 'review', bundle: { pinned: true, total: 1, approved: 1 } });
      expect(row(input, 'count').text).toBe('32 bài đã thu.');
      expect(row(input, 'bundle').text).toBe('Phiên không có bài code chạy trong môi trường chạy bài - không cần gói test.');
    });
  });

  it('the reason is the FIRST blocking row', () => {
    const input = base({ hasRubricId: false, rubric: undefined, readiness: { hasQuestion: false, hasModelAnswer: false } });
    expect(preflightOf(input).reason).toBe(row(input, 'ceiling').text);
  });
});

// D10: rubric theo câu hỏi chưa chấm được bằng đường điều tra. Màn này chỉ biết rubric của câu mặc định, nên đây là gợi ý
// sớm; máy chủ chặn đúng từng câu (apps/api grading-run.service).
describe('preflightOf - D10: rubric theo câu hỏi + bài chạy bằng đường điều tra', () => {
  const qsRubric: Rubric = {
    ...rubric,
    kind: 'qs',
    criteria: [],
    approaches: [{ key: 'a1', name: 'Cách 1', maxPoints: 10, steps: [{ key: 's1', description: 'Bước 1', maxPoints: 10 }] }],
  };
  const withQs = (over: Partial<PreflightInput> = {}) =>
    base({ rubric: qsRubric, deliverables: [codeDeliverable()], bundle: { pinned: true, total: 1, approved: 1 }, ...over });

  it('rubric theo câu hỏi + một bài đi đường điều tra: chặn, và lý do là câu chuẩn', () => {
    const out = preflightOf(withQs());
    expect(row(withQs(), 'qs_investigator')).toMatchObject({ status: 'block' });
    expect(out.canStart).toBe(false);
    expect(out.reason).toMatch(/Rubric theo câu hỏi chưa chấm được bằng đường điều tra/);
  });

  it('rubric theo câu hỏi + bài chấm bằng đọc (one_shot): không chặn', () => {
    const input = withQs({ deliverables: [codeDeliverable({ language: 'java', pipeline: 'one_shot' })] });
    expect(preflightOf(input).rows.find((r) => r.key === 'qs_investigator')).toBeUndefined();
    expect(preflightOf(input).canStart).toBe(true);
  });

  it('rubric chung + bài đi đường điều tra: không có dòng này', () => {
    const input = base({ deliverables: [codeDeliverable()], bundle: { pinned: true, total: 1, approved: 1 } });
    expect(preflightOf(input).rows.find((r) => r.key === 'qs_investigator')).toBeUndefined();
  });

  it('môn chấm thủ công (usesAiGrading false): không chặn', () => {
    const input = withQs({ usesAiGrading: false });
    expect(preflightOf(input).rows.find((r) => r.key === 'qs_investigator')).toBeUndefined();
  });

  it('màn xem lại: dòng vẫn có nhưng là câu sự thật, không hướng dẫn', () => {
    const r = row(withQs({ mode: 'review' }), 'qs_investigator');
    expect(r.status).toBe('block');
    expect(r.text).toMatch(/chưa chấm được/);
    expect(r.text).not.toMatch(/Dùng rubric chung/);
  });

  // Spec B D8: máy chủ báo cờ QS_INVESTIGATION_ENABLED qua tổng quan phiên. Chỉ đúng `true` mới bỏ dòng chặn; vắng hay
  // `false` giữ nguyên hành vi của kế hoạch chốt chặn (các ca ở trên không truyền trường này).
  it('cờ bật (qsInvestigationEnabled true): không còn dòng chặn, bắt đầu được', () => {
    const input = withQs({ qsInvestigationEnabled: true });
    expect(preflightOf(input).rows.find((r) => r.key === 'qs_investigator')).toBeUndefined();
    expect(preflightOf(input).canStart).toBe(true);
    expect(preflightOf(withQs({ qsInvestigationEnabled: true, mode: 'review' })).rows.find((r) => r.key === 'qs_investigator')).toBeUndefined();
  });

  it('cờ tắt (false) hay vắng: vẫn chặn như kế hoạch chốt chặn', () => {
    for (const input of [withQs({ qsInvestigationEnabled: false }), withQs()]) {
      expect(row(input, 'qs_investigator').status).toBe('block');
      expect(preflightOf(input).canStart).toBe(false);
      expect(preflightOf(input).reason).toMatch(/Rubric theo câu hỏi chưa chấm được bằng đường điều tra/);
    }
  });
});
