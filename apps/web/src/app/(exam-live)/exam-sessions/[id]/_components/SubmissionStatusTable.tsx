'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { FileCheck } from 'lucide-react';
import { EmptyState } from '@/components/layout/empty-state';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  SubmissionPreviewModal,
  type SubmissionPreviewItem,
} from '@/components/submissions/SubmissionPreviewModal';
import { NARROW_LIST_QUERY, useMediaQuery } from '@/hooks/useMediaQuery';
import { cn } from '@/lib/utils';
import type {
  DeliverableColumn,
  DeliverableState,
  SubmissionRowStudent,
} from '@/lib/submission-rows';
import {
  STATE_PRESENTATION,
  describeArchiveCheck,
  formatDeliverableColumnLabel,
  formatFileExtension,
  formatFileSize,
  formatSubmissionTime,
} from './deliverable-display';
import { SubmissionStatusCards } from './SubmissionStatusCards';

const DEFAULT_EMPTY_STUDENTS_DESCRIPTION =
  'Bảng sẽ tự cập nhật ngay khi sinh viên nộp bài - không cần tải lại trang.';

interface SubmissionStatusTableProps {
  deliverables: DeliverableColumn[];
  students: SubmissionRowStudent[];
  /**
   * Overrides the "no students yet" copy. The default assumes a live,
   * still-updating table (true on the lobby page); the per-session
   * submissions detail page reuses this component post-hoc, with nothing
   * left to auto-update, so it supplies its own copy instead.
   */
  emptyStudentsDescription?: string;
  /**
   * Đến từ luồng search (`?student=`): highlight dòng của SV này và mở sẵn
   * dialog bài nộp của họ, ĐÚNG MỘT LẦN. Vắng mặt ở trang lobby, nên trang
   * đó không đổi hành vi. Xem spec §5.2 và sáu cái bẫy ở §6.
   */
  focusStudentMssv?: string;
  /**
   * Điểm CHỈ-ĐỌC theo MSSV, chỉ trang chi tiết post-hoc truyền. Vắng mặt ở
   * trang lobby: giữa lúc thi thì điểm chưa tồn tại và không có nghĩa gì.
   * Tầng 2 (spec §7) mới làm chấm/chấm lại thật.
   */
  gradingByMssv?: Record<string, { score: number | null; status: string }>;
  /**
   * Bật modal xem bài nộp trực tiếp (SubmissionPreviewModal) thay cho hộp thoại
   * chỉ tải file. Mặc định `false` để trang sảnh thi live `/exam-sessions/[id]`
   * không bị ảnh hưởng.
   */
  enableInlinePreview?: boolean;
  /**
   * Toàn bộ danh sách SV dùng để duyệt `SV trước` / `SV sau` xuyên qua phân trang
   * trong SubmissionPreviewModal. Nếu bỏ trống sẽ dùng `students`.
   */
  previewStudents?: SubmissionRowStudent[];
  /** Danh sách file bắt buộc bên trong file nén theo từng deliverableId (cho checklist ZIP). */
  requiredEntriesByDeliverable?: Record<string, string[]>;
  /** Tuỳ chọn ghi đè hàm tải blob (dùng cho unit test). */
  fetchPreviewBlob?: (url: string) => Promise<Blob>;
}

const PREVIEW_STATUS_VARIANT: Record<
  DeliverableState,
  'success' | 'destructive' | 'warning' | 'outline'
> = {
  collected: 'success',
  invalid: 'destructive',
  absent: 'warning',
  pending: 'outline',
};

/** id DOM phải ổn định để effect focus tìm lại được đúng dòng. */
function rowDomId(mssv: string): string {
  return `submission-row-${encodeURIComponent(mssv)}`;
}
function viewButtonDomId(mssv: string): string {
  return `submission-view-${encodeURIComponent(mssv)}`;
}

