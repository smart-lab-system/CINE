import { describe, expect, it } from 'vitest';
import type { SessionOverviewItem } from '@/lib/api/submissions';
import {
  buildPriorityItems,
  classifyDashboardSessions,
  computeDashboardMetrics,
  computeSemesterHealth,
  selectLiveBannerSessions,
  selectRecentSessions,
} from './dashboard-triage';

function makeSession(overrides: Partial<SessionOverviewItem> = {}): SessionOverviewItem {
  return {
    id: 'ses-1',
    name: 'Thực hành Cấu trúc dữ liệu',
    code: 'CTDL-01',
    courseName: 'Cấu trúc dữ liệu và Giải thuật',
    courseCode: '4220001611',
    usesAiGrading: true,
    classId: 'cls-1',
    className: 'DHKHMT19A',
    roomName: 'H3.01',
    examType: 'GK',
    startTime: '2026-11-30T09:00:00.000Z',
    endTime: '2026-11-30T11:00:00.000Z',
    status: 'completed',
    rubricId: 'rub-1',
    rubricVersion: 1,
    requiredDeliverableCount: 1,
    expectedCount: 40,
    rosterKnown: true,
    fullySubmittedCount: 40,
    partialCount: 0,
    attendedNoSubmissionCount: 0,
    neverAttendedCount: 0,
    satElsewhereCount: 0,
    matchedStudents: null,
    invalidFileCount: 0,
    archiveIssueCount: 0,
    semesterName: 'HK1 2026-2027',
    archivedAt: null,
    attentionClosedAt: null,
    ...overrides,
  };
}

describe('selectLiveBannerSessions', () => {
  const now = Date.parse('2026-11-30T09:00:00.000Z');

  it('returns empty array when no sessions are collecting, active, or starting within 60 minutes', () => {
    const sessions = [
      makeSession({ id: 'c1', status: 'completed' }),
      makeSession({
        id: 's-far',
        status: 'scheduled',
        startTime: '2026-11-30T10:05:00.000Z', // 65m away
      }),
      makeSession({
        id: 's-past',
        status: 'scheduled',
        startTime: '2026-11-30T08:50:00.000Z', // already past
      }),
    ];

    expect(selectLiveBannerSessions(sessions, now)).toEqual([]);
  });

  it('orders collecting > active > starting_soon and applies stage tie-breakers', () => {
    const sessions = [
      makeSession({
        id: 'soon-later',
        code: 'SOON-2',
        status: 'scheduled',
        startTime: '2026-11-30T09:45:00.000Z',
      }),
      makeSession({
        id: 'soon-earlier',
        code: 'SOON-1',
        status: 'scheduled',
        startTime: '2026-11-30T09:15:00.000Z',
      }),
      makeSession({
        id: 'active-later',
        code: 'ACT-2',
        status: 'active',
        startTime: '2026-11-30T08:30:00.000Z',
      }),
      makeSession({
        id: 'active-earlier',
        code: 'ACT-1',
        status: 'active',
        startTime: '2026-11-30T08:00:00.000Z',
      }),
      makeSession({
        id: 'col-low-late',
        code: 'COL-3',
        status: 'collecting',
        attendedNoSubmissionCount: 1,
        endTime: '2026-11-30T09:20:00.000Z',
      }),
      makeSession({
        id: 'col-low-early',
        code: 'COL-2',
        status: 'collecting',
        invalidFileCount: 1,
        endTime: '2026-11-30T09:05:00.000Z',
      }),
      makeSession({
        id: 'col-high',
        code: 'COL-1',
        status: 'collecting',
        attendedNoSubmissionCount: 2,
        invalidFileCount: 1,
        archiveIssueCount: 1,
        endTime: '2026-11-30T09:30:00.000Z',
      }),
    ];

    const result = selectLiveBannerSessions(sessions, now);
    expect(result.map((item) => item.session.id)).toEqual([
      'col-high',
      'col-low-early',
      'col-low-late',
      'active-earlier',
      'active-later',
      'soon-earlier',
      'soon-later',
    ]);
    expect(result[0].stage).toBe('collecting');
    expect(result[0].totalIssues).toBe(4);
    expect(result[5].stage).toBe('starting_soon');
    expect(result[5].minutesUntilStart).toBe(15);
  });
});

