import type { GradingPipeline } from './grading-model.types';
import {
  type BlockedCell,
  isQsOnInvestigator,
  QS_INVESTIGATION_ENV,
  QS_ON_INVESTIGATOR_MESSAGE,
  qsOnInvestigatorMessage,
  readQsInvestigationEnabled,
} from './qs-investigator-guard';

describe('readQsInvestigationEnabled — QS_INVESTIGATION_ENABLED (D8, mặc định TẮT)', () => {
  it('tên biến môi trường đúng như spec', () => {
    expect(QS_INVESTIGATION_ENV).toBe('QS_INVESTIGATION_ENABLED');
  });

  it('không đặt → tắt, không cảnh báo', () => {
    expect(readQsInvestigationEnabled({})).toEqual({ enabled: false, warning: null });
  });

  it('"true" → bật, không cảnh báo', () => {
    expect(readQsInvestigationEnabled({ QS_INVESTIGATION_ENABLED: 'true' })).toEqual({ enabled: true, warning: null });
  });

  it('" true " → bật (bỏ khoảng trắng hai đầu)', () => {
    expect(readQsInvestigationEnabled({ QS_INVESTIGATION_ENABLED: ' true ' })).toEqual({ enabled: true, warning: null });
  });

  it('"false" → tắt, không cảnh báo (đặt tắt rõ ràng không phải lỗi gõ)', () => {
    expect(readQsInvestigationEnabled({ QS_INVESTIGATION_ENABLED: 'false' })).toEqual({ enabled: false, warning: null });
    expect(readQsInvestigationEnabled({ QS_INVESTIGATION_ENABLED: ' false ' })).toEqual({ enabled: false, warning: null });
  });

  it.each(['', '   ', 'TRUE', 'True', '1', 'yes', 'on', 'tru'])(
    'giá trị %j → TẮT kèm cảnh báo nêu tên biến và giá trị đã đặt (giá trị dễ dãi phải là giá trị an toàn)',
    (raw) => {
      const r = readQsInvestigationEnabled({ QS_INVESTIGATION_ENABLED: raw });
      expect(r.enabled).toBe(false);
      expect(r.warning).not.toBeNull();
      expect(r.warning).toContain('QS_INVESTIGATION_ENABLED');
      expect(r.warning).toContain(JSON.stringify(raw));
    },
  );

  it('chỉ đọc đúng biến của nó, không nhìn biến khác', () => {
    expect(readQsInvestigationEnabled({ GRADING_AUTO_NO_ERROR: 'true', QS_ENABLED: 'true' })).toEqual({
      enabled: false,
      warning: null,
    });
  });
});

