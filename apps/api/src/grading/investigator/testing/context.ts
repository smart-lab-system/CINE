import { DEFAULT_BUDGET } from '../budget';
import { InvestigationContext, QsContext } from '../types';

/** Ngữ cảnh tí hon cho test đơn vị của vòng điều tra — không có Docker, không có model. */
export const CTX: InvestigationContext = {
  language: 'cpp',
  problemStatement: 'Sắp xếp tăng dần.',
  requiredComplexity: 'O(n log n)',
  submission: { files: [{ path: 'main.cpp', content: 'int f();\n' }] },
  driver: 'int main(){}\n',
  entry: null,
  testBundle: {
    id: 'sap-xep@abc',
    cases: [
      { name: 'cb1', group: 'co_ban', input: '1\n', expected: 'BÍ MẬT_MONG_ĐỢI\n' },
      { name: 'cb2', group: 'co_ban', input: '2\n', expected: '2\n' },
      { name: 'tl1', group: 'trung_lap', input: '3\n', expected: '3\n' },
    ],
  },
  modelAnswerAvailable: true,
  rules: [
    { ruleKey: 'sai_ca_co_ban', title: 'Sai ca cơ bản', criterionKey: 'tinh_dung', priced: true, checkedBy: 'machine', machineNote: 'nhóm test co_ban' },
    { ruleKey: 'chu_thich_sai', title: 'Chú thích sai', criterionKey: 'trinh_bay', priced: false, checkedBy: 'model', machineNote: null },
  ],
  budget: DEFAULT_BUDGET,
};

/**
 * `CTX` với rubric theo câu hỏi: hai cách giải nhỏ, không bảng lỗi. Khoá bước theo quy ước `{approachKey}_s{n}`
 * (`assignQsStepKeys`). Tổng mark: tron 5, chen 2,5 → M = 5.
 */
export const QS_CTX: InvestigationContext & { qs: QsContext } = {
  ...CTX,
  rules: [],
  qs: {
    approaches: [
      {
        key: 'tron',
        name: 'Sắp xếp trộn',
        steps: [
          { key: 'tron_s1', description: 'Chia đôi mảng đệ quy', maxPoints: 2 },
          { key: 'tron_s2', description: 'Trộn hai nửa đã sắp', maxPoints: 3 },
        ],
      },
      {
        key: 'chen',
        name: 'Sắp xếp chèn',
        steps: [
          { key: 'chen_s1', description: 'Duyệt từ phần tử thứ hai', maxPoints: 1 },
          { key: 'chen_s2', description: 'Chèn phần tử vào đúng vị trí', maxPoints: 1.5 },
        ],
      },
    ],
  },
};
