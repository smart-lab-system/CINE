import type { SessionOverviewItem } from '@/lib/api/submissions';

export type LiveBannerStage = 'collecting' | 'active' | 'starting_soon';

export interface LiveBannerSession {
  session: SessionOverviewItem;
  stage: LiveBannerStage;
  totalIssues: number;
  minutesUntilStart: number | null;
}

export type PriorityCategory =
  | 'issues'
  | 'missing_rubric'
  | 'missing_test_bundle'
  | 'ready_to_grade'
  | 'other';
export type PriorityFilter = 'all' | PriorityCategory;

export interface PriorityItem {
  id: string;
  session: SessionOverviewItem;
  category: PriorityCategory;
  title: string;
  subtitle: string;
  badgeLabel: string;
  ctaLabel: string;
  href: string;
  issueCount: number;
}

export interface DashboardMetrics {
  totalSessions: number;
  scheduledCount: number;
  attentionCount: number;
  issueSessionCount: number;
  missingRubricCount: number;
  missingTestBundleCount: number;
  completenessRate: number | null;
  fullySubmittedTotal: number;
  expectedTotal: number;
  readyToGradeCount: number;
  otherCount: number;
}

export interface DashboardClassification {
  activeSessions: SessionOverviewItem[];
  items: PriorityItem[];
  counts: Record<PriorityCategory, number>;
  metrics: DashboardMetrics;
}

export interface SemesterHealthSegment {
  key: 'live' | 'scheduled' | 'completed' | 'other';
  label: string;
  count: number;
  percentage: number;
  barClass: string;
  dotClass: string;
}

export interface SemesterHealthSummary {
  total: number;
  segments: SemesterHealthSegment[];
}

const STARTING_SOON_WINDOW_MS = 60 * 60 * 1000;

const STAGE_RANK: Record<LiveBannerStage, number> = {
  collecting: 1,
  active: 2,
  starting_soon: 3,
};

const PRIORITY_RANK: Record<PriorityCategory, number> = {
  issues: 0,
  missing_rubric: 1,
  missing_test_bundle: 2,
  ready_to_grade: 3,
  other: 4,
};

const STATUS_LABEL: Record<SessionOverviewItem['status'], string> = {
  draft: 'Nháp',
  scheduled: 'Đã lên lịch',
  not_ready: 'Chưa sẵn sàng',
  missed: 'Bỏ lỡ',
  active: 'Đang diễn ra',
  collecting: 'Đang thu bài',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
};

const RUBRIC_REQUIRED_STATUSES = new Set<SessionOverviewItem['status']>([
  'active',
  'collecting',
  'scheduled',
  'completed',
]);

const OPENED_STATUSES = new Set<SessionOverviewItem['status']>([
  'active',
  'collecting',
  'completed',
]);

export function getTotalIssues(session: SessionOverviewItem): number {
  return (
    session.attendedNoSubmissionCount +
    session.invalidFileCount +
    session.archiveIssueCount
  );
}

function parseTimestamp(iso: string): number {
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
}

/**
 * Phase A (0 BE changes) live banner triage:
 * collecting (rank 1) > active (rank 2) > starting_soon (scheduled within next 60m, rank 3).
 *
 * Tie-breakers:
 * - collecting: totalIssues DESC, then earliest endTime ASC
 * - active / starting_soon: earliest startTime ASC
 */
