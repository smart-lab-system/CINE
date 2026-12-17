import { describe, expect, it } from 'vitest';
import { decideExamBind } from './exam-bind';
import { parseWireMessage } from './lan-protocol';
import { StudentNode } from './student-node';

describe('decideExamBind', () => {
  const report = { examSessionId: 'exam-1', sessionCode: 'ab12cd', mssv: 'SV001' };

  it('adopts the first session a student reports', () => {
    expect(decideExamBind(null, report)).toEqual({ action: 'adopt' });
  });

  it('ignores the same session and an empty MSSV', () => {
    expect(decideExamBind('exam-1', report)).toEqual({ action: 'ignore' });
    expect(decideExamBind(null, { ...report, mssv: '  ' })).toEqual({ action: 'ignore' });
  });

  it('keeps the session already adopted when another code arrives', () => {
    const decision = decideExamBind('exam-1', {
      ...report,
      examSessionId: 'exam-2',
      sessionCode: 'zz99aa',
      mssv: 'SV9',
    });
    expect(decision).toEqual({
      action: 'reject',
      warning: 'Máy SV9 nhập mã phiên khác (ZZ99AA). Hub giữ phiên đã nhận.',
    });
  });
});

describe('StudentNode exam_bound', () => {
  it('writes exam_bound once the TCP socket is up', () => {
    const node = new StudentNode('m1', 'SV001', 'An');
    const writes: string[] = [];
    (node as unknown as { tcp: { destroyed: boolean; write: (chunk: string) => void } }).tcp = {
      destroyed: false,
      write: (chunk) => writes.push(chunk),
    };

    node.reportExamBound({ examSessionId: 'exam-1', sessionCode: 'ab12cd', mssv: 'SV001' });

    expect(parseWireMessage(writes[0].trimEnd())).toEqual({
      type: 'exam_bound',
      machineId: 'm1',
      examSessionId: 'exam-1',
      sessionCode: 'AB12CD',
      mssv: 'SV001',
    });
  });

  it('holds the report until a socket exists', () => {
    const node = new StudentNode('m1', '', '');
    node.reportExamBound({ examSessionId: 'exam-1', sessionCode: 'AB12CD', mssv: 'SV001' });
    const writes: string[] = [];
    (node as unknown as { tcp: { destroyed: boolean; write: (chunk: string) => void } }).tcp = {
      destroyed: false,
      write: (chunk) => writes.push(chunk),
    };
    node.reportExamBound({ examSessionId: 'exam-1', sessionCode: 'AB12CD', mssv: 'SV001' });
    expect(writes).toHaveLength(1);
  });
});
