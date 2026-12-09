'use client';

import { useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useSaveRubric } from '@/hooks/useGrading';
import { useCopyErrors } from '@/hooks/useRubricErrors';
import { useTeachingClasses } from '@/hooks/useTeaching';
import type { Rubric } from '@/lib/api/grading';
import type { RubricOverview } from '@/lib/api/rubric-errors';
import { shorten } from '@/lib/rubric-board';
import {
  buildSaveInput,
  hasErrors,
  newRow,
  parseCap,
  removedKeys,
  rowsFromRubric,
  sumCaps,
  validateRubric,
  type CriterionRow,
} from '@/lib/rubric-form';
import { approachesFromRubric } from '@/lib/qs-rubric-form';
import { cn } from '@/lib/utils';
import { QsRubricForm } from './QsRubricForm';

/**
 * Sửa tiêu chí & điểm tối đa của một rubric, hoặc tạo rubric mới (spec mục 5, D3). Giữ nguyên ý của hộp thoại cũ:
 * tiêu chí CÓ SẴN gửi lại KHOÁ gốc của nó và không cho gõ khoá - máy chủ sinh lại khoá từ mô tả cho tiêu chí nào
 * thiếu `key`, nên sửa một câu mô tả từng âm thầm cắt liên kết "lỗi → tiêu chí". Chỉ tiêu chí MỚI có ô khoá (tuỳ chọn).
 *
 * Tạo rubric: nếu giảng viên đã có rubric khác, mặc định là "sao chép từ một rubric đã có" - nhưng KHÔNG chọn sẵn
 * nguồn nào (D3). Tiêu chí sao chép GIỮ khoá của nguồn, vì đó là cách máy chủ ghép lỗi sang rubric mới.
 *
 * Ruột form nằm TRONG DialogContent - mỗi lần mở là một lần mount mới, không thừa hưởng nội dung gõ dở.
 *
 * Môn học bắt buộc khi tạo (gửi `courseId`). Tổng điểm chỉ ràng buộc UI.
 */
export type RubricCreateKind = 'qa' | 'qs-multi' | 'qs-single';

const ALL_CREATE_KINDS: RubricCreateKind[] = ['qa', 'qs-multi', 'qs-single'];

const CREATE_KIND_COPY: Record<
  RubricCreateKind,
  { title: string; text: string }
> = {
  qa: {
    title: 'Theo tiêu chí chung',
    text: 'Dùng chung nhiều câu; trừ điểm theo bảng lỗi.',
  },
  'qs-multi': {
    title: 'Theo câu hỏi (nhiều cách giải)',
    text: 'Nhiều cách giải; điểm tối đa tính theo cách giải cao nhất.',
  },
  'qs-single': {
    title: 'Theo tiêu chí chấm',
    text: 'Các tiêu chí chấm cho một câu hỏi; không thêm cách giải.',
  },
};

