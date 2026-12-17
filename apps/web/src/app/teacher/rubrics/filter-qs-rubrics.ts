import type { Rubric } from '@/lib/api/grading';
import type { TeachingClass } from '@/lib/api/teaching';
import { formatShortSemesterLabel } from '@/lib/master-data-defaults';
import { resolveSemester } from '@/lib/resolve-semester';

export interface QsRubricListRow {
  id: string;
  name: string;
  courseId: string | null;
  courseLabel: string;
  approachCount: number;
  stepCount?: number;
  totalPoints?: number;
  isMultiApproach?: boolean;
  createdByName: string;
  /** Học kỳ rút gọn (vd. HK1 (2026-2027)) suy từ createdAt. */
  createdTermLabel: string;
  /** Rubric của giảng viên khác: xem cấu trúc, không sửa. */
  readOnly?: boolean;
}

export interface SemesterForInfer {
  id: string;
  name: string;
  academicYearId: string;
  startDate: string;
  endDate: string;
  status?: string;
}

/** Nhãn học kỳ rút gọn suy từ mốc tạo (catalog). */
export function formatCreatedTermLabel(
  createdAt: string | undefined,
  updatedAt: string | undefined,
  semesters: readonly SemesterForInfer[],
): string {
  if (!createdAt || semesters.length === 0) return '-';
  const hit = resolveSemester(createdAt, updatedAt ?? createdAt, semesters);
  if (!hit) return '-';
  const sem = semesters.find((s) => s.id === hit.id);
  return formatShortSemesterLabel(sem?.name);
}

export function activeQsRubrics(rubrics: Rubric[]): Rubric[] {
  return rubrics.filter((r) => (r.kind ?? 'qa') === 'qs' && r.isActive);
}

/** courseId có trong lớp dạy khớp năm/kỳ đã chọn. */
export function courseIdsForTerm(
  classes: TeachingClass[],
  opts: {
    academicYearId: string | null;
    semesterId: string | null;
    /** semesterId → academicYearId */
    semesterYearById: Map<string, string>;
  },
): Set<string> | null {
  const { academicYearId, semesterId, semesterYearById } = opts;
  if (!academicYearId && !semesterId) return null;

  const ids = new Set<string>();
  for (const klass of classes) {
    if (!klass.courseId || !klass.semesterId) continue;
    if (semesterId && klass.semesterId !== semesterId) continue;
    if (academicYearId) {
      const yearId = semesterYearById.get(klass.semesterId);
      if (yearId !== academicYearId) continue;
    }
    ids.add(klass.courseId);
  }
  return ids;
}

export type QsTypeFilter = 'all' | 'multi' | 'single';

export function filterQsRubricRows(
  rows: QsRubricListRow[],
  opts: {
    search: string;
    courseId: string | null;
    allowedCourseIds: Set<string> | null;
    typeFilter?: QsTypeFilter;
  },
): QsRubricListRow[] {
  const q = opts.search.trim().toLowerCase();
  const typeFilter = opts.typeFilter ?? 'all';
  return rows.filter((row) => {
    const isMulti = row.isMultiApproach ?? row.approachCount > 1;
    if (opts.courseId && row.courseId !== opts.courseId) return false;
    if (opts.allowedCourseIds && (!row.courseId || !opts.allowedCourseIds.has(row.courseId))) {
      return false;
    }
    if (typeFilter === 'multi' && !isMulti) return false;
    if (typeFilter === 'single' && isMulti) return false;
    if (!q) return true;
    return row.name.toLowerCase().includes(q) || row.courseLabel.toLowerCase().includes(q);
  });
}

export function buildQsRubricRows(
  rubrics: Rubric[],
  courseLabelById: Map<string, string>,
  createdByName: string,
  semesters: readonly SemesterForInfer[],
): QsRubricListRow[] {
  return activeQsRubrics(rubrics)
    .map((r) => {
      const approaches = r.approaches ?? [];
      const approachCount = approaches.length;
      const stepCount =
        approachCount > 0
          ? approaches.reduce((sum, a) => sum + a.steps.length, 0)
          : r.criteria.length;
      return {
        id: r.id,
        name: r.name,
        courseId: r.courseId ?? null,
        courseLabel:
          r.courseId && courseLabelById.has(r.courseId)
            ? courseLabelById.get(r.courseId)!
            : '-',
        approachCount,
        stepCount,
        totalPoints: r.totalPoints,
        isMultiApproach: approachCount > 1,
        createdByName: r.teacherName?.trim() || createdByName,
        createdTermLabel: formatCreatedTermLabel(r.createdAt, r.updatedAt, semesters),
        readOnly: r.owned === false,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

export interface QsRubricsSummary {
  total: number;
  multiCount: number;
  singleCount: number;
  totalSteps: number;
}

export function qsRubricsSummary(rows: QsRubricListRow[]): QsRubricsSummary {
  const multiCount = rows.filter((r) => r.isMultiApproach ?? r.approachCount > 1).length;
  return {
    total: rows.length,
    multiCount,
    singleCount: rows.length - multiCount,
    totalSteps: rows.reduce((sum, r) => sum + (r.stepCount ?? 0), 0),
  };
}