export function selectLiveBannerSessions(
  sessions: SessionOverviewItem[],
  now: number = Date.now(),
): LiveBannerSession[] {
  const candidates: LiveBannerSession[] = [];

  for (const session of sessions) {
    if (session.archivedAt) continue;

    if (session.status === 'collecting') {
      candidates.push({
        session,
        stage: 'collecting',
        totalIssues: getTotalIssues(session),
        minutesUntilStart: null,
      });
      continue;
    }

    if (session.status === 'active') {
      candidates.push({
        session,
        stage: 'active',
        totalIssues: getTotalIssues(session),
        minutesUntilStart: null,
      });
      continue;
    }

    if (session.status === 'scheduled') {
      const startMs = Date.parse(session.startTime);
      if (Number.isFinite(startMs)) {
        const diffMs = startMs - now;
        if (diffMs > 0 && diffMs <= STARTING_SOON_WINDOW_MS) {
          candidates.push({
            session,
            stage: 'starting_soon',
            totalIssues: getTotalIssues(session),
            minutesUntilStart: Math.max(1, Math.ceil(diffMs / 60_000)),
          });
        }
      }
    }
  }

  return candidates.sort((a, b) => {
    const rankDiff = STAGE_RANK[a.stage] - STAGE_RANK[b.stage];
    if (rankDiff !== 0) return rankDiff;

    if (a.stage === 'collecting') {
      const issueDiff = b.totalIssues - a.totalIssues;
      if (issueDiff !== 0) return issueDiff;

      const endDiff =
        parseTimestamp(a.session.endTime) - parseTimestamp(b.session.endTime);
      if (endDiff !== 0) return endDiff;
    } else {
      const startDiff =
        parseTimestamp(a.session.startTime) - parseTimestamp(b.session.startTime);
      if (startDiff !== 0) return startDiff;
    }

    return a.session.code.localeCompare(b.session.code);
  });
}

function buildIssueSubtitle(session: SessionOverviewItem): string {
  const parts: string[] = [];
  if (session.attendedNoSubmissionCount > 0) {
    parts.push(`${session.attendedNoSubmissionCount} có mặt chưa nộp`);
  }
  if (session.invalidFileCount > 0) {
    parts.push(`${session.invalidFileCount} file không hợp lệ`);
  }
  if (session.archiveIssueCount > 0) {
    parts.push(`${session.archiveIssueCount} lỗi file nén`);
  }
  return parts.join(' · ');
}

function buildOtherSubtitle(session: SessionOverviewItem): string {
  switch (session.status) {
    case 'scheduled':
      return 'Đã lên lịch · Đã gắn Rubric';
    case 'active':
      return 'Đang diễn ra · Đã gắn Rubric · Chưa có sự cố';
    case 'collecting':
      return 'Đang thu bài · Đã gắn Rubric · Chưa có sự cố';
    case 'draft':
      return 'Phiên thi ở trạng thái Nháp · Chưa có sự cố';
    case 'cancelled':
      return 'Phiên thi đã hủy · Không cần xử lý';
    case 'missed':
      return 'Phiên thi bị bỏ lỡ · Chưa mở thu bài';
    case 'not_ready':
      return 'Phiên thi chưa sẵn sàng · Chưa mở thu bài';
    default:
      return `Phiên thi ở trạng thái ${STATUS_LABEL[session.status]} · Chưa có sự cố`;
  }
}

/**
 * Còn việc để nhắc về gói test: đã có bài thu để chấm, hoặc giờ thi chưa hết (còn kịp chuẩn bị TRƯỚC khi thu bài - mục
 * đích của dòng nhắc). Phiên đã kết thúc mà không có bài nào thì không còn gì để chấm; nhắc mãi sẽ không gỡ được. Giờ
 * kết thúc không đọc được coi như đã hết, cùng quy ước với `examStillRunning` ở danh sách chấm.
 */
function worthBundleReminder(session: SessionOverviewItem, now: number): boolean {
  if (session.fullySubmittedCount + session.partialCount > 0) return true;
  const end = Date.parse(session.endTime);
  return Number.isFinite(end) && end > now;
}