describe('isQsOnInvestigator với cờ QS_INVESTIGATION_ENABLED', () => {
  const FLAG_ON = { QS_INVESTIGATION_ENABLED: 'true' };
  const FLAG_OFF = {};

  it('cờ tắt (không đặt) → vẫn chặn investigator + qs', () => {
    expect(isQsOnInvestigator({ pipeline: 'investigator', rubricKind: 'qs' }, FLAG_OFF)).toBe(true);
  });

  it('cờ đặt "false" → vẫn chặn', () => {
    expect(isQsOnInvestigator({ pipeline: 'investigator', rubricKind: 'qs' }, { QS_INVESTIGATION_ENABLED: 'false' })).toBe(true);
  });

  it('cờ đặt giá trị lạ ("1", "TRUE") → vẫn chặn (không bật nhầm)', () => {
    expect(isQsOnInvestigator({ pipeline: 'investigator', rubricKind: 'qs' }, { QS_INVESTIGATION_ENABLED: '1' })).toBe(true);
    expect(isQsOnInvestigator({ pipeline: 'investigator', rubricKind: 'qs' }, { QS_INVESTIGATION_ENABLED: 'TRUE' })).toBe(true);
  });

  it('cờ bật → không chặn investigator + qs', () => {
    expect(isQsOnInvestigator({ pipeline: 'investigator', rubricKind: 'qs' }, FLAG_ON)).toBe(false);
    expect(isQsOnInvestigator({ pipeline: 'investigator', rubricKind: 'qs' }, { QS_INVESTIGATION_ENABLED: ' true ' })).toBe(false);
  });

  it.each<[GradingPipeline, 'qa' | 'qs', 'bật' | 'tắt']>([
    ['investigator', 'qa', 'bật'],
    ['investigator', 'qa', 'tắt'],
    ['one_shot', 'qs', 'bật'],
    ['one_shot', 'qs', 'tắt'],
    ['one_shot', 'qa', 'bật'],
    ['one_shot', 'qa', 'tắt'],
  ])('%s + %s không bao giờ bị chặn, cờ %s', (pipeline, rubricKind, state) => {
    expect(isQsOnInvestigator({ pipeline, rubricKind }, state === 'bật' ? FLAG_ON : FLAG_OFF)).toBe(false);
  });

  describe('không truyền env → đọc process.env MỖI LẦN gọi', () => {
    const original = process.env[QS_INVESTIGATION_ENV];
    afterEach(() => {
      if (original === undefined) delete process.env[QS_INVESTIGATION_ENV];
      else process.env[QS_INVESTIGATION_ENV] = original;
    });

    it('đổi process.env giữa hai lần gọi thì kết quả đổi theo', () => {
      const cell = { pipeline: 'investigator', rubricKind: 'qs' } as const;
      delete process.env[QS_INVESTIGATION_ENV];
      expect(isQsOnInvestigator(cell)).toBe(true);
      process.env[QS_INVESTIGATION_ENV] = 'true';
      expect(isQsOnInvestigator(cell)).toBe(false);
      process.env[QS_INVESTIGATION_ENV] = 'false';
      expect(isQsOnInvestigator(cell)).toBe(true);
      delete process.env[QS_INVESTIGATION_ENV];
      expect(isQsOnInvestigator(cell)).toBe(true);
    });
  });
});

describe('isQsOnInvestigator', () => {
  it('chặn bài đi đường điều tra có rubric theo câu hỏi', () => {
    expect(isQsOnInvestigator({ pipeline: 'investigator', rubricKind: 'qs' })).toBe(true);
  });

  it.each<[GradingPipeline, 'qa' | 'qs']>([
    ['investigator', 'qa'],
    ['one_shot', 'qs'],
    ['one_shot', 'qa'],
  ])('không chặn %s + %s', (pipeline, rubricKind) => {
    expect(isQsOnInvestigator({ pipeline, rubricKind })).toBe(false);
  });
});

describe('qsOnInvestigatorMessage', () => {
  const cell = (over: Partial<BlockedCell> = {}): BlockedCell => ({
    problemLabel: 'Câu 2',
    rubricName: 'Tích lớn nhất',
    submissions: 3,
    ...over,
  });

  it('bắt đầu bằng thông báo chuẩn và liệt kê từng ô bị chặn', () => {
    const text = qsOnInvestigatorMessage([cell()]);
    expect(text.startsWith(QS_ON_INVESTIGATOR_MESSAGE)).toBe(true);
    expect(text).toContain('Câu 2');
    expect(text).toContain('Tích lớn nhất');
    expect(text).toContain('3 bài');
    expect(text).not.toContain('§');
  });

  it('thông báo chuẩn giữ nguyên văn của spec', () => {
    expect(QS_ON_INVESTIGATOR_MESSAGE).toBe(
      'Rubric theo câu hỏi chưa chấm được bằng đường điều tra bài code. Dùng rubric chung cho câu này, hoặc đợi tính năng này.',
    );
  });

  it('nhiều ô: mỗi ô một mục, thứ tự giữ nguyên', () => {
    const text = qsOnInvestigatorMessage([
      cell({ problemLabel: 'Câu 3', rubricName: 'B', submissions: 1 }),
      cell({ problemLabel: 'Câu 1', rubricName: 'A', submissions: 2 }),
    ]);
    expect(text.indexOf('Câu 3')).toBeGreaterThan(-1);
    expect(text.indexOf('Câu 3')).toBeLessThan(text.indexOf('Câu 1'));
    expect(text).toContain('1 bài');
    expect(text).toContain('2 bài');
  });

  it('danh sách rỗng thì ném lỗi, không trả chuỗi rỗng ngầm', () => {
    expect(() => qsOnInvestigatorMessage([])).toThrow();
  });
});