/**
 * The table's own scrollport (see components/ui/table.tsx for why the cap
 * has to live on the wrapper and nowhere else).
 *
 * Two ways of being bounded, because the two layouts have different
 * information to work with. Stacked on a narrow screen there is no height
 * to divide up, so `22rem` simply stops one list from eating the whole
 * page. Side by side from `lg`, the page bounds each panel to the viewport
 * and this grows into whatever is left (`flex-1`) - so nothing here has to
 * guess how tall the card header, the progress line, or the "không tải
 * được" alert above it happen to be today.
 *
 * A box that scrolls has to be focusable to be scrollable without a mouse
 * (WCAG 2.1.1), and a focusable box needs a name - hence all three.
 */
const SCROLL_CONTAINER = {
  role: 'region',
  'aria-label': 'Bảng trạng thái nộp bài',
  tabIndex: 0,
  className: 'max-h-[22rem] overflow-y-auto lg:max-h-none lg:min-h-0 lg:flex-1',
} as const;

/**
 * The rule under the sticky header, drawn by the cells rather than the row.
 *
 * The header row already asks for `border-b` (see TableHeader), but the
 * primitive's table is `border-collapse: collapse`, where a collapsed
 * border belongs to the TABLE, not to the row that declared it - so it
 * stays put while a sticky `<thead>` travels, and the header ends up
 * looking like it is sitting on top of the first body row with no edge
 * between them. An inset shadow is painted by the cell itself, so it goes
 * where the cell goes.
 *
 * The collapsed border TableHeader asks for is switched off alongside
 * (`[&_tr]:border-b-0` on the header below) - leaving both would stack a
 * 1px border and a 1px shadow into a 2px rule while the header sits at
 * rest, which then thins to 1px the moment it sticks.
 */
const STICKY_HEAD_RULE = 'shadow-[inset_0_-1px_0_hsl(var(--border))]';

/**
 * Students down, required deliverables across. A real <table> because the
 * data genuinely is a matrix - a screen reader can then announce which
 * filename a cell belongs to, which a div grid would lose entirely.
 */
