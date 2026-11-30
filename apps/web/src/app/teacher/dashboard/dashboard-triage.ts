import type { SessionOverviewItem } from '@/lib/api/submissions';

export type LiveBannerStage = 'collecting' | 'active' | 'starting_soon';

export interface LiveBannerSession {
  session: SessionOverviewItem;
  stage: LiveBannerStage;
  totalIssues: number;
  minutesUntilStart: number | null;
}

export type PriorityCategory = 'issues' | 'missing_rubric' | 'ready_to_grade';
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
  completenessRate: number | null;
  fullySubmittedTotal: number;
  expectedTotal: number;
  readyToGradeCount: number;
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
  issues: 1,
  missing_rubric: 2,
  ready_to_grade: 3,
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

export function buildPriorityItems(sessions: SessionOverviewItem[]): PriorityItem[] {
  const items: PriorityItem[] = [];

  for (const session of sessions) {
    if (session.archivedAt) continue;

    const totalIssues = getTotalIssues(session);
    if (totalIssues > 0 && !session.attentionClosedAt) {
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
    }

    if (!session.rubricId && RUBRIC_REQUIRED_STATUSES.has(session.status)) {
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
    }

    if (session.status === 'completed' && Boolean(session.rubricId)) {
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
    }
  }

  return items.sort((a, b) => {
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
}

export function computeDashboardMetrics(
  sessions: SessionOverviewItem[],
): DashboardMetrics {
  const activeSessions = sessions.filter((s) => !s.archivedAt);
  const priorityItems = buildPriorityItems(activeSessions);
  const scheduledCount = activeSessions.filter((s) => s.status === 'scheduled').length;
  const issueSessionCount = priorityItems.filter((i) => i.category === 'issues').length;
  const missingRubricCount = priorityItems.filter(
    (i) => i.category === 'missing_rubric',
  ).length;
  const readyToGradeCount = priorityItems.filter(
    (i) => i.category === 'ready_to_grade',
  ).length;

  let fullySubmittedTotal = 0;
  let expectedTotal = 0;

  for (const session of activeSessions) {
    if (!OPENED_STATUSES.has(session.status)) continue;
    fullySubmittedTotal += session.fullySubmittedCount;
    expectedTotal += session.expectedCount;
  }

  const completenessRate =
    expectedTotal > 0 ? Math.round((fullySubmittedTotal / expectedTotal) * 100) : null;

  return {
    totalSessions: activeSessions.length,
    scheduledCount,
    attentionCount: issueSessionCount + missingRubricCount,
    issueSessionCount,
    missingRubricCount,
    completenessRate,
    fullySubmittedTotal,
    expectedTotal,
    readyToGradeCount,
  };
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