export function classifyDashboardSessions(
  sessions: SessionOverviewItem[],
  now: number = Date.now(),
): DashboardClassification {
  const activeSessions = sessions.filter((session) => !session.archivedAt);
  const items: PriorityItem[] = [];
  const counts: Record<PriorityCategory, number> = {
    issues: 0,
    missing_rubric: 0,
    missing_test_bundle: 0,
    ready_to_grade: 0,
    other: 0,
  };

  let scheduledCount = 0;
  let fullySubmittedTotal = 0;
  let expectedTotal = 0;

  for (const session of activeSessions) {
    if (session.status === 'scheduled') {
      scheduledCount += 1;
    }
    if (OPENED_STATUSES.has(session.status)) {
      fullySubmittedTotal += session.fullySubmittedCount;
      expectedTotal += session.expectedCount;
    }

    const totalIssues = getTotalIssues(session);
    if (totalIssues > 0 && !session.attentionClosedAt) {
      counts.issues += 1;
      items.push({
        id: `issues:${session.id}`,
        session,
        category: 'issues',
        title: session.name,
        subtitle: buildIssueSubtitle(session),
        badgeLabel: `${totalIssues} sự cố`,
        ctaLabel: 'Xử lý bài thu',
        href: `/teacher/submissions/${session.id}`,
        issueCount: totalIssues,
      });
    } else if (!session.rubricId && RUBRIC_REQUIRED_STATUSES.has(session.status)) {
      counts.missing_rubric += 1;
      items.push({
        id: `missing_rubric:${session.id}`,
        session,
        category: 'missing_rubric',
        title: session.name,
        subtitle: 'Chưa gắn Rubric chấm điểm cho phiên thi này',
        badgeLabel: 'Thiếu Rubric',
        ctaLabel: 'Gắn Rubric',
        href: `/teacher/exam-sessions/${session.id}`,
        issueCount: 0,
      });
    } else if (
      (session.testBundleMissingCount ?? 0) > 0 &&
      RUBRIC_REQUIRED_STATUSES.has(session.status) &&
      worthBundleReminder(session, now)
    ) {
      // Tới đây phiên đã có rubric (nhánh trên bắt phiên thiếu rubric trong cùng tập trạng thái). Dòng nhắc này mở màn
      // chuẩn bị chấm, nơi nút sinh gói đã có; không gọi model từ đây.
      counts.missing_test_bundle += 1;
      items.push({
        id: `missing_test_bundle:${session.id}`,
        session,
        category: 'missing_test_bundle',
        title: session.name,
        subtitle: `${session.testBundleMissingCount} bài code chưa có gói test — chưa bắt đầu chấm được`,
        badgeLabel: 'Thiếu gói test',
        ctaLabel: 'Chuẩn bị gói test',
        href: `/teacher/grading?sessionId=${encodeURIComponent(session.id)}`,
        issueCount: 0,
      });
    } else if (session.status === 'completed' && Boolean(session.rubricId)) {
      counts.ready_to_grade += 1;
      const submittedSummary =
        session.expectedCount > 0
          ? `${session.fullySubmittedCount}/${session.expectedCount} bài nộp đủ`
          : `${session.fullySubmittedCount} bài đã thu`;

      items.push({
        id: `ready_to_grade:${session.id}`,
        session,
        category: 'ready_to_grade',
        title: session.name,
        subtitle: `${submittedSummary} · Đã gắn Rubric`,
        badgeLabel: 'Sẵn sàng chấm',
        ctaLabel: 'Chấm điểm',
        href: `/teacher/grading?sessionId=${encodeURIComponent(session.id)}`,
        issueCount: 0,
      });
    } else {
      counts.other += 1;
      items.push({
        id: `other:${session.id}`,
        session,
        category: 'other',
        title: session.name,
        subtitle: buildOtherSubtitle(session),
        badgeLabel: STATUS_LABEL[session.status],
        ctaLabel: 'Xem phiên',
        href: `/teacher/exam-sessions/${session.id}`,
        issueCount: 0,
      });
    }
  }

  items.sort((a, b) => {
    const rankDiff = PRIORITY_RANK[a.category] - PRIORITY_RANK[b.category];
    if (rankDiff !== 0) return rankDiff;

    if (a.category === 'issues') {
      const issueDiff = b.issueCount - a.issueCount;
      if (issueDiff !== 0) return issueDiff;
    }

    const timeDiff =
      parseTimestamp(b.session.startTime) - parseTimestamp(a.session.startTime);
    if (timeDiff !== 0) return timeDiff;

    return a.session.code.localeCompare(b.session.code);
  });

  const completenessRate =
    expectedTotal > 0 ? Math.round((fullySubmittedTotal / expectedTotal) * 100) : null;

  const metrics: DashboardMetrics = {
    totalSessions: activeSessions.length,
    scheduledCount,
    attentionCount: counts.issues + counts.missing_rubric + counts.missing_test_bundle,
    issueSessionCount: counts.issues,
    missingRubricCount: counts.missing_rubric,
    missingTestBundleCount: counts.missing_test_bundle,
    completenessRate,
    fullySubmittedTotal,
    expectedTotal,
    readyToGradeCount: counts.ready_to_grade,
    otherCount: counts.other,
  };

  return {
    activeSessions,
    items,
    counts,
    metrics,
  };
}

