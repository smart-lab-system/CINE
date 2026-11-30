import { describe, expect, it } from 'vitest';
import { formatDeliverableColumnLabel } from './deliverable-display';

describe('formatDeliverableColumnLabel', () => {
  it('làm sạch mẫu có placeholder {MSSV} hoặc wildcard * thành nhãn dễ đọc', () => {
    expect(formatDeliverableColumnLabel('{MSSV}_*.ZIP')).toBe('File nộp (ZIP)');
    expect(formatDeliverableColumnLabel('{MSSV}_ERD.PNG')).toBe('ERD (PNG)');
    expect(formatDeliverableColumnLabel('{MSSV}.cpp')).toBe('File nộp (CPP)');
    expect(formatDeliverableColumnLabel('{MSSV}_Bao_Cao.docx')).toBe('Bao Cao (DOCX)');
  });

  it('giữ nguyên tên file cố định không chứa token kỹ thuật', () => {
    expect(formatDeliverableColumnLabel('Cau1.docx')).toBe('Cau1.docx');
    expect(formatDeliverableColumnLabel('bai.zip')).toBe('bai.zip');
    expect(formatDeliverableColumnLabel('BaiTap')).toBe('BaiTap');
  });

  it('xử lý chuỗi rỗng và đuôi file chứa wildcard hoặc placeholder', () => {
    expect(formatDeliverableColumnLabel('')).toBe('File nộp');
    expect(formatDeliverableColumnLabel('   ')).toBe('File nộp');
    expect(formatDeliverableColumnLabel('{MSSV}.*')).toBe('File nộp');
    expect(formatDeliverableColumnLabel('{MSSV}_ERD.*')).toBe('ERD');
    expect(formatDeliverableColumnLabel('{MSSV}.{EXT}')).toBe('File nộp');
  });
});
