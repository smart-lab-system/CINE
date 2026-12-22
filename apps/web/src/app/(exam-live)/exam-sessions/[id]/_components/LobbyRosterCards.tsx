'use client';

import { Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  ROOM_STATUS_LABEL,
  rosterApprovalNote,
  sharedMachineNote,
  type LobbyRosterRow,
} from '@/lib/lobby-roster';
import type { SharedMachineGroup } from '@/lib/api/attendance';
import type { DeliverableColumn, DeliverableState } from '@/lib/submission-rows';
import { cn } from '@/lib/utils';
import {
  ROOM_BADGE_VARIANT,
  STATE_PRESENTATION,
  describeArchiveCheck,
  formatDeliverableColumnLabel,
  formatSubmissionTime,
} from './deliverable-display';
import { StudentMarks } from './student-marks';

interface LobbyRosterCardsProps {
  rows: LobbyRosterRow[];
  deliverables: DeliverableColumn[];
  startTime: string;
  showRemoveColumn: boolean;
  removingMssv: string | null;
  onRemoveManual?: (mssv: string) => void;
  viewButtonDomId: (mssv: string) => string;
  onSelectStudent: (mssv: string) => void;
  onSelectSharedMachine: (group: SharedMachineGroup) => void;
}

/**
 * Danh sách thẻ sinh viên cho màn vận hành phòng thi ở viewport hẹp (< 820px),
 * thay cho bảng gộp nhiều cột để không cắt mất trạng thái phòng và bài nộp trên 390px.
 */
export function LobbyRosterCards({
  rows,
  deliverables,
  startTime,
  showRemoveColumn,
  removingMssv,
  onRemoveManual,
  viewButtonDomId,
  onSelectStudent,
  onSelectSharedMachine,
}: LobbyRosterCardsProps) {
  return (
    <ul role="list" className="flex flex-col gap-3 p-3">
      {rows.map((row) => {
        const hasAnyDownload = deliverables.some((deliverable) =>
          Boolean(row.byDeliverable[deliverable.id]?.downloadUrl),
        );
        const canRemoveRow = showRemoveColumn && row.rosterSource === 'manual' && Boolean(onRemoveManual);
        const supplementaryNote = rosterApprovalNote(row);
        const machineNote = sharedMachineNote(row);

        return (
          <li
            key={row.studentMssv}
            className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold leading-snug text-foreground">{row.fullName}</p>
                <p className="font-mono text-caption text-muted-foreground">{row.studentMssv}</p>
              </div>
              <Badge variant={ROOM_BADGE_VARIANT[row.roomStatus]} className="shrink-0">
                {ROOM_STATUS_LABEL[row.roomStatus]}
              </Badge>
            </div>

            {(row.attendanceStudent || row.makeupFromClass || row.outsideRoomApproval || supplementaryNote || machineNote) && (
              <div className="flex flex-col gap-1.5 text-caption">
                {row.attendanceStudent && (
                  <StudentMarks student={row.attendanceStudent} startTime={startTime} />
                )}
                {(row.makeupFromClass || row.outsideRoomApproval || supplementaryNote || machineNote) && (
                  <div className="flex flex-wrap gap-1.5">
                    {row.makeupFromClass && (
                      <Badge variant="info" className="w-fit">
                        Lớp gốc: {row.makeupFromClass}
                      </Badge>
                    )}
                    {row.outsideRoomApproval && (
                      <Badge variant="warning" className="w-fit whitespace-normal">
                        Đã duyệt thi ngoài phòng: {row.outsideRoomApproval.hostname} · {row.outsideRoomApproval.roomName}
                      </Badge>
                    )}
                    {supplementaryNote && (
                      <Badge variant="outline" className="w-fit whitespace-normal">
                        {supplementaryNote}
                      </Badge>
                    )}
                    {machineNote && row.sharedMachine && (
                      <button
                        type="button"
                        className="w-fit text-left"
                        onClick={() => onSelectSharedMachine(row.sharedMachine!)}
                      >
                        <Badge variant="destructive" className="w-fit whitespace-normal">
                          {machineNote}
                        </Badge>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {deliverables.length > 0 && (
              <div className="flex flex-col gap-2 border-t border-border/60 pt-2.5">
                {deliverables.map((deliverable) => {
                  const cell = row.byDeliverable[deliverable.id];
                  const state: DeliverableState = cell?.state ?? 'pending';
                  const presentation = STATE_PRESENTATION[state];
                  const time = formatSubmissionTime(cell?.submittedAt);
                  const archiveCheck = cell ? describeArchiveCheck(cell) : null;
                  const label = formatDeliverableColumnLabel(deliverable.requiredFilename);

                  return (
                    <div key={deliverable.id} className="flex flex-col gap-1 text-small">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className="font-medium text-muted-foreground"
                          title={deliverable.requiredFilename}
                        >
                          {label}
                        </span>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1.5 font-medium',
                            presentation.text,
                          )}
                        >
                          <span
                            className={cn('h-2 w-2 shrink-0 rounded-full', presentation.dot)}
                            aria-hidden="true"
                          />
                          <span aria-hidden="true">{presentation.symbol}</span>
                          {presentation.label}
                          {time && (
                            <span className="ml-1 tabular-nums text-caption font-normal text-muted-foreground">
                              {time}
                            </span>
                          )}
                        </span>
                      </div>
                      {cell?.filename && cell.filename !== deliverable.requiredFilename && (
                        <p className="break-all font-mono text-caption text-muted-foreground">
                          {cell.filename}
                        </p>
                      )}
                      {archiveCheck && (
                        <p className={cn('text-caption', archiveCheck.tone)}>{archiveCheck.text}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {(deliverables.length > 0 || canRemoveRow) && (
              <div className="flex items-center gap-2 pt-1">
                {deliverables.length > 0 && (
                  <Button
                    id={viewButtonDomId(row.studentMssv)}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-10 flex-1"
                    onClick={() => onSelectStudent(row.studentMssv)}
                    disabled={!hasAnyDownload}
                  >
                    Xem bài nộp
                  </Button>
                )}
                {canRemoveRow && onRemoveManual && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-10 shrink-0 text-danger-strong hover:text-danger-strong"
                    aria-label={`Gỡ ${row.studentMssv} khỏi danh sách dự thi`}
                    loading={removingMssv === row.studentMssv}
                    onClick={() => {
                      if (
                        !confirm(
                          `Gỡ ${row.fullName} (${row.studentMssv}) khỏi danh sách dự thi? Chỉ gỡ được SV thêm tay chưa nộp bài.`,
                        )
                      ) {
                        return;
                      }
                      onRemoveManual(row.studentMssv);
                    }}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Gỡ
                  </Button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