export function buildPriorityItems(
  sessions: SessionOverviewItem[],
  now: number = Date.now(),
): PriorityItem[] {
  return classifyDashboardSessions(sessions, now).items;
}

export function computeDashboardMetrics(
  sessions: SessionOverviewItem[],
  now: number = Date.now(),
): DashboardMetrics {
  return classifyDashboardSessions(sessions, now).metrics;
}

export function computeSemesterHealth(
  sessions: SessionOverviewItem[],
): SemesterHealthSummary {
  const activeSessions = sessions.filter((s) => !s.archivedAt);
  const total = activeSessions.length;
  let live = 0;
  let scheduled = 0;
  let completed = 0;
  let other = 0;

  for (const session of activeSessions) {
    if (session.status === 'active' || session.status === 'collecting') {
      live += 1;
    } else if (session.status === 'scheduled') {
      scheduled += 1;
    } else if (session.status === 'completed') {
      completed += 1;
    } else {
      other += 1;
    }
  }

  const pct = (count: number) => (total > 0 ? Math.round((count / total) * 100) : 0);

  return {
    total,
    segments: [
      {
        key: 'live',
        label: 'Đang diễn ra / Thu bài',
        count: live,
        percentage: pct(live),
        barClass: 'bg-accent',
        dotClass: 'bg-accent',
      },
      {
        key: 'scheduled',
        label: 'Đã lên lịch',
        count: scheduled,
        percentage: pct(scheduled),
        barClass: 'bg-info',
        dotClass: 'bg-info',
      },
      {
        key: 'completed',
        label: 'Đã hoàn thành',
        count: completed,
        percentage: pct(completed),
        barClass: 'bg-success',
        dotClass: 'bg-success',
      },
      {
        key: 'other',
        label: 'Nháp / Khác',
        count: other,
        percentage: pct(other),
        barClass: 'bg-muted-foreground/45',
        dotClass: 'bg-muted-foreground/55',
      },
    ],
  };
}

export function selectRecentSessions(
  sessions: SessionOverviewItem[],
  limit = 3,
): SessionOverviewItem[] {
  return sessions
    .filter((s) => !s.archivedAt)
    .sort(
      (a, b) =>
        parseTimestamp(b.startTime) - parseTimestamp(a.startTime) ||
        a.code.localeCompare(b.code),
    )
    .slice(0, limit);
}

const DATE_FMT = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
});

const TIME_FMT = new Intl.DateTimeFormat('vi-VN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatSessionTimeWindow(startTime: string, endTime: string): string {
  const start = new Date(startTime);
  const end = new Date(endTime);
  if (Number.isNaN(start.getTime())) return 'Chưa rõ thời gian';

  const datePart = DATE_FMT.format(start);
  const startPart = TIME_FMT.format(start);
  if (Number.isNaN(end.getTime())) {
    return `${datePart} · ${startPart}`;
  }
  return `${datePart} · ${startPart} – ${TIME_FMT.format(end)}`;
}

export function formatSyncTime(timestamp: number): string {
  if (!timestamp) return '';
  return TIME_FMT.format(new Date(timestamp));
}