describe('buildPriorityItems', () => {
  it('classifies issues, missing rubric, and ready to grade with exact routes and ignores closed/archived issues', () => {
    const sessions = [
      makeSession({
        id: 's-issue',
        code: 'ISS-1',
        status: 'collecting',
        attendedNoSubmissionCount: 2,
        archiveIssueCount: 1,
        rubricId: 'rub-1',
      }),
      makeSession({
        id: 's-closed',
        code: 'CLS-1',
        status: 'completed',
        invalidFileCount: 2,
        attentionClosedAt: '2026-11-30T12:00:00.000Z',
        rubricId: 'rub-2',
      }),
      makeSession({
        id: 's-no-rubric',
        code: 'NR-1',
        status: 'scheduled',
        rubricId: null,
      }),
      makeSession({
        id: 's-ready',
        code: 'RDY-1',
        status: 'completed',
        rubricId: 'rub-3',
      }),
    ];

    const items = buildPriorityItems(sessions);

    expect(items.find((i) => i.id === 'issues:s-issue')).toMatchObject({
      category: 'issues',
      href: '/teacher/submissions/s-issue',
      issueCount: 3,
    });
    expect(items.find((i) => i.id === 'issues:s-closed')).toBeUndefined();
    expect(items.find((i) => i.id === 'missing_rubric:s-no-rubric')).toMatchObject({
      category: 'missing_rubric',
      href: '/teacher/exam-sessions/s-no-rubric',
    });
    expect(items.find((i) => i.id === 'ready_to_grade:s-ready')).toMatchObject({
      category: 'ready_to_grade',
      href: '/teacher/grading?sessionId=s-ready',
    });
  });

  it('keeps priority buckets mutually exclusive so a completed session with rubric and unresolved issues appears only under issues', () => {
    const activeSessions = [
      makeSession({
        id: 's-completed-with-issue',
        code: 'CMP-ISS-1',
        status: 'completed',
        rubricId: 'rub-1',
        attendedNoSubmissionCount: 1,
        attentionClosedAt: null,
      }),
      makeSession({
        id: 's-issue-no-rubric',
        code: 'ISS-NR-1',
        status: 'completed',
        rubricId: null,
        archiveIssueCount: 2,
        attentionClosedAt: null,
      }),
      makeSession({
        id: 's-closed-ready',
        code: 'CLS-RDY-1',
        status: 'completed',
        rubricId: 'rub-2',
        invalidFileCount: 1,
        attentionClosedAt: '2026-11-30T12:00:00.000Z',
      }),
    ];

    const items = buildPriorityItems(activeSessions);

    expect(items.length).toBeLessThanOrEqual(activeSessions.length);
    expect(new Set(items.map((item) => item.session.id)).size).toBe(items.length);

    expect(items.filter((i) => i.session.id === 's-completed-with-issue')).toHaveLength(1);
    expect(items.find((i) => i.session.id === 's-completed-with-issue')?.category).toBe(
      'issues',
    );
    expect(items.find((i) => i.id === 'ready_to_grade:s-completed-with-issue')).toBeUndefined();

    expect(items.filter((i) => i.session.id === 's-issue-no-rubric')).toHaveLength(1);
    expect(items.find((i) => i.session.id === 's-issue-no-rubric')?.category).toBe('issues');
    expect(items.find((i) => i.id === 'missing_rubric:s-issue-no-rubric')).toBeUndefined();

    expect(items.find((i) => i.session.id === 's-closed-ready')?.category).toBe(
      'ready_to_grade',
    );
  });
});

