import { describe, expect, it } from 'vitest';
import { decideWorkspaceRemoval, type ArchiveDeliverableOutcome } from './workspace-cleanup';

function archive(overrides: Partial<ArchiveDeliverableOutcome> = {}): ArchiveDeliverableOutcome {
  return {
    requiredDeliverableId: 'd1',
    requiredFilename: 'Bai.zip',
    uploaded: true,
    status: 'passed',
    missingEntries: [],
    ...overrides,
  };
}

describe('decideWorkspaceRemoval', () => {
  it('không có file nén nào thì xoá (giữ hành vi cũ cho bài chỉ có docx/code)', () => {
    expect(decideWorkspaceRemoval([], 'complete').remove).toBe(true);
  });

  it('mọi file nén passed hoặc not_applicable thì xoá', () => {
    const outcomes = [
      archive({ requiredDeliverableId: 'd1', status: 'passed' }),
      archive({ requiredDeliverableId: 'd2', requiredFilename: 'Khac.rar', status: 'not_applicable' }),
    ];
    expect(decideWorkspaceRemoval(outcomes, 'complete').remove).toBe(true);
  });

  it('failed thì giữ, và lý do nêu tên file cùng các mục còn thiếu', () => {
    const decision = decideWorkspaceRemoval(
      [archive({ status: 'failed', missingEntries: ['Main.java', 'Util.java'] })],
      'complete',
    );
    expect(decision.remove).toBe(false);
    expect(decision.reason).toContain('Bai.zip');
    expect(decision.reason).toContain('Main.java');
    expect(decision.reason).toContain('Util.java');
  });

  it('unreadable thì giữ', () => {
    expect(decideWorkspaceRemoval([archive({ status: 'unreadable' })], 'complete').remove).toBe(false);
  });

  it('null không được coi là đạt: chưa có dòng trên server thì giữ', () => {
    // Ca 3 trong Review Focus. null nghĩa là server chưa có dòng submission
    // cho deliverable này, không phải "không cần kiểm".
    expect(decideWorkspaceRemoval([archive({ status: null })], 'complete').remove).toBe(false);
  });

  it('pending thì giữ', () => {
    expect(decideWorkspaceRemoval([archive({ status: 'pending' })], 'complete').remove).toBe(false);
  });

  it('upload lỗi thì không xoá dù server còn passed của lần nộp trước', () => {
    // Ca 4 trong Review Focus: pack hoặc PUT lỗi trong lượt này, còn kết luận
    // passed cũ trên server. Xoá lúc này sẽ mất bản duy nhất trên máy.
    const decision = decideWorkspaceRemoval(
      [archive({ uploaded: false, status: 'passed' })],
      'complete',
    );
    expect(decision.remove).toBe(false);
    expect(decision.reason).toContain('Bai.zip');
  });

  it('hết giờ chờ thì giữ dù mọi file đều passed', () => {
    expect(decideWorkspaceRemoval([archive()], 'timeout').remove).toBe(false);
  });

  it('bị huỷ giữa chừng thì giữ', () => {
    expect(decideWorkspaceRemoval([archive()], 'cancelled').remove).toBe(false);
  });
});