export function RubricDialog({
  open,
  onOpenChange,
  rubric,
  existingNames,
  errorCounts,
  overviews,
  rubrics = [],
  defaultKind = 'qa',
  allowedCreateKinds = ALL_CREATE_KINDS,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Bản mới nhất của rubric cần sửa; bỏ trống = tạo rubric mới. */
  rubric?: Rubric;
  existingNames: string[];
  /** Số lỗi ĐANG DÙNG gắn vào mỗi khoá tiêu chí - để cảnh báo khi xoá tiêu chí. */
  errorCounts: Record<string, number>;
  /** Mọi rubric của giảng viên: nguồn để sao chép khi tạo rubric mới. */
  overviews: RubricOverview[];
  /** Bản đầy đủ (có approaches) để sao chép QS. */
  rubrics?: Rubric[];
  /** Mặc định loại khi tạo (exam bank / trang QS → qs). */
  defaultKind?: 'qa' | 'qs' | RubricCreateKind;
  /** Loại hiện khi tạo - ví dụ trang Rubric theo câu hỏi chỉ QS. */
  allowedCreateKinds?: RubricCreateKind[];
  onSaved: (saved: Rubric) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const close = () => onOpenChange(false);
  const kinds =
    allowedCreateKinds.length > 0 ? allowedCreateKinds : ALL_CREATE_KINDS;
  return (
    <Dialog open={open} modal onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'flex flex-col gap-4 overflow-y-auto overscroll-contain',
          expanded
            ? 'h-[92vh] max-h-[92vh] w-[96vw] max-w-[96vw]'
            : 'h-[82vh] max-h-[82vh] w-[88vw] max-w-5xl',
        )}
      >
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="absolute right-12 top-3.5 h-8 gap-1.5 text-caption text-muted-foreground hover:text-foreground"
          aria-label={expanded ? 'Thu gọn' : 'Toàn trang'}
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? (
            <>
              <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              Thu gọn
            </>
          ) : (
            <>
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              Toàn trang
            </>
          )}
        </Button>
        {rubric ? (
          (rubric.kind ?? 'qa') === 'qs' ? (
            <QsRubricForm
              rubric={rubric}
              existingNames={existingNames}
              onSaved={onSaved}
              onClose={close}
            />
          ) : (
            <RubricForm
              rubric={rubric}
              existingNames={existingNames}
              errorCounts={errorCounts}
              onSaved={onSaved}
              onClose={close}
            />
          )
        ) : (
          <CreateBody
            existingNames={existingNames}
            overviews={overviews}
            rubrics={rubrics}
            defaultKind={defaultKind}
            allowedCreateKinds={kinds}
            onSaved={onSaved}
            onClose={close}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function toCreateKind(
  defaultKind: 'qa' | 'qs' | RubricCreateKind,
  allowed: RubricCreateKind[],
): RubricCreateKind {
  const mapped: RubricCreateKind =
    defaultKind === 'qs' ? 'qs-multi' : defaultKind;
  return allowed.includes(mapped) ? mapped : (allowed[0] ?? 'qa');
}

function CreateBody({
  existingNames,
  overviews,
  rubrics,
  defaultKind,
  allowedCreateKinds,
  onSaved,
  onClose,
}: {
  existingNames: string[];
  overviews: RubricOverview[];
  rubrics: Rubric[];
  defaultKind: 'qa' | 'qs' | RubricCreateKind;
  allowedCreateKinds: RubricCreateKind[];
  onSaved: (saved: Rubric) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<RubricCreateKind>(() =>
    toCreateKind(defaultKind, allowedCreateKinds),
  );
  const qsMode = kind === 'qs-multi' || kind === 'qs-single';
  const singleApproach = kind === 'qs-single';
  const qaOverviews = overviews; // overview hiện chủ yếu phục vụ QA / bảng lỗi
  const qsSources = rubrics.filter(
    (r) => (r.kind ?? 'qa') === 'qs' && r.isActive && !r.isArchived,
  );
  const hasAny = qsMode ? qsSources.length > 0 : qaOverviews.length > 0;
  const [mode, setMode] = useState<'copy' | 'blank'>(hasAny ? 'copy' : 'blank');
  const [source, setSource] = useState('');
  const srcOverview =
    kind === 'qa' && mode === 'copy'
      ? qaOverviews.find((o) => o.rubricName === source)
      : undefined;
  const srcQs =
    qsMode && mode === 'copy' ? qsSources.find((r) => r.id === source) : undefined;

  const selectKind = (next: RubricCreateKind) => {
    setKind(next);
    setSource('');
    const nextQs = next === 'qs-multi' || next === 'qs-single';
    setMode((nextQs ? qsSources.length > 0 : qaOverviews.length > 0) ? 'copy' : 'blank');
  };

  const kindOption = (id: RubricCreateKind) => {
    const copy = CREATE_KIND_COPY[id];
    return (
      <button
        key={id}
        type="button"
        aria-pressed={kind === id}
        onClick={() => selectKind(id)}
        className={cn(
          'flex flex-col gap-1 rounded-lg border p-3 text-left',
          kind === id ? 'border-primary bg-primary-subtle' : 'border-border hover:bg-surface-2',
        )}
      >
        <b className="text-small font-semibold">{copy.title}</b>
        <span className="text-caption text-muted-foreground">{copy.text}</span>
      </button>
    );
  };

  const seedApproaches = srcQs
    ? (() => {
        const all = approachesFromRubric(srcQs);
        return singleApproach ? all.slice(0, 1) : all;
      })()
    : undefined;

  const kindCols =
    allowedCreateKinds.length >= 3
      ? 'sm:grid-cols-3'
      : allowedCreateKinds.length === 2
        ? 'sm:grid-cols-2'
        : 'sm:grid-cols-1';

  const startFromHint = qsMode
    ? singleApproach
      ? mode === 'copy'
        ? 'Sao chép các tiêu chí chấm.'
        : 'Tự nhập các tiêu chí chấm.'
      : mode === 'copy'
        ? 'Sao chép cách giải và các bước chấm.'
        : 'Tự nhập cách giải và các bước chấm.'
    : mode === 'copy'
      ? 'Sao chép tiêu chí, điểm tối đa, lỗi và điểm trừ.'
      : 'Tự nhập tiêu chí và điểm tối đa; thêm lỗi sau.';

  return (
    <>
      <DialogHeader>
        <DialogTitle>Tạo rubric mới</DialogTitle>
      </DialogHeader>

      {allowedCreateKinds.length > 1 ? (
        <div role="group" aria-label="Loại rubric" className={cn('grid gap-2.5', kindCols)}>
          {allowedCreateKinds.map((id) => kindOption(id))}
        </div>
      ) : null}

      {hasAny && (
        <FormField id="rubric-start-from" label="Bắt đầu từ" hint={startFromHint}>
          <select
            id="rubric-start-from"
            aria-label="Bắt đầu từ"
            value={mode}
            onChange={(e) => {
              const next = e.target.value === 'blank' ? 'blank' : 'copy';
              setMode(next);
              if (next === 'blank') setSource('');
            }}
            className="h-10 w-full rounded-md border border-input bg-surface px-3 text-body"
          >
            <option value="copy">Một rubric đã có (khuyên dùng)</option>
            <option value="blank">Tạo trống</option>
          </select>
        </FormField>
      )}

      {mode === 'copy' && kind === 'qa' && (
        <FormField id="rubric-source" label="Sao chép từ">
          <select
            id="rubric-source"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="h-10 w-full rounded-md border border-input bg-surface px-3 text-body"
          >
            <option value="">Chọn rubric muốn sao chép…</option>
            {qaOverviews.map((o) => (
              <option key={o.rubricName} value={o.rubricName}>
                {o.rubricName} - {o.errorCount} lỗi
              </option>
            ))}
          </select>
        </FormField>
      )}

      {mode === 'copy' && qsMode && (
        <FormField id="rubric-source-qs" label="Sao chép từ">
          <select
            id="rubric-source-qs"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="h-10 w-full rounded-md border border-input bg-surface px-3 text-body"
          >
            <option value="">Chọn rubric theo câu hỏi…</option>
            {qsSources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} (v{r.version})
              </option>
            ))}
          </select>
        </FormField>
      )}

      {qsMode ? (
        mode === 'copy' && !srcQs ? (
          <>
            <p className="text-small text-muted-foreground">
              {singleApproach
                ? 'Chọn rubric theo câu hỏi để sao chép tiêu chí chấm, hoặc chọn Tạo trống.'
                : 'Chọn rubric theo câu hỏi để sao chép cách giải/bước, hoặc chọn Tạo trống.'}
            </p>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose}>
                Huỷ
              </Button>
              <Button type="button" disabled>
                {singleApproach ? 'Tạo rubric theo tiêu chí chấm' : 'Tạo rubric theo câu hỏi'}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <QsRubricForm
            key={`qs:${kind}:${mode}:${source}`}
            existingNames={existingNames}
            onSaved={onSaved}
            onClose={onClose}
            requireCourse
            singleApproach={singleApproach}
            seedCourseId={srcQs?.courseId ?? undefined}
            seedName={srcQs ? `${srcQs.name} - bản sao` : undefined}
            seedApproaches={seedApproaches}
          />
        )
      ) : mode === 'copy' && !srcOverview ? (
        <>
          <p className="text-small text-muted-foreground">
            Chọn rubric ở trên để xem các tiêu chí sẽ được sao chép. Bạn vẫn sửa được trước khi tạo.
          </p>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Huỷ
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled
              title="Chọn rubric muốn sao chép, hoặc chọn Tạo trống"
            >
              Tạo rubric
            </Button>
          </DialogFooter>
        </>
      ) : (
        <RubricForm
          key={`qa:${mode}:${source}`}
          existingNames={existingNames}
          errorCounts={{}}
          onSaved={onSaved}
          onClose={onClose}
          requireCourse
          seedCourseId={
            srcOverview
              ? rubrics.find((r) => r.name === srcOverview.rubricName && r.isActive)?.courseId ??
                undefined
              : undefined
          }
          seed={
            srcOverview
              ? {
                  name: `${srcOverview.rubricName} - bản sao`,
                  rows: srcOverview.criteria.map((c) => ({
                    id: `src-${c.key}`,
                    key: c.key,
                    existing: true,
                    description: c.description,
                    maxPoints: String(c.maxPoints),
                  })),
                }
              : undefined
          }
          copyFrom={
            srcOverview
              ? { name: srcOverview.rubricName, errorCount: srcOverview.errorCount }
              : undefined
          }
        />
      )}
    </>
  );
}