describe('computeDashboardMetrics & computeSemesterHealth', () => {
  it('computes completeness rate only across opened sessions and summarizes semester health', () => {
    const sessions = [
      makeSession({
        id: 's1',
        status: 'completed',
        fullySubmittedCount: 36,
        expectedCount: 40,
        rubricId: 'rub-1',
      }),
      makeSession({
        id: 's2',
        status: 'active',
        fullySubmittedCount: 14,
        expectedCount: 20,
        rubricId: null,
        invalidFileCount: 1,
      }),
      makeSession({
        id: 's3',
        status: 'scheduled',
        fullySubmittedCount: 0,
        expectedCount: 50,
        rubricId: 'rub-2',
      }),
      makeSession({
        id: 's4',
        status: 'draft',
        fullySubmittedCount: 0,
        expectedCount: 0,
        rubricId: null,
      }),
    ];

    const metrics = computeDashboardMetrics(sessions);
    expect(metrics.totalSessions).toBe(4);
    expect(metrics.scheduledCount).toBe(1);
    expect(metrics.issueSessionCount).toBe(1);
    expect(metrics.missingRubricCount).toBe(0);
    expect(metrics.attentionCount).toBe(1);
    expect(metrics.fullySubmittedTotal).toBe(50);
    expect(metrics.expectedTotal).toBe(60);
    expect(metrics.completenessRate).toBe(83);
    expect(metrics.readyToGradeCount).toBe(1);
    expect(metrics.otherCount).toBe(2);

    const health = computeSemesterHealth(sessions);
    expect(health.total).toBe(4);
    expect(health.segments.map((s) => [s.key, s.count, s.percentage])).toEqual([
      ['live', 1, 25],
      ['scheduled', 1, 25],
      ['completed', 1, 25],
      ['other', 1, 25],
    ]);
  });

  it('excludes archivedAt sessions from computeDashboardMetrics, computeSemesterHealth, and selectRecentSessions', () => {
    const sessions = [
      makeSession({
        id: 'active-1',
        code: 'ACT-1',
        status: 'completed',
        fullySubmittedCount: 30,
        expectedCount: 40,
        startTime: '2026-11-29T09:00:00.000Z',
        archivedAt: null,
      }),
      makeSession({
        id: 'active-2',
        code: 'ACT-2',
        status: 'scheduled',
        fullySubmittedCount: 0,
        expectedCount: 50,
        startTime: '2026-11-30T09:00:00.000Z',
        archivedAt: null,
      }),
      makeSession({
        id: 'archived-1',
        code: 'ARC-1',
        status: 'completed',
        fullySubmittedCount: 40,
        expectedCount: 40,
        invalidFileCount: 3,
        rubricId: null,
        startTime: '2026-12-01T09:00:00.000Z',
        archivedAt: '2026-11-30T15:00:00.000Z',
      }),
      makeSession({
        id: 'archived-2',
        code: 'ARC-2',
        status: 'scheduled',
        startTime: '2026-12-02T09:00:00.000Z',
        archivedAt: '2026-11-30T16:00:00.000Z',
      }),
    ];

    const metrics = computeDashboardMetrics(sessions);
    expect(metrics.totalSessions).toBe(2);
    expect(metrics.scheduledCount).toBe(1);
    expect(metrics.issueSessionCount).toBe(0);
    expect(metrics.missingRubricCount).toBe(0);
    expect(metrics.fullySubmittedTotal).toBe(30);
    expect(metrics.expectedTotal).toBe(40);
    expect(metrics.completenessRate).toBe(75);
    expect(metrics.readyToGradeCount).toBe(1);

    const health = computeSemesterHealth(sessions);
    expect(health.total).toBe(2);
    expect(health.segments.map((s) => [s.key, s.count, s.percentage])).toEqual([
      ['live', 0, 0],
      ['scheduled', 1, 50],
      ['completed', 1, 50],
      ['other', 0, 0],
    ]);

    const recent = selectRecentSessions(sessions, 3);
    expect(recent.map((s) => s.id)).toEqual(['active-2', 'active-1']);
  });
});