export function SubmissionStatusTable({
  deliverables,
  students,
  emptyStudentsDescription = DEFAULT_EMPTY_STUDENTS_DESCRIPTION,
  focusStudentMssv,
  gradingByMssv,
  enableInlinePreview = false,
  previewStudents,
  requiredEntriesByDeliverable,
  fetchPreviewBlob,
}: SubmissionStatusTableProps) {
  const isNarrow = useMediaQuery(NARROW_LIST_QUERY);
  const [selectedStudentMssv, setSelectedStudentMssv] = useState<string | null>(null);
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);

  const selectedStudent = selectedStudentMssv
    ? students.find((student) => student.studentMssv === selectedStudentMssv) ?? null
    : null;

  const previewSourceStudents = previewStudents ?? students;

  const previewItems = useMemo<SubmissionPreviewItem[]>(() => {
    if (!enableInlinePreview) return [];
    const list: SubmissionPreviewItem[] = [];
    for (const student of previewSourceStudents) {
      const grade = gradingByMssv?.[student.studentMssv];
      for (const deliverable of deliverables) {
        const cell = student.byDeliverable[deliverable.id];
        if (!cell?.downloadUrl) continue;
        const state: DeliverableState = cell.state ?? 'pending';
        const presentation = STATE_PRESENTATION[state];
        const fileName = cell.filename || deliverable.requiredFilename;
        const parsedSize = cell.fileSize ? Number(cell.fileSize) : null;
        const missingNote =
          cell.archiveMissingEntries && cell.archiveMissingEntries.length > 0
            ? `Thiếu: ${cell.archiveMissingEntries.join(', ')}`
            : null;
        list.push({
          id: `${student.studentMssv}::${deliverable.id}`,
          studentMssv: student.studentMssv,
          studentName: student.fullName,
          statusLabel: presentation.label,
          statusVariant: PREVIEW_STATUS_VARIANT[state],
          fileName,
          fileSizeBytes: parsedSize !== null && Number.isFinite(parsedSize) ? parsedSize : null,
          submittedAtLabel: formatSubmissionTime(cell.submittedAt),
          currentScore: grade?.score ?? null,
          archiveCheckStatus: cell.archiveCheckStatus ?? null,
          archiveCheckError: cell.archiveCheckError ?? missingNote,
          requiredEntries: requiredEntriesByDeliverable?.[deliverable.id],
          downloadUrl: cell.downloadUrl,
        });
      }
    }
    return list;
  }, [
    enableInlinePreview,
    previewSourceStudents,
    deliverables,
    gradingByMssv,
    requiredEntriesByDeliverable,
  ]);

  const activePreviewIndex = activePreviewId
    ? previewItems.findIndex((item) => item.id === activePreviewId)
    : -1;

  const handleOpenStudent = (mssv: string) => {
    if (enableInlinePreview) {
      const found = previewItems.find(
        (item) => item.studentMssv.toLowerCase() === mssv.toLowerCase(),
      );
      if (found) {
        setActivePreviewId(found.id);
        return;
      }
    }
    setSelectedStudentMssv(mssv);
  };

  // Bẫy 2: React Query refetch tạo mảng `students` MỚI mỗi lần. Nếu effect
  // dưới phụ thuộc vào `students`, dialog sẽ tự bật lại ngay giữa lúc giảng
  // viên đang đọc. Ref chốt "đã áp dụng rồi", và chỉ reset khi
  // focusStudentMssv đổi - không phải khi students đổi.
  const appliedFocusRef = useRef<string | null>(null);

  useEffect(() => {
    // Bẫy 6: không có prop (trang lobby) thì không được tự mở dialog nào cả.
    if (!focusStudentMssv) return;
    if (appliedFocusRef.current === focusStudentMssv) return;

    // Bẫy 1: render đầu tiên students còn rỗng (query đang chạy). Điều kiện
    // kích hoạt là "đã tìm thấy dòng", không phải "vừa mount".
    const match = students.find(
      (student) => student.studentMssv.toLowerCase() === focusStudentMssv.toLowerCase(),
    );
    // Bẫy 3: URL cũ hoặc sửa tay -> không có dòng nào khớp. Im lặng bỏ qua.
    if (!match) return;

    appliedFocusRef.current = focusStudentMssv;
    if (enableInlinePreview) {
      const found = previewItems.find(
        (item) => item.studentMssv.toLowerCase() === match.studentMssv.toLowerCase(),
      );
      if (found) {
        setActivePreviewId(found.id);
      } else {
        setSelectedStudentMssv(match.studentMssv);
      }
    } else {
      setSelectedStudentMssv(match.studentMssv);
    }

    const row = document.getElementById(rowDomId(match.studentMssv));
    if (row) {
      // Bẫy 5: tôn trọng prefers-reduced-motion.
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      row.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    }
  }, [focusStudentMssv, students, enableInlinePreview, previewItems]);

  // Bẫy 4: Radix trả focus về trigger khi đóng dialog, nhưng dialog này mở
  // bằng code nên không có trigger - mặc định của Radix là để focus ở
  // phần tử đã focus TRƯỚC KHI dialog mở, tức là <body>, và giảng viên mất
  // vị trí. Trả nó về nút "Xem bài nộp" của chính dòng đó.
  const returnFocusToRow = (mssv: string) => {
    document.getElementById(viewButtonDomId(mssv))?.focus();
  };

  // `onOpenChange` chạy đồng bộ khi dialog đóng, nhưng gọi returnFocusToRow
  // ngay trong đó không có tác dụng: lúc này `DialogContent` - và
  // `FocusScope` bên trong nó - vẫn còn mounted, và guard "trapped" của
  // FocusScope lập tức revert bất kỳ `.focus()` nào nhắm ra ngoài container
  // dialog trở lại bên trong nó. Ref này nhớ SV nào đang đóng, để
  // `onCloseAutoFocus` bên dưới - đúng lúc `DialogContent` unmount và
  // FocusScope không còn giữ trap nữa - mới preventDefault() hành vi mặc
  // định của Radix (trả về <body>, vì không có trigger thật) và focus
  // đúng chỗ thay vào đó.
  const closingStudentMssvRef = useRef<string | null>(null);

  if (deliverables.length === 0) {
    return (
      <EmptyState
        icon={FileCheck}
        title="Phiên thi này chưa khai báo file bắt buộc"
        description="Không có gì để thu - hãy tạo lại phiên thi với danh sách file cần nộp."
        tone="muted"
      />
    );
  }

  if (students.length === 0) {
    return (
      <EmptyState
        icon={FileCheck}
        title="Chưa có bài nộp nào"
        description={emptyStudentsDescription}
        tone="muted"
      />
    );
  }

  return (
    // The matrix grows one column per required file, so it scrolls inside
    // its own container rather than pushing the page sideways - and, since
    // it grows one ROW per student, that same container caps its height so
    // a class of forty no longer pushes everything below it off the page.
    // Exactly one scrollport, deliberately: a second wrapper around this
    // one would become what the sticky header below resolves against, and
    // the header would scroll away. See components/ui/table.tsx.
    <>
      {isNarrow ? (
        <div {...SCROLL_CONTAINER}>
          <SubmissionStatusCards
            deliverables={deliverables}
            students={students}
            focusStudentMssv={focusStudentMssv}
            rowDomId={rowDomId}
            viewButtonDomId={viewButtonDomId}
            onSelectStudent={handleOpenStudent}
          />
        </div>
      ) : (
        <Table container={SCROLL_CONTAINER}>
          <TableHeader className="sticky top-0 z-10 [&_tr]:border-b-0">
            <TableRow className="hover:bg-transparent">
              <TableHead scope="col" className={STICKY_HEAD_RULE}>
                Sinh viên
              </TableHead>
              {deliverables.map((deliverable) => (
                <TableHead
                  key={deliverable.id}
                  scope="col"
                  title={deliverable.requiredFilename}
                  className={cn('whitespace-nowrap', STICKY_HEAD_RULE)}
                >
                  {formatDeliverableColumnLabel(deliverable.requiredFilename)}
                </TableHead>
              ))}
              <TableHead scope="col" className={cn('whitespace-nowrap', STICKY_HEAD_RULE)}>
                Xem bài nộp
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {students.map((student) => {
              // Tính một lần, dùng lại cho cả aria-current lẫn className - hai
              // nơi dùng cùng một điều kiện thì chỉ nên có một chỗ định nghĩa
              // nó là gì.
              const isFocused = Boolean(
                focusStudentMssv &&
                  student.studentMssv.toLowerCase() === focusStudentMssv.toLowerCase(),
              );
              return (
                <TableRow
                  key={student.studentMssv}
                  id={rowDomId(student.studentMssv)}
                  aria-current={isFocused ? 'true' : undefined}
                  className={cn(isFocused && 'bg-info-subtle')}
                >
                  <TableCell>
                    <span className="font-medium text-foreground">{student.fullName}</span>
                    <span className="ml-2 font-mono text-caption text-muted-foreground">
                      {student.studentMssv}
                    </span>
                    {/* Kèm TÊN LỚP GỐC, không chỉ chữ "thi bù": biết em thi
                        bù mà không biết từ lớp nào thì vẫn phải đi tra, và
                        lớp gốc là thứ quyết định bài của em về tay ai. */}
                    {student.makeupFromClass && (
                      <Badge variant="info" className="ml-2">
                        Thi bù - {student.makeupFromClass}
                      </Badge>
                    )}
                  </TableCell>
                  {deliverables.map((deliverable) => {
                    const cell = student.byDeliverable[deliverable.id];
                    const state: DeliverableState = cell?.state ?? 'pending';
                    const presentation = STATE_PRESENTATION[state];
                    const time = formatSubmissionTime(cell?.submittedAt);
                    const archiveCheck = cell ? describeArchiveCheck(cell) : null;
                    return (
                      <TableCell key={deliverable.id} className="whitespace-nowrap">
                        <span
                          className={cn(
                            'inline-flex items-center gap-2 font-medium',
                            presentation.text,
                          )}
                        >
                          <span
                            className={cn('h-2 w-2 shrink-0 rounded-full', presentation.dot)}
                            aria-hidden="true"
                          />
                          <span aria-hidden="true">{presentation.symbol}</span>
                          {presentation.label}
                        </span>
                        {time && (
                          <span className="ml-2 tabular-nums text-caption text-muted-foreground">
                            {time}
                          </span>
                        )}
                        {cell?.filename && cell.filename !== deliverable.requiredFilename && (
                          <p className="mt-1 font-mono text-caption text-muted-foreground">
                            {cell.filename}
                          </p>
                        )}
                        {/* Ngay trong ô, không giấu sau "Xem bài nộp" - spec
                            §9.2: con số giảng viên cần là "thiếu cái gì", và
                            giấu nó sau một cú bấm làm chậm đúng việc họ đang
                            làm. `whitespace-normal` cục bộ vì "Thiếu: ..." có
                            thể dài hơn một dòng, khác với dòng trạng thái phía
                            trên vốn luôn ngắn. */}
                        {archiveCheck && (
                          <p className={cn('mt-1 whitespace-normal text-caption', archiveCheck.tone)}>
                            {archiveCheck.text}
                          </p>
                        )}
                      </TableCell>
                    );
                  })}
                  <TableCell className="whitespace-nowrap">
                    <Button
                      id={viewButtonDomId(student.studentMssv)}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenStudent(student.studentMssv)}
                      disabled={!deliverables.some((deliverable) => {
                        const cell = student.byDeliverable[deliverable.id];
                        return Boolean(cell?.downloadUrl);
                      })}
                    >
                      Xem bài nộp
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      <Dialog
        open={selectedStudent !== null}
        onOpenChange={(open) => {
          if (open) return;
          closingStudentMssvRef.current = selectedStudentMssv;
          setSelectedStudentMssv(null);
        }}
      >
        <DialogContent
          className="sm:max-w-2xl"
          onCloseAutoFocus={(event) => {
            const closing = closingStudentMssvRef.current;
            if (!closing) return;
            // Chặn Radix trả focus về mặc định của nó (<body>, vì không có
            // trigger thật) rồi tự trả focus về đúng dòng.
            event.preventDefault();
            returnFocusToRow(closing);
            // Reset sau khi dùng: ref này chỉ được gán trong onOpenChange,
            // nhưng onCloseAutoFocus lại chạy khi DialogContent unmount -
            // hai thời điểm đó có thể tách rời nhau. Nếu một cập nhật
            // socket trên trang lobby xoá SV đang mở dialog khỏi `students`
            // giữa chừng, dialog đóng lại mà KHÔNG qua onOpenChange, và nếu
            // không reset thì lần đóng kế tiếp sẽ đọc lại MSSV cũ này, focus
            // nhầm dòng.
            closingStudentMssvRef.current = null;
          }}
        >
          <DialogHeader>
            <DialogTitle>Xem bài nộp</DialogTitle>
            <DialogDescription>
              {selectedStudent ? (
                <>
                  {selectedStudent.fullName} · {selectedStudent.studentMssv}
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          {selectedStudent && (
            <div className="space-y-3">
              {deliverables.map((deliverable) => {
                const cell = selectedStudent.byDeliverable[deliverable.id];
                const state: DeliverableState = cell?.state ?? 'pending';
                const presentation = STATE_PRESENTATION[state];
                const time = formatSubmissionTime(cell?.submittedAt);
                const fileSize = formatFileSize(cell?.fileSize);
                // Only shown once a file actually exists to describe - a
                // format label on a deliverable nobody submitted yet would
                // read as "there's a DOCX here" when there is nothing.
                const fileName = cell?.filename || deliverable.requiredFilename;
                const displayFileName =
                  cell?.filename || formatDeliverableColumnLabel(deliverable.requiredFilename);
                const fileFormat = cell?.downloadUrl ? formatFileExtension(fileName) : null;
                const archiveCheck = cell ? describeArchiveCheck(cell) : null;

                return (
                  <div
                    key={deliverable.id}
                    className="flex flex-col gap-3 rounded-lg border border-border bg-surface-2/40 p-4 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="space-y-1">
                      <p className="font-medium text-foreground" title={fileName}>
                        {displayFileName}
                      </p>
                      <p className={cn('inline-flex items-center gap-2 text-sm', presentation.text)}>
                        <span
                          className={cn('h-2 w-2 shrink-0 rounded-full', presentation.dot)}
                          aria-hidden="true"
                        />
                        <span aria-hidden="true">{presentation.symbol}</span>
                        {presentation.label}
                      </p>
                      {time && <p className="text-caption text-muted-foreground">Nộp lúc {time}</p>}
                      {fileSize && (
                        <p className="text-caption text-muted-foreground">Kích thước: {fileSize}</p>
                      )}
                      {fileFormat && (
                        <p className="text-caption text-muted-foreground">Định dạng: {fileFormat}</p>
                      )}
                      {archiveCheck && (
                        <p className={cn('text-caption', archiveCheck.tone)}>{archiveCheck.text}</p>
                      )}
                    </div>

                    {cell?.downloadUrl ? (
                      <Button asChild variant="outline" size="sm">
                        {/* download's real fix is the API's
                            Content-Disposition header (cross-origin, so this
                            attribute alone is browser-ignored) - set anyway
                            as the honest hint for same-origin/future cases,
                            and so this line doesn't quietly claim the file
                            has no name of its own. */}
                        <a
                          href={cell.downloadUrl}
                          target="_blank"
                          rel="noreferrer"
                          download={fileName}
                        >
                          Mở file
                        </a>
                      </Button>
                    ) : (
                      <span className="text-caption text-muted-foreground">
                        Chưa có file để mở
                      </span>
                    )}
                  </div>
                );
              })}

              {(() => {
                const grade = gradingByMssv?.[selectedStudent.studentMssv];
                if (!grade) return null;
                return (
                  <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface-2/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <p className="font-medium text-foreground">
                        Điểm AI: {grade.score ?? '-'}
                      </p>
                      <p className="text-caption text-muted-foreground">
                        Chưa có điểm
                      </p>
                    </div>
                    {/* Disabled kèm lý do nhìn thấy được, theo quy ước sẵn có
                        của codebase (placeholder-page.tsx, StatCard.hint) -
                        một nút trông sống mà bấm không ra gì là cách nhanh
                        nhất dạy giảng viên rằng app hỏng. Spec §5.4. */}
                    <Button type="button" variant="outline" size="sm" disabled>
                      Chấm lại
                    </Button>
                  </div>
                );
              })()}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {enableInlinePreview && (
        <SubmissionPreviewModal
          open={activePreviewIndex >= 0}
          onOpenChange={(open) => {
            if (open) return;
            closingStudentMssvRef.current =
              activePreviewIndex >= 0 ? (previewItems[activePreviewIndex]?.studentMssv ?? null) : null;
            setActivePreviewId(null);
          }}
          items={previewItems}
          activeIndex={Math.max(0, activePreviewIndex)}
          onActiveIndexChange={(nextIdx) => {
            const target = previewItems[nextIdx];
            setActivePreviewId(target ? target.id : null);
          }}
          onCloseAutoFocus={(event) => {
            const closing = closingStudentMssvRef.current;
            closingStudentMssvRef.current = null;
            if (!closing) return;
            const btn = document.getElementById(viewButtonDomId(closing));
            if (!btn) return;
            event.preventDefault();
            btn.focus();
          }}
          fetchBlob={fetchPreviewBlob}
        />
      )}
    </>
  );
}