/** Dấu vân tay các hàng - để biết giảng viên đã đổi gì so với bản đang dùng. */
const fingerprint = (rows: CriterionRow[]) =>
  JSON.stringify(rows.map((r) => [r.id, r.key.trim(), r.description.trim(), parseCap(r.maxPoints)]));

function RubricForm({
  rubric,
  existingNames,
  errorCounts,
  onSaved,
  onClose,
  seed,
  copyFrom,
  requireCourse = false,
  seedCourseId,
}: {
  rubric?: Rubric;
  existingNames: string[];
  errorCounts: Record<string, number>;
  onSaved: (saved: Rubric) => void;
  onClose: () => void;
  /** Tạo từ bản sao: tên và hàng tiêu chí điền sẵn (đều sửa được). */
  seed?: { name: string; rows: CriterionRow[] };
  /** Có = sau khi lưu có thể sao chép lỗi từ rubric này sang rubric mới. */
  copyFrom?: { name: string; errorCount: number };
  /** Tạo mới: bắt buộc chọn môn (gửi courseId). */
  requireCourse?: boolean;
  /** Prefill môn khi sao chép. */
  seedCourseId?: string | null;
}) {
  const seq = useRef(0);
  const nextId = () => `new-${++seq.current}`;
  const [name, setName] = useState(seed?.name ?? '');
  const [courseId, setCourseId] = useState(
    () => seedCourseId ?? rubric?.courseId ?? '',
  );
  const [initialRows] = useState<CriterionRow[]>(() => (rubric ? rowsFromRubric(rubric) : (seed?.rows ?? [newRow('new-0')])));
  const [rows, setRows] = useState<CriterionRow[]>(initialRows);
  const [totalPoints, setTotalPoints] = useState(() => {
    if (rubric) return String(rubric.totalPoints);
    if (seed?.rows.length) {
      const sum = sumCaps(seed.rows);
      return sum > 0 ? String(sum) : '10';
    }
    return '10';
  });
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [copyErrorsToo, setCopyErrorsToo] = useState(true);
  const save = useSaveRubric();
  const copy = useCopyErrors();
  const teaching = useTeachingClasses();

  const courseOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: { value: string; label: string }[] = [];
    for (const klass of teaching.data ?? []) {
      const id = klass.courseId;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      options.push({ value: id, label: klass.courseName.trim() || id });
    }
    return options.sort((a, b) => a.label.localeCompare(b.label, 'vi'));
  }, [teaching.data]);

  const editing = rubric !== undefined;
  // Tạo mới (requireCourse) hoặc sửa bản legacy chưa có môn → bắt chọn.
  const needCourse = (!editing && requireCourse) || (editing && !rubric?.courseId);
  const errors = validateRubric(
    {
      name,
      nameEditable: !editing,
      existingNames,
      totalPoints,
      courseRequired: needCourse,
      courseId,
    },
    rows,
  );
  const changed = !editing || fingerprint(rows) !== fingerprint(initialRows);
  const busy = save.isPending || copy.isPending;
  const canSave = !hasErrors(errors) && changed && !busy;

  const touch = (field: string) => setTouched((prev) => new Set(prev).add(field));
  const shown = (field: string, message: string | undefined) => (touched.has(field) ? message : undefined);
  const patchRow = (id: string, patch: Partial<CriterionRow>) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const warnings = removedKeys(rubric, rows)
    .map((key) => ({ key, count: errorCounts[key] ?? 0, title: shorten(rubric?.criteria.find((c) => c.key === key)?.description ?? key, 40) }))
    .filter((w) => w.count > 0);

  function finish(saved: Rubric) {
    onSaved(saved);
    onClose();
  }

  function submit() {
    const payload = buildSaveInput(
      editing ? rubric.name : name,
      rows,
      courseId || rubric?.courseId || undefined,
    );
    save.mutate(payload, {
      onSuccess: (saved) => {
        if (!copyFrom || !copyErrorsToo) {
          finish(saved);
          return;
        }
        copy.mutate(
          { from: copyFrom.name, to: saved.name },
          {
            onSuccess: (r) => toast.success(`Đã tạo “${saved.name}” từ “${copyFrom.name}” - sao chép ${r.copied} lỗi. Hai rubric từ giờ độc lập.`),
            // Rubric ĐÃ được tạo: không rollback, chỉ nói rõ và chỉ đường làm lại ở dải "Rubric mới".
            onError: (e) =>
              toast.error(`Đã tạo “${saved.name}” nhưng chưa sao chép được lỗi - ${e.message}. Bạn có thể sao chép lại ở dải “Rubric mới”.`),
            onSettled: () => finish(saved),
          },
        );
      },
    });
  }

  return (
    <>
      {editing && (
        <DialogHeader>
          <DialogTitle>Sửa tiêu chí &amp; điểm tối đa - {rubric.name}</DialogTitle>
        </DialogHeader>
      )}

      <p className="text-caption text-muted-foreground">
        Hệ thống tự giữ lịch sử mọi lần sửa: bài đã chấm và phiên thi đã gắn rubric này giữ nguyên kết quả cũ.
      </p>

      {!editing && (
        <FormField id="rubric-name" label="Tên rubric" error={shown('name', errors.name)}>
          <Input
            id="rubric-name"
            value={name}
            invalid={shown('name', errors.name) !== undefined}
            placeholder="Ví dụ: Giữa kỳ CTDL"
            onChange={(e) => setName(e.target.value)}
            onBlur={() => touch('name')}
          />
        </FormField>
      )}

      {needCourse && (
        <FormField id="rubric-course" label="Môn học" error={shown('courseName', errors.courseName)}>
          <SearchableSelect
            value={courseId}
            onValueChange={(v) => {
              setCourseId(v);
              touch('courseName');
            }}
            options={courseOptions}
            disabled={teaching.isLoading}
            placeholder={teaching.isLoading ? 'Đang tải…' : 'Chọn môn học'}
            searchPlaceholder="Tìm môn học…"
            emptyText="Không tìm thấy môn học trong lớp bạn dạy."
            ariaLabel="Chọn môn học"
          />
        </FormField>
      )}

      <FormField
        id="rubric-total"
        label="Tổng điểm"
        className="w-full sm:w-40"
        error={shown('totalPoints', errors.totalPoints)}
        hint={`Đã phân bổ ${sumCaps(rows)} / ${parseCap(totalPoints) ?? '-'} điểm.`}
      >
        <Input
          id="rubric-total"
          inputMode="decimal"
          value={totalPoints}
          invalid={shown('totalPoints', errors.totalPoints) !== undefined}
          onChange={(e) => setTotalPoints(e.target.value)}
          onBlur={() => touch('totalPoints')}
        />
      </FormField>

      <div className="flex flex-col gap-4">
        {rows.map((row, index) => {
          const n = index + 1;
          const rowErrors = errors.rows[row.id] ?? {};
          return (
            <div key={row.id} className="flex flex-col gap-2 rounded-md border border-border p-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                <FormField
                  id={`criterion-${row.id}`}
                  label={`Tiêu chí ${n}`}
                  className="flex-1"
                  error={shown(`${row.id}:description`, rowErrors.description)}
                >
                  <Input
                    id={`criterion-${row.id}`}
                    value={row.description}
                    invalid={shown(`${row.id}:description`, rowErrors.description) !== undefined}
                    placeholder="Ví dụ: Trình bày thuật toán rõ ràng, có độ phức tạp"
                    onChange={(e) => patchRow(row.id, { description: e.target.value })}
                    onBlur={() => touch(`${row.id}:description`)}
                  />
                </FormField>
                <FormField
                  id={`cap-${row.id}`}
                  label="Điểm tối đa"
                  className="w-full sm:w-32"
                  error={shown(`${row.id}:maxPoints`, rowErrors.maxPoints)}
                >
                  <Input
                    id={`cap-${row.id}`}
                    inputMode="decimal"
                    value={row.maxPoints}
                    invalid={shown(`${row.id}:maxPoints`, rowErrors.maxPoints) !== undefined}
                    onChange={(e) => patchRow(row.id, { maxPoints: e.target.value })}
                    onBlur={() => touch(`${row.id}:maxPoints`)}
                  />
                </FormField>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0 hover:bg-danger-subtle hover:text-danger-strong sm:mt-7"
                  aria-label={`Xoá tiêu chí ${n}`}
                  disabled={rows.length === 1}
                  onClick={() => setRows((prev) => prev.filter((r) => r.id !== row.id))}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>

              {row.existing ? (
                <p className="text-caption text-muted-foreground">
                  Khoá <span className="font-mono">{row.key}</span> - cố định, các lỗi gắn với tiêu chí này theo khoá đó.
                </p>
              ) : (
                <FormField
                  id={`key-${row.id}`}
                  label={`Khoá tiêu chí ${n} (tuỳ chọn)`}
                  error={shown(`${row.id}:key`, rowErrors.key)}
                  hint="Để trống: hệ thống tự đặt từ mô tả. Không đổi được sau khi lưu."
                >
                  <Input
                    id={`key-${row.id}`}
                    className="font-mono"
                    value={row.key}
                    invalid={shown(`${row.id}:key`, rowErrors.key) !== undefined}
                    onChange={(e) => patchRow(row.id, { key: e.target.value })}
                    onBlur={() => touch(`${row.id}:key`)}
                  />
                </FormField>
              )}
            </div>
          );
        })}
      </div>

      <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setRows((prev) => [...prev, newRow(nextId())])}>
        <Plus className="h-4 w-4" aria-hidden="true" />
        Thêm tiêu chí
      </Button>

      {copyFrom && (
        <label className="flex cursor-pointer items-start gap-2.5">
          <input type="checkbox" className="mt-1" checked={copyErrorsToo} onChange={(e) => setCopyErrorsToo(e.target.checked)} />
          <span>
            <b className="font-semibold">Sao chép cả {copyFrom.errorCount} lỗi và điểm trừ</b>
            <br />
            <span className="text-small text-muted-foreground">
              Lỗi thuộc tiêu chí bạn xoá khỏi rubric mới sẽ không được sao chép. Lỗi AI đề xuất không sao chép.
            </span>
          </span>
        </label>
      )}

      {errors.general && (
        <p role="alert" className="text-small font-medium text-danger-strong">
          {errors.general}
        </p>
      )}

      {warnings.map((w) => (
        <Alert key={w.key} variant="warning">
          <AlertDescription>
            Còn {w.count} lỗi đang nằm trong tiêu chí “{w.title}” - sau khi lưu, chúng cần được chuyển sang tiêu chí khác.
          </AlertDescription>
        </Alert>
      ))}

      {save.isError && (
        <Alert variant="destructive">
          <AlertDescription>{save.error?.message}</AlertDescription>
        </Alert>
      )}

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          Huỷ
        </Button>
        <Button type="button" variant="primary" disabled={!canSave} loading={busy} onClick={submit}>
          {editing ? 'Lưu thay đổi' : 'Tạo rubric'}
        </Button>
      </DialogFooter>
    </>
  );
}