describe('classifyDashboardSessions', () => {
  it('guarantees exact parity totalSessions === items.length === sum of all 4 mutually exclusive buckets', () => {
    const sessions: SessionOverviewItem[] = [
      makeSession({
        id: 's-issue',
        code: 'ISS-1',
        status: 'collecting',
        attendedNoSubmissionCount: 2,
        rubricId: 'rub-1',
      }),
      makeSession({
        id: 's-missing',
        code: 'MR-1',
        status: 'scheduled',
        rubricId: null,
      }),
      makeSession({
        id: 's-ready',
        code: 'RDY-1',
        status: 'completed',
        rubricId: 'rub-1',
      }),
      makeSession({
        id: 's-draft',
        code: 'DRF-1',
        status: 'draft',
        rubricId: null,
      }),
      makeSession({
        id: 's-cancelled',
        code: 'CNL-1',
        status: 'cancelled',
        rubricId: null,
      }),
      makeSession({
        id: 's-missed',
        code: 'MSD-1',
        status: 'missed',
        rubricId: null,
      }),
      makeSession({
        id: 's-not-ready',
        code: 'NRD-1',
        status: 'not_ready',
        rubricId: null,
      }),
      makeSession({
        id: 's-sched-ok',
        code: 'SCH-1',
        status: 'scheduled',
        rubricId: 'rub-2',
      }),
      makeSession({
        id: 's-active-ok',
        code: 'ACT-1',
        status: 'active',
        rubricId: 'rub-3',
      }),
      makeSession({
        id: 's-archived',
        code: 'ARC-1',
        status: 'draft',
        archivedAt: '2026-11-30T14:00:00.000Z',
      }),
    ];

    const result = classifyDashboardSessions(sessions);
    const items = buildPriorityItems(sessions);
    const metrics = computeDashboardMetrics(sessions);

    expect(result.metrics).toEqual(metrics);
    expect(result.items).toEqual(items);

    // Exact 1-to-1 parity between KPI totalSessions and PriorityInbox items
    expect(metrics.totalSessions).toBe(9);
    expect(items).toHaveLength(9);
    expect(metrics.totalSessions).toBe(items.length);
    expect(items.length).toBe(
      metrics.issueSessionCount +
        metrics.missingRubricCount +
        metrics.missingTestBundleCount +
        metrics.readyToGradeCount +
        metrics.otherCount,
    );
    expect(result.counts).toEqual({
      issues: 1,
      missing_rubric: 1,
      missing_test_bundle: 0,
      ready_to_grade: 1,
      other: 6,
    });

    // Every active session appears exactly once
    expect(new Set(items.map((item) => item.session.id)).size).toBe(9);

    // Verify clean Vietnamese badges, subtitles, and CTA routes on 'other' items
    const otherItems = items.filter((item) => item.category === 'other');
    expect(otherItems).toHaveLength(6);
    for (const item of otherItems) {
      expect(item.ctaLabel).toBe('Xem phiên');
      expect(item.href).toBe(`/teacher/exam-sessions/${item.session.id}`);
      expect(item.badgeLabel).not.toMatch(
        /^(draft|scheduled|not_ready|missed|active|collecting|completed|cancelled)$/,
      );
    }

    expect(otherItems.find((i) => i.session.id === 's-draft')).toMatchObject({
      badgeLabel: 'Nháp',
      subtitle: 'Phiên thi ở trạng thái Nháp · Chưa có sự cố',
    });
    expect(otherItems.find((i) => i.session.id === 's-sched-ok')).toMatchObject({
      badgeLabel: 'Đã lên lịch',
      subtitle: 'Đã lên lịch · Đã gắn Rubric',
    });
    expect(otherItems.find((i) => i.session.id === 's-cancelled')?.badgeLabel).toBe('Đã hủy');
    expect(otherItems.find((i) => i.session.id === 's-missed')?.badgeLabel).toBe('Bỏ lỡ');
    expect(otherItems.find((i) => i.session.id === 's-not-ready')?.badgeLabel).toBe(
      'Chưa sẵn sàng',
    );
    expect(otherItems.find((i) => i.session.id === 's-active-ok')?.badgeLabel).toBe(
      'Đang diễn ra',
    );
  });
});

