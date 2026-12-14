'use client';

import { useMemo, useRef, useState } from 'react';
import { Calculator, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useSaveRubric } from '@/hooks/useGrading';
import { useTeachingClasses } from '@/hooks/useTeaching';
import type { Rubric } from '@/lib/api/grading';
import { formatVnPoints } from '@/lib/format';
import {
  approachOrdinalLabel,
  approachesFromRubric,
  buildSaveQsInput,
  hasQsErrors,
  maxApproachCaps,
  newQsApproach,
  newQsStep,
  sumApproachCaps,
  validateQsRubric,
  type QsApproachRow,
} from '@/lib/qs-rubric-form';
import { parseCap } from '@/lib/rubric-form';

export function QsRubricForm({
  rubric,
  existingNames,
  onSaved,
  onClose,
  seedName,
  seedApproaches,
  requireCourse = false,
  seedCourseId,
  singleApproach = false,
}: {
  rubric?: Rubric;
  existingNames: string[];
  onSaved: (saved: Rubric) => void;
  onClose: () => void;
  seedName?: string;
  seedApproaches?: QsApproachRow[];
  requireCourse?: boolean;
  seedCourseId?: string | null;
  /** Tạo với đúng một cách giải - ẩn nút thêm/xoá cách giải. */
  singleApproach?: boolean;
}) {
  const seq = useRef(0);
  const nextId = () => `qs-${++seq.current}`;
  const editing = rubric !== undefined;

  const [name, setName] = useState(seedName ?? '');
  const [courseId, setCourseId] = useState(
    () => seedCourseId ?? rubric?.courseId ?? '',
  );
  const [approaches, setApproaches] = useState<QsApproachRow[]>(() => {
    if (rubric) return approachesFromRubric(rubric);
    if (seedApproaches?.length) {
      return singleApproach ? seedApproaches.slice(0, 1) : seedApproaches;
    }
    return [newQsApproach(nextId(), nextId(), approachOrdinalLabel(0))];
  });
  const [totalPoints, setTotalPoints] = useState(() => {
    if (rubric) return String(rubric.totalPoints);
    const seeded = singleApproach ? (seedApproaches ?? []).slice(0, 1) : (seedApproaches ?? []);
    const max = maxApproachCaps(seeded);
    return max > 0 ? String(max) : '10';
  });
  const [active, setActive] = useState(0);
  const save = useSaveRubric();
  const teaching = useTeachingClasses();
  const lockSingle = singleApproach && !editing;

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

  const needCourse = (!editing && requireCourse) || (editing && !rubric?.courseId);
  const errors = validateQsRubric(
    {
      name,
      nameEditable: !editing,
      existingNames,
      totalPoints,
      courseRequired: needCourse,
      courseId,
    },
    approaches,
  );
  const busy = save.isPending;
  const canSave = !hasQsErrors(errors) && !busy;
  const displayMax = maxApproachCaps(approaches);

  const patchApproach = (id: string, patch: Partial<QsApproachRow>) =>
    setApproaches((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));

  const patchStep = (approachId: string, stepId: string, patch: Partial<QsApproachRow['steps'][0]>) =>
    setApproaches((prev) =>
      prev.map((a) =>
        a.id !== approachId
          ? a
          : { ...a, steps: a.steps.map((s) => (s.id === stepId ? { ...s, ...patch } : s)) },
      ),
    );

  const current = approaches[active] ?? approaches[0];

  function submit() {
    if (!canSave) return;
    const payload = buildSaveQsInput(
      editing ? rubric!.name : name,
      approaches,
      courseId || rubric?.courseId || undefined,
    );
    save.mutate(payload, {
      onSuccess: (saved) => {
        toast.success(
          editing
            ? 'Đã lưu phiên bản rubric mới.'
            : lockSingle
              ? 'Đã tạo rubric theo tiêu chí chấm.'
              : 'Đã tạo rubric theo câu hỏi.',
        );
        onSaved(saved);
        onClose();
      },
      onError: (err) => toast.error(err instanceof Error ? err.message : 'Không lưu được.'),
    });
  }

  return (
    <>
      <DialogHeader className="pr-24">
        <DialogTitle>
          {editing
            ? 'Sửa rubric theo câu hỏi'
            : lockSingle
              ? 'Tạo rubric theo tiêu chí chấm'
              : 'Tạo rubric theo câu hỏi'}
        </DialogTitle>
      </DialogHeader>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto overscroll-contain lg:grid-cols-12">
        <div className="flex flex-col gap-4 lg:col-span-7">
          {needCourse ? (
            <FormField id="qs-course" label="Môn học" error={needCourse && !courseId ? 'Chọn môn học.' : undefined}>
              <SearchableSelect
                value={courseId}
                onValueChange={setCourseId}
                options={courseOptions}
                disabled={teaching.isLoading}
                placeholder={teaching.isLoading ? 'Đang tải…' : 'Chọn môn học'}
                searchPlaceholder="Tìm môn học…"
                emptyText="Không tìm thấy môn học trong lớp bạn dạy."
                ariaLabel="Chọn môn học"
              />
            </FormField>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
            {!editing ? (
              <FormField id="qs-name" label="Tên rubric" error={errors.name}>
                <Input
                  id="qs-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={200}
                  placeholder="VD: 01_largest_product"
                />
              </FormField>
            ) : (
              <div className="flex flex-col justify-center rounded-md border border-border bg-surface/60 px-3 py-2 text-small">
                <span className="text-caption text-muted-foreground">Rubric</span>
                <span className="font-medium text-foreground">
                  {rubric.name} <span className="font-normal text-muted-foreground">- lưu sẽ tạo phiên bản mới</span>
                </span>
              </div>
            )}

            <FormField id="qs-total" label="Tổng điểm tối đa" error={errors.totalPoints}>
              <Input
                id="qs-total"
                value={totalPoints}
                onChange={(e) => setTotalPoints(e.target.value)}
              />
            </FormField>
          </div>

          {errors.general ? (
            <Alert variant="destructive">
              <AlertDescription>{errors.general}</AlertDescription>
            </Alert>
          ) : null}

          {!lockSingle ? (
            <div className="flex flex-wrap items-center gap-2">
              {approaches.map((a, i) => {
                const ordinal = approachOrdinalLabel(i);
                const custom = a.name.trim() && a.name.trim() !== ordinal ? a.name.trim() : null;
                return (
                  <Button
                    key={a.id}
                    type="button"
                    size="sm"
                    variant={i === active ? 'default' : 'outline'}
                    onClick={() => setActive(i)}
                  >
                    {ordinal}
                    {custom ? ` - ${custom}` : ''} ({formatVnPoints(sumApproachCaps(a))})
                  </Button>
                );
              })}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={approaches.length >= 20}
                onClick={() => {
                  setApproaches((prev) => [
                    ...prev,
                    newQsApproach(nextId(), nextId(), approachOrdinalLabel(prev.length)),
                  ]);
                  setActive(approaches.length);
                }}
              >
                <Plus className="mr-1 h-4 w-4" />
                Thêm cách giải
              </Button>
            </div>
          ) : null}

          {current ? (
            <div className="flex flex-col gap-3 rounded-md border border-border bg-surface/40 p-3">
              {!lockSingle ? (
                <div className="flex flex-wrap items-end gap-3">
                  <p className="w-full text-sm font-semibold text-foreground">
                    {approachOrdinalLabel(
                      Math.max(
                        0,
                        approaches.findIndex((a) => a.id === current.id),
                      ),
                    )}
                    <span className="ml-2 font-normal text-muted-foreground">
                      · {current.steps.length} bước · {formatVnPoints(sumApproachCaps(current))} điểm
                    </span>
                  </p>
                  <FormField
                    id={`ap-name-${current.id}`}
                    label="Tên cách giải (tuỳ chọn - mô tả thêm)"
                    className="min-w-[12rem] flex-1"
                    error={errors.approaches[current.id]?.name}
                  >
                    <Input
                      id={`ap-name-${current.id}`}
                      value={current.name}
                      onChange={(e) => patchApproach(current.id, { name: e.target.value })}
                      placeholder={approachOrdinalLabel(
                        Math.max(
                          0,
                          approaches.findIndex((a) => a.id === current.id),
                        ),
                      )}
                    />
                  </FormField>
                  {approaches.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Xóa cách giải"
                      onClick={() => {
                        setApproaches((prev) => prev.filter((a) => a.id !== current.id));
                        setActive((i) => Math.max(0, i - 1));
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {errors.approaches[current.id]?.steps ? (
                <p className="text-sm text-destructive">{errors.approaches[current.id]?.steps}</p>
              ) : null}

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium">
                    {lockSingle
                      ? 'Các tiêu chí chấm'
                      : `Các bước của ${approachOrdinalLabel(Math.max(0, approaches.findIndex((a) => a.id === current.id)))} (theo thứ tự)`}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={current.steps.length >= 30}
                    onClick={() =>
                      patchApproach(current.id, {
                        steps: [...current.steps, newQsStep(nextId())],
                      })
                    }
                  >
                    <Plus className="mr-1 h-4 w-4" />
                    {lockSingle ? 'Thêm tiêu chí' : 'Thêm bước'}
                  </Button>
                </div>

                {current.steps.map((step, si) => {
                  const se = errors.approaches[current.id]?.stepsById?.[step.id];
                  const itemLabel = lockSingle ? `Tiêu chí ${si + 1}` : `Bước ${si + 1} - mô tả`;
                  const deleteLabel = lockSingle
                    ? `Xóa tiêu chí ${si + 1}`
                    : `Xóa bước ${si + 1}`;
                  return (
                    <div
                      key={step.id}
                      className="grid gap-2 rounded-md bg-muted/40 p-2 sm:grid-cols-[2.5rem_1fr_6rem_auto]"
                    >
                      <div className="flex items-end justify-center pb-2">
                        <span
                          className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/15 text-sm font-semibold text-primary"
                          aria-hidden
                        >
                          {si + 1}
                        </span>
                      </div>
                      <FormField id={`st-desc-${step.id}`} label={itemLabel} error={se?.description}>
                        <Input
                          id={`st-desc-${step.id}`}
                          value={step.description}
                          onChange={(e) =>
                            patchStep(current.id, step.id, { description: e.target.value })
                          }
                        />
                      </FormField>
                      <FormField id={`st-pts-${step.id}`} label="Điểm" error={se?.maxPoints}>
                        <Input
                          id={`st-pts-${step.id}`}
                          value={step.maxPoints}
                          onChange={(e) =>
                            patchStep(current.id, step.id, { maxPoints: e.target.value })
                          }
                        />
                      </FormField>
                      <div className="flex items-end">
                        {current.steps.length > 1 ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={deleteLabel}
                            onClick={() =>
                              patchApproach(current.id, {
                                steps: current.steps.filter((s) => s.id !== step.id),
                              })
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        ) : (
                          <span className="h-10 w-10" />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        <aside aria-label="Xem trước cấu trúc và quy đổi" className="flex flex-col gap-3 rounded-lg border border-border bg-surface/50 p-4 lg:col-span-5">
          <div className="flex items-center gap-2 text-small font-semibold text-foreground">
            <Calculator className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Xem trước cấu trúc &amp; quy đổi</span>
          </div>

          <Alert>
            <AlertDescription>
              {lockSingle ? (
                <>
                  Chấm theo các tiêu chí của câu hỏi. Điểm tối đa hiển thị:{' '}
                  {parseCap(totalPoints) ?? '-'} điểm (hiện{' '}
                  {formatVnPoints(displayMax)} từ các tiêu chí).
                </>
              ) : (
                <>
                  Chấm theo một cách giải; quy đổi{' '}
                  <code className="text-xs">điểm đạt / M × điểm câu</code> với M là tổng điểm của
                  cách giải cao nhất ({formatVnPoints(displayMax)}). Điểm tối đa hiển thị:{' '}
                  {parseCap(totalPoints) ?? '-'} điểm. Không cộng dồn các cách giải.
                </>
              )}
            </AlertDescription>
          </Alert>

          <div className="flex flex-col gap-2">
            {approaches.map((a, i) => {
              const ordinal = approachOrdinalLabel(i);
              const total = sumApproachCaps(a);
              const custom = a.name.trim() && a.name.trim() !== ordinal ? a.name.trim() : null;
              return (
                <div key={a.id} className="rounded-md border border-border bg-card p-3 text-small">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">
                      {ordinal}
                      {custom ? ` - ${custom}` : ''}
                    </span>
                    <Badge variant={i === active ? 'primary' : 'default'}>
                      {a.steps.length} bước · {formatVnPoints(total)} đ
                    </Badge>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
          Huỷ
        </Button>
        <Button type="button" onClick={submit} disabled={!canSave}>
          {busy
            ? 'Đang lưu…'
            : editing
              ? 'Lưu phiên bản mới'
              : lockSingle
                ? 'Tạo rubric theo tiêu chí chấm'
                : 'Tạo rubric theo câu hỏi'}
        </Button>
      </DialogFooter>
    </>
  );
}