describe('missing_test_bundle (nhắc thiếu gói test)', () => {
  it('phiên hoàn thành có rubric và thiếu gói: dòng missing_test_bundle, không còn là sẵn sàng chấm', () => {
    const items = buildPriorityItems([makeSession({ testBundleMissingCount: 2 })]);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: 'missing_test_bundle:ses-1',
      category: 'missing_test_bundle',
      badgeLabel: 'Thiếu gói test',
      ctaLabel: 'Chuẩn bị gói test',
      subtitle: '2 bài code chưa có gói test — chưa bắt đầu chấm được',
      href: '/teacher/grading?sessionId=ses-1',
      issueCount: 0,
    });
  });

  it('status active cũng được nhắc (cùng tập trạng thái với thiếu rubric); draft và cancelled thì không', () => {
    const items = buildPriorityItems([
      makeSession({ id: 's-active', code: 'A', status: 'active', testBundleMissingCount: 1 }),
      makeSession({ id: 's-draft', code: 'B', status: 'draft', testBundleMissingCount: 1 }),
      makeSession({ id: 's-cancelled', code: 'C', status: 'cancelled', testBundleMissingCount: 1 }),
    ]);

    const categoryOf = (id: string) => items.find((i) => i.session.id === id)?.category;
    expect(categoryOf('s-active')).toBe('missing_test_bundle');
    expect(categoryOf('s-draft')).toBe('other');
    expect(categoryOf('s-cancelled')).toBe('other');
  });

  it('thứ tự: sự cố, thiếu rubric, thiếu gói, sẵn sàng chấm; mỗi phiên một dòng', () => {
    const items = buildPriorityItems([
      makeSession({ id: 's-ready', code: 'D' }),
      makeSession({ id: 's-bundle', code: 'C', testBundleMissingCount: 1 }),
      makeSession({ id: 's-rubric', code: 'B', rubricId: null }),
      makeSession({ id: 's-issue', code: 'A', attendedNoSubmissionCount: 2 }),
    ]);

    expect(items.map((i) => i.category)).toEqual([
      'issues',
      'missing_rubric',
      'missing_test_bundle',
      'ready_to_grade',
    ]);
    expect(new Set(items.map((i) => i.session.id)).size).toBe(4);
  });

  it('sự cố thắng thiếu gói; thiếu rubric thắng thiếu gói', () => {
    const items = buildPriorityItems([
      makeSession({ id: 's-issue', code: 'A', attendedNoSubmissionCount: 1, testBundleMissingCount: 1 }),
      makeSession({ id: 's-no-rubric', code: 'B', rubricId: null, testBundleMissingCount: 1 }),
    ]);

    expect(items).toHaveLength(2);
    expect(items.find((i) => i.session.id === 's-issue')?.category).toBe('issues');
    expect(items.find((i) => i.session.id === 's-no-rubric')?.category).toBe('missing_rubric');
  });

  it('trường vắng hoặc bằng 0: như cũ, vẫn là sẵn sàng chấm', () => {
    const items = buildPriorityItems([
      makeSession({ id: 's-absent', code: 'A' }),
      makeSession({ id: 's-zero', code: 'B', testBundleMissingCount: 0 }),
    ]);

    expect(items.map((i) => i.category)).toEqual(['ready_to_grade', 'ready_to_grade']);
  });

  it('KPI: attentionCount cộng cả thiếu gói test', () => {
    const metrics = computeDashboardMetrics([makeSession({ testBundleMissingCount: 1 })]);

    expect(metrics.missingTestBundleCount).toBe(1);
    expect(metrics.attentionCount).toBe(1);
    expect(metrics.readyToGradeCount).toBe(0);
  });
});

describe('missing_test_bundle - không nhắc mãi một phiên đã kết thúc mà không có bài nào', () => {
  const NOW = Date.parse('2026-12-15T10:00:00.000Z');
  const ended = { startTime: '2026-12-15T06:00:00.000Z', endTime: '2026-12-15T08:00:00.000Z' };
  const running = { startTime: '2026-12-15T09:00:00.000Z', endTime: '2026-12-15T11:00:00.000Z' };
  const upcoming = { startTime: '2026-12-15T12:00:00.000Z', endTime: '2026-12-15T14:00:00.000Z' };
  const none = { fullySubmittedCount: 0, partialCount: 0, expectedCount: 40 };
  const categoryOf = (over: Partial<SessionOverviewItem>) =>
    buildPriorityItems([makeSession({ testBundleMissingCount: 1, ...over })], NOW)[0].category;

  it('đã kết thúc và 0 bài thu: không nhắc - không còn gì để chấm; rơi về nhánh sau như trước khi có tính năng', () => {
    expect(categoryOf({ ...ended, ...none, status: 'completed' })).toBe('ready_to_grade');
    expect(categoryOf({ ...ended, ...none, status: 'active' })).toBe('other');
    expect(computeDashboardMetrics([makeSession({ ...ended, ...none, testBundleMissingCount: 1 })], NOW).missingTestBundleCount).toBe(0);
  });

  it('đã kết thúc, mới có bài thu dở: vẫn nhắc (đã có bài để chấm)', () => {
    expect(categoryOf({ ...ended, ...none, partialCount: 1 })).toBe('missing_test_bundle');
    expect(categoryOf({ ...ended, fullySubmittedCount: 3 })).toBe('missing_test_bundle');
  });

  it('chưa kết thúc, chưa có bài nào: nhắc sớm, đúng mục đích - kịp chuẩn bị trước khi thu bài', () => {
    expect(categoryOf({ ...running, ...none, status: 'active' })).toBe('missing_test_bundle');
    expect(categoryOf({ ...upcoming, ...none, status: 'scheduled' })).toBe('missing_test_bundle');
  });

  it('giờ kết thúc không đọc được và 0 bài: coi như đã kết thúc, không nhắc', () => {
    expect(categoryOf({ ...none, endTime: 'không phải ngày', status: 'active' })).toBe('other');
  });
});
