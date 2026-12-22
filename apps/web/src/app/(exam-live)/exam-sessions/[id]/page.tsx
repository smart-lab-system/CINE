'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Copy, DoorOpen } from 'lucide-react';
import { toast } from 'sonner';
import { socket } from '@/lib/socket';
import { createSubscriptionRecovery } from '@/lib/socket-recovery';
import { refreshSession } from '@/lib/api-client';
import type { PendingAccessRequest } from '@/lib/access-request';
import {
  useAttendance,
  useConfirmAttendance,
  useConfirmSessionEnd,
  useExamSessionDetail,
  useFinalizeExamSession,
  useOpenSession,
  useRecollect,
  useRefreshAfterAccessApproval,
  useRemoveSessionRosterStudent,
  useSubmissions,
} from '@/hooks/useExamSession';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  EXAM_SESSION_STATUS_BADGE_CLASS,
  EXAM_TYPE_LABELS,
  getDisplaySessionStatus,
} from '@/lib/exam-session-display';
import { getSessionPhase } from '@/lib/submission-attention';
import { useStatusClock } from '@/lib/use-status-clock';
import {
  buildLobbyRosterRows,
  countInvalidStudents,
  type LobbyRosterFilter,
} from '@/lib/lobby-roster';
import {
  buildSubmissionRows,
  countFullySubmitted,
  countRecollectTargets,
  countStudentsSubmittingAfter,
  type DeliverableState,
} from '@/lib/submission-rows';
import { AccessRequestPanel } from './_components/AccessRequestPanel';
import { CollectionPhaseActions } from './_components/CollectionPhaseActions';
import { ExamMaterialsCard } from './_components/ExamMaterialsCard';
import { FinalizeSessionButton } from './_components/FinalizeSessionButton';
import { LobbyDashboard } from './_components/LobbyDashboard';
import { LobbyRosterTable } from './_components/LobbyRosterTable';
import { SessionViolationsPanel } from './_components/SessionViolationsPanel';

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Server -> Client payloads, per the WebSocket Event Contract
// (apps/api/src/exam-session/exam-session.gateway.ts and
// apps/api/src/submission/submission.gateway.ts). Kept local to this page
// rather than in `lib/socket.ts` - this page is the only consumer.
/**
 * Both of these now only say "the room changed" - the room itself is read
 * back from the attendance log, which is the only copy that survives a
 * refresh. Their fields are still part of the wire contract; this page
 * simply no longer keeps its own tally from them.
 */
type RoomChangedPayload = unknown;

interface LobbySubmissionStatusPayload {
  studentId: string;
  requiredDeliverableId: string;
  status: 'collected' | 'invalid';
  submittedAt: string;
}

type TeacherSubscribeErrorCode = 'UNAUTHORIZED' | 'SESSION_NOT_FOUND' | 'FORBIDDEN';

interface TeacherSubscribeErrorPayload {
  code: TeacherSubscribeErrorCode;
  message: string;
}

// Vietnamese copy per error code - added to the contract after Task 3
// found `teacher:subscribe` had no failure path (see the gateway's
// `emitSubscribeError`). Falls back to the server's own `message` for any
// code this map doesn't recognize, so a future 4th code still renders
// something instead of `undefined`.
const SUBSCRIBE_ERROR_MESSAGES: Record<TeacherSubscribeErrorCode, string> = {
  UNAUTHORIZED: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.',
  SESSION_NOT_FOUND: 'Không tìm thấy phiên thi này.',
  FORBIDDEN: 'Bạn không phải là chủ của phiên thi này.',
};

/** Live submission updates, keyed `${studentMssv}:${requiredDeliverableId}`. */
type LiveSubmissionMap = Record<string, { state: DeliverableState; submittedAt: string }>;

/**
 * The projector-facing lobby. Deliberately outside the admin/teacher app
 * shell (its own route group, no sidebar) and deliberately outside
 * PageTransition: this screen is watched live while an exam starts, so
 * rows appear the instant the server says so. Nothing here staggers,
 * fades, or animates on update - see the design spec's "do not animate"
 * list. The only motion is the standing "live" pulse, which reports that
 * the socket is open rather than reacting to any particular event.
 */
export default function ExamSessionLobbyPage() {
  const params = useParams<{ id: string }>();
  const examSessionId = params.id;

  // Read-only metadata (name/start/end/status) via REST - separate from
  // the live roster below, which only ever comes from the WebSocket.
  // `agent:join` already independently re-derives the real time window
  // server-side (ExamSessionGateway - a stale/forever-'active' status
  // column can never let a late agent actually join), but this page had
  // no way to tell the *teacher* the session was over, so a lobby for an
  // exam that ended yesterday looked identical to a live one waiting for
  // students - reported directly against the live app.
  const sessionDetail = useExamSessionDetail(examSessionId);
  // Pulled out so the socket effect can depend on a stable reference -
  // TanStack keeps `refetch` stable per query, unlike the result object.
  const refetchSession = sessionDetail.refetch;
  const statusNow = useStatusClock(
    sessionDetail.data
      ? [{ status: sessionDetail.data.status, startTime: sessionDetail.data.startTime }]
      : [],
  );
  const displayStatus = sessionDetail.data
    ? getDisplaySessionStatus(
        sessionDetail.data.status,
        sessionDetail.data.startTime,
        sessionDetail.data.endTime,
        statusNow,
      )
    : null;

  // What was already collected before this page opened. The socket only
  // reports what happens while it is open, so without this a refresh
  // mid-exam would show an empty table with every file already in storage.
  const submissions = useSubmissions(examSessionId);
  const finalize = useFinalizeExamSession(examSessionId);
  const confirmEnd = useConfirmSessionEnd(examSessionId);
  const recollect = useRecollect(examSessionId);

  const attendance = useAttendance(examSessionId);
  const confirmAttendance = useConfirmAttendance(examSessionId);
  const openSession = useOpenSession(examSessionId);
  const removeManualRoster = useRemoveSessionRosterStudent(examSessionId);
  const refetchAttendance = attendance.refetch;
  const refreshAfterAccessApproval = useRefreshAfterAccessApproval(examSessionId);

  const [liveSubmissions, setLiveSubmissions] = useState<LiveSubmissionMap>({});
  const [rosterFilter, setRosterFilter] = useState<LobbyRosterFilter>('all');
  const [subscribeError, setSubscribeError] = useState<TeacherSubscribeErrorPayload | null>(
    null,
  );
  // Students outside the class roster asking to be let in (Security rule
  // 1's human override). Kept in page state, not the query cache - same
  // reasoning as liveSubmissions: this only ever grows/shrinks from
  // socket events and a resolve action, never from a refetch.
  const [pendingAccessRequests, setPendingAccessRequests] = useState<PendingAccessRequest[]>([]);
  // Gates both the state update and the toast in handleAccessRequest below
  // on the exact same check - a ref, not state, because it's read-and-
  // written synchronously inside a socket callback and never needs to
  // trigger a render on its own.
  const knownAccessRequestIds = useRef<Set<string>>(new Set());
  /**
   * A room of forty agents joins in a burst, and each join is one event. A
   * refetch per event would be forty requests for one answer, so they
   * collapse into one trailing read.
   */
  const refetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleAttendanceRefetch = useCallback(() => {
    if (refetchTimer.current) {
      clearTimeout(refetchTimer.current);
    }
    refetchTimer.current = setTimeout(() => void refetchAttendance(), 600);
  }, [refetchAttendance]);

  useEffect(
    () => () => {
      if (refetchTimer.current) {
        clearTimeout(refetchTimer.current);
      }
    },
    [],
  );

  useEffect(() => {
    if (!examSessionId) {
      return;
    }

    // Reset error state on a fresh subscribe attempt - otherwise
    // navigating from a bad session id straight to a valid one would keep
    // showing the previous error forever (subscribing successfully never
    // emits any "ok" event to clear it).
    setSubscribeError(null);
    setLiveSubmissions({});
    setPendingAccessRequests([]);

    // Created per mount, and capped at one attempt for its whole life - see
    // createSubscriptionRecovery for why that cap is the loop guard rather
    // than mere caution.
    const recovery = createSubscriptionRecovery({
      refresh: refreshSession,
      reconnect: () => {
        // Disconnect first, on purpose. socket.connect() on an already-open
        // socket is a no-op, and the open one is precisely the connection
        // holding the stale handshake cookie that caused this.
        socket.disconnect();
        socket.connect();
      },
    });

    // `teacher:subscribe` only joins a socket.io room - there is no
    // `teacher:unsubscribe` in the contract. Re-emitting on every
    // `connect` (not just the first) is required, not optional: if this
    // connection ever drops and socket.io-client's built-in reconnection
    // reconnects it, that is a brand-new server-side socket with no room
    // membership, so the subscription must be redone or this page would
    // silently stop receiving events after any network blip.
    function handleConnect() {
      // Cleared here, not just once on mount: `teacher:subscribe`'s
      // replay is the only authoritative list of what's still pending, so
      // a reconnect must rebuild from it rather than keep whatever this
      // tab happened to accumulate before the drop - a request another
      // invigilator resolved during the outage must not linger as a
      // stale row here. Clearing the dedup set alongside is what lets the
      // replayed events re-add themselves (and re-toast) instead of being
      // silently treated as "already known".
      setPendingAccessRequests([]);
      knownAccessRequestIds.current.clear();
      socket.emit('teacher:subscribe', { examSessionId });
    }

    // The event says the room changed; the server says how. Re-reading is
    // what makes a mid-exam refresh safe, and it is also the only way this
    // page can know a student is a make-up rather than a stranger - a fact
    // no socket payload carries.
    function handleRoomChanged(_payload: RoomChangedPayload) {
      scheduleAttendanceRefetch();
    }

    // Kept in its own state rather than merged into the query cache: a
    // refetch of `useSubmissions` must never wipe an event that arrived
    // since, and an event must never be clobbered by a slightly stale
    // fetch. The two are merged at render time instead (see `rows`).
    function handleSubmissionStatus(payload: LobbySubmissionStatusPayload) {
      setLiveSubmissions((prev) => ({
        ...prev,
        [`${payload.studentId}:${payload.requiredDeliverableId}`]: {
          state: payload.status,
          submittedAt: payload.submittedAt,
        },
      }));
    }

    // The session just ended (scheduled sweep, or a teacher - possibly on
    // another screen - pressing "Chốt bài ngay"). Re-read the status
    // instead of assuming it, so this page shows what the DB actually says.
    function handleExamFinalize() {
      void refetchSession();
    }

    // A student outside the roster asking to be let in - see
    // AccessRequestGateway.broadcast. Before this handler existed, this
    // event reached the browser and was simply never listened for: the
    // teacher was not told anything, ever, at any point. Two cues, not
    // one - a toast for "look now" and the panel itself (rendered below)
    // for "still here if you looked away" - because a toast alone is
    // gone in a few seconds if the teacher is looking at a different tab
    // or a projector, and a panel alone can be missed if it is below the
    // fold. Both cues gated on the SAME dedup set (cleared in
    // handleConnect above): `teacher:subscribe` replays whatever is still
    // pending on every (re)connect, and a request already known must
    // neither become a second row NOR fire a second toast - a Wi-Fi
    // hiccup with five requests already on screen must not restack five
    // more toasts for rows that never left.
    function handleAccessRequest(payload: PendingAccessRequest) {
      if (knownAccessRequestIds.current.has(payload.requestId)) {
        return;
      }
      knownAccessRequestIds.current.add(payload.requestId);
      setPendingAccessRequests((prev) => [...prev, payload]);
      toast.warning(`${payload.fullName} (MSSV ${payload.studentId}) xin vào phiên thi`, {
        description: payload.outsideRoom
          ? `Máy ${payload.outsideRoom.hostname} · Phòng ${payload.outsideRoom.roomName} - ${payload.reason}`
          : payload.reason,
        duration: 10_000,
      });
    }

    function handleAccessResolved({ requestId, approved }: { requestId: string; approved: boolean }) {
      setPendingAccessRequests((prev) => prev.filter((request) => request.requestId !== requestId));
      if (approved) refreshAfterAccessApproval();
    }

    socket.on('connect', handleConnect);
    socket.on('lobby:student_joined', handleRoomChanged);
    socket.on('agent:disconnected', handleRoomChanged);
    socket.on('lobby:submission_status', handleSubmissionStatus);
    socket.on('exam:finalize', handleExamFinalize);
    socket.on('lobby:access_request', handleAccessRequest);
    socket.on('lobby:access_request_resolved', handleAccessResolved);
    socket.on('teacher:subscribe:error', handleSubscribeError);

    // UNAUTHORIZED is the one code here that is usually recoverable, and it
    // used to be handled like the two that never are. The token behind a
    // socket is only ever checked at subscribe time, i.e. at (re)connect -
    // so this fires when a network blip reconnects a lobby that has been
    // open longer than ACCESS_TOKEN_TTL, which for a three-hour exam is
    // routine rather than exceptional. Refresh and redial before deciding
    // the session is over; show the message only once that has failed too.
    function handleSubscribeError(payload: TeacherSubscribeErrorPayload) {
      if (payload.code !== 'UNAUTHORIZED') {
        setSubscribeError(payload);
        return;
      }
      void recovery.recover().then((recovered) => {
        if (!recovered) {
          setSubscribeError(payload);
        }
      });
    }

    // The shared socket may already be connected (e.g. a fast client-side
    // navigation from one lobby straight to another) - `connect` would
    // never fire again in that case, so subscribe immediately instead of
    // waiting for an event that already happened.
    if (socket.connected) {
      handleConnect();
    } else {
      socket.connect();
    }

    return () => {
      socket.off('connect', handleConnect);
      socket.off('lobby:student_joined', handleRoomChanged);
      socket.off('agent:disconnected', handleRoomChanged);
      socket.off('lobby:submission_status', handleSubmissionStatus);
      socket.off('exam:finalize', handleExamFinalize);
      socket.off('lobby:access_request', handleAccessRequest);
      socket.off('lobby:access_request_resolved', handleAccessResolved);
      socket.off('teacher:subscribe:error', handleSubscribeError);
      // Disconnect on unmount, not just remove listeners - see
      // lib/socket.ts's comment on why this page owns the connect/
      // disconnect lifecycle (no `teacher:unsubscribe` event exists to
      // leave just this session's room otherwise).
      socket.disconnect();
    };
  }, [examSessionId, refetchSession, refreshAfterAccessApproval, scheduleAttendanceRefetch]);

  const deliverables = useMemo(
    () =>
      (sessionDetail.data?.requiredDeliverables ?? []).map((d) => ({
        id: d.id,
        requiredFilename: d.requiredFilename,
      })),
    [sessionDetail.data],
  );

  // Who joined the lobby, plus what was already collected when the page
  // opened - the same union the per-session submissions detail page builds
  // from the same two sources (see lib/submission-rows.ts). Live socket
  // events are strictly newer than this and are overlaid separately below,
  // since a REST-only page has no such third source to merge in.
  const baseRows = useMemo(
    () => buildSubmissionRows(attendance.data, submissions.data?.items),
    [attendance.data, submissions.data],
  );

  const rows = useMemo(() => {
    if (Object.keys(liveSubmissions).length === 0) {
      return baseRows;
    }
    // Cloned, not mutated in place: `baseRows` is memoized on
    // attendance/submissions alone, so writing into its row objects here
    // would leak into the next render even if only `liveSubmissions`
    // changed - corrupting the very state this memo is meant to be pure
    // over.
    const byMssv = new Map(
      baseRows.map((row) => [row.studentMssv, { ...row, byDeliverable: { ...row.byDeliverable } }]),
    );
    for (const [key, value] of Object.entries(liveSubmissions)) {
      const separator = key.indexOf(':');
      const mssv = key.slice(0, separator);
      const deliverableId = key.slice(separator + 1);
      const row = byMssv.get(mssv) ?? { studentMssv: mssv, fullName: mssv, byDeliverable: {} };
      row.byDeliverable = { ...row.byDeliverable, [deliverableId]: { ...row.byDeliverable[deliverableId], ...value } };
      byMssv.set(mssv, row);
    }
    return [...byMssv.values()].sort((a, b) => a.studentMssv.localeCompare(b.studentMssv));
  }, [baseRows, liveSubmissions]);

  const fullySubmitted = useMemo(
    () => countFullySubmitted(rows, deliverables),
    [rows, deliverables],
  );

  const notSubmitted = rows.length - fullySubmitted;

  const invalidCount = useMemo(
    () => countInvalidStudents(rows, deliverables),
    [rows, deliverables],
  );

  const lobbyRows = useMemo(
    () =>
      buildLobbyRosterRows(attendance.data, rows, {
        // Chưa có detail → coi như chưa hết giờ (Chưa kết nối, không Vắng mặt).
        endTime: sessionDetail.data?.endTime ?? '9999-12-31T23:59:59.000Z',
        status: sessionDetail.data?.status ?? 'active',
      }),
    [attendance.data, rows, sessionDetail.data],
  );

  const statusCounts = useMemo(() => {
    let presentCount = 0;
    let notJoinedCount = 0;
    let absentCount = 0;
    let makeupCount = 0;
    let sharedMachineCount = 0;
    for (const row of lobbyRows) {
      if (row.makeupFromClass) makeupCount += 1;
      if (row.sharedMachine) sharedMachineCount += 1;
      switch (row.roomStatus) {
        case 'present':
          presentCount += 1;
          break;
        case 'not_joined':
          notJoinedCount += 1;
          break;
        case 'absent':
          absentCount += 1;
          break;
        default:
          break;
      }
    }
    return { presentCount, notJoinedCount, absentCount, makeupCount, sharedMachineCount };
  }, [lobbyRows]);

  // Ai CÓ MẶT - `rows` là hợp của roster và người đã nộp, nên nó cũng
  // chứa em vắng thi, và một máy chưa từng kết nối thì không có gì để
  // thu lại.
  const attendedMssv = useMemo(
    () =>
      new Set(
        [...(attendance.data?.present ?? []), ...(attendance.data?.makeup ?? [])]
          .filter((student) => student.connected)
          .map((student) => student.mssv),
      ),
    [attendance.data],
  );

  const recollectTargets = useMemo(
    () => countRecollectTargets(rows, attendedMssv, deliverables),
    [rows, attendedMssv, deliverables],
  );

  // Khi con số trên được tính. Ghi lại ở đây chứ không đọc `Date.now()`
  // lúc render: nếu socket rớt, `rows` ngừng đổi và mốc này đứng yên -
  // đó chính là tín hiệu giảng viên cần thấy. Đọc đồng hồ lúc render sẽ
  // cho ra một mốc luôn tươi mới trên một con số đã chết.
  const [countedAt, setCountedAt] = useState<number | null>(null);
  useEffect(() => {
    setCountedAt(Date.now());
  }, [rows]);

  const canFinalize = sessionDetail.data?.status === 'active';

  const phase = sessionDetail.data
    ? getSessionPhase(sessionDetail.data, statusNow)
    : null;

  /**
   * §7.1.1b. `agent:join` từ chối mọi sinh viên khi danh sách dự thi
   * chưa được đóng băng, và không có gì trên màn hình này từng nói ra
   * điều đó: panel điểm danh dựng từ `enrollment` nên nó vẫn hiện đủ
   * tên, đúng sĩ số, 0/N có mặt - giống hệt một phòng thi mà chưa ai
   * kịp tới.
   *
   * Chỉ hỏi ở hai pha mà việc mở phiên còn có nghĩa. Với phiên đã kết
   * thúc hoặc đã huỷ thì không còn gì để mở, và một lời mời ở đó chỉ
   * làm người đọc tưởng mình bỏ sót việc.
   */
  // Spec 2026-10-18: chưa mở ≡ status scheduled.
  // Không gắn rosterFrozen: materialize/import trên hub đã ghi session_roster
  // (rosterFrozen=true) trong khi phiên vẫn scheduled - nút Mở phiên phải còn.
  const needsOpening =
    sessionDetail.data?.status === 'scheduled' || sessionDetail.data?.status === 'not_ready';
  const missedSession = sessionDetail.data?.status === 'missed';

  /**
   * Spec §7.3 - có bao nhiêu SINH VIÊN nộp bài sau khi giảng viên xác
   * nhận kết thúc.
   *
   * Chỉ khi `completedBy` khác null: phiên do lượt quét dự phòng đóng
   * thì không có ai để xưng "bạn", và phiên tạo trước 2026-09-11 có cả
   * hai cột đều null, phải đọc là "không biết" chứ không phải "chưa xác
   * nhận" (spec §9.3).
   */
  const lateAfterConfirm = useMemo(() => {
    const { completedAt, completedBy } = sessionDetail.data ?? {};
    if (!completedAt || !completedBy) {
      return 0;
    }
    return countStudentsSubmittingAfter(rows, new Date(completedAt).getTime());
  }, [rows, sessionDetail.data]);

  return (
    <main className="app-wash min-h-screen bg-background px-4 py-8 md:px-8">
      {/* Wider than the rest of the app on purpose: from `lg` up the two
          roster panels sit side by side (see below), and 4xl left each of
          them too narrow to read. */}
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
        <div className="flex flex-col gap-4">
          <Button asChild variant="ghost" size="sm" className="-ml-2 self-start">
            <Link href="/teacher/exam-sessions">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Danh sách phiên thi
            </Link>
          </Button>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex flex-col gap-1">
              <h1 className="text-h1 text-foreground">Vận hành phiên thi</h1>
              {sessionDetail.data && (
                <p className="text-body text-muted-foreground">{sessionDetail.data.name}</p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-3 self-start">
              {displayStatus && (
                <Badge
                  variant={displayStatus.variant}
                  className={`${EXAM_SESSION_STATUS_BADGE_CLASS} h-10`}
                >
                  {displayStatus.label}
                </Badge>
              )}
              {sessionDetail.data && (
                <FinalizeSessionButton
                  disabled={!canFinalize}
                  submitting={finalize.isPending}
                  error={finalize.error}
                  onConfirm={() => finalize.mutateAsync()}
                />
              )}
            </div>
          </div>
          {sessionDetail.data && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-h3">Thông tin phiên</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="grid gap-3 text-small sm:grid-cols-2">
                  <div>
                    <dt className="text-muted-foreground">Mã phiên</dt>
                    <dd>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(sessionDetail.data!.code);
                            toast.success(`Đã sao chép mã "${sessionDetail.data!.code}"`);
                          } catch {
                            toast.error('Không sao chép được - hãy đọc mã trực tiếp.');
                          }
                        }}
                        className="inline-flex items-center gap-2 rounded-md border border-border bg-surface-2 px-2.5 py-1 font-mono text-body font-semibold tracking-[0.12em] text-primary"
                        aria-label={`Sao chép mã ${sessionDetail.data.code}`}
                      >
                        {sessionDetail.data.code}
                        <Copy className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                      </button>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Môn / Lớp</dt>
                    <dd className="text-foreground">
                      {sessionDetail.data.courseName}
                      {attendance.data?.className
                        ? ` · ${attendance.data.className}`
                        : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Loại kỳ / Học kỳ</dt>
                    <dd className="text-foreground">
                      {EXAM_TYPE_LABELS[sessionDetail.data.examType] ??
                        sessionDetail.data.examType}{' '}
                      · {sessionDetail.data.semesterName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Phòng thi</dt>
                    <dd className="text-foreground">{sessionDetail.data.roomName}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-muted-foreground">Thời gian</dt>
                    <dd className="text-foreground">
                      {formatDateTime(sessionDetail.data.startTime)} →{' '}
                      {formatDateTime(sessionDetail.data.endTime)}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
          )}
        </div>

        {sessionDetail.data && (
          <CollectionPhaseActions
            status={sessionDetail.data.status}
            missingCount={recollectTargets}
            countedAt={countedAt}
            endTime={sessionDetail.data.endTime}
            recollecting={recollect.isPending}
            recollectError={recollect.error}
            onRecollect={() => recollect.mutateAsync()}
            confirming={confirmEnd.isPending}
            confirmError={confirmEnd.error}
            onConfirmEnd={() => confirmEnd.mutateAsync()}
          />
        )}

        {needsOpening && (
          <Alert variant="warning">
            <DoorOpen aria-hidden="true" />
            <AlertDescription>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-col gap-1">
                  <strong className="font-semibold">
                    Sinh viên chưa vào được - phiên thi chưa được mở.
                  </strong>
                  <span>
                    {sessionDetail.data?.status === 'not_ready'
                      ? 'Phiên chưa đủ điều kiện để tự mở. Bổ sung thiết lập trước giờ bắt đầu - đến giờ mà vẫn thiếu, phiên chuyển sang Không diễn ra. '
                      : 'Phiên đang ở trạng thái Sắp diễn ra - danh sách dự thi chưa chốt, máy chủ từ chối mọi máy sinh viên. '}
                    Bấm nút để chốt danh sách và mở cửa, hoặc quay lại{' '}
                    <Link
                      href={`/teacher/exam-sessions/${examSessionId}`}
                      className="font-semibold underline underline-offset-2"
                    >
                      Thiết lập phiên
                    </Link>
                    .
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="shrink-0 self-start sm:self-auto"
                  disabled={openSession.isPending}
                  // `mutate`, không phải `mutateAsync`: lỗi đã được hiện
                  // ngay dưới đây qua `openSession.error`, nên không có
                  // gì để nối tiếp - và một `mutateAsync` không ai bắt
                  // sẽ để lại unhandled rejection mỗi lần mở hụt.
                  onClick={() => openSession.mutate()}
                >
                  <DoorOpen className="h-4 w-4" aria-hidden="true" />
                  {openSession.isPending ? 'Đang mở…' : 'Mở phiên thi'}
                </Button>
              </div>
              {openSession.error && (
                <p className="mt-3 text-small text-danger-strong">
                  {openSession.error.message}
                </p>
              )}
            </AlertDescription>
          </Alert>
        )}

        {missedSession && (
          <Alert variant="destructive">
            <AlertDescription>
              Phiên không diễn ra - đã đến giờ bắt đầu mà vẫn không mở được. Sinh viên không
              vào được. Có thể huỷ phiên trong{' '}
              <Link
                href={`/teacher/exam-sessions/${examSessionId}`}
                className="font-semibold underline underline-offset-2"
              >
                Thiết lập phiên
              </Link>
              .
            </AlertDescription>
          </Alert>
        )}

        {/* Spec §7.3. Không chặn bài về sau khi xác nhận, nhưng phải
            NÓI - giảng viên biết con số đã đổi, thay vì không biết. */}
        {lateAfterConfirm > 0 && (
          <Alert variant="info">
            <AlertDescription>
              Có {lateAfterConfirm} sinh viên nộp bài sau khi bạn xác nhận kết thúc.
            </AlertDescription>
          </Alert>
        )}

        {phase === 'ended' && (
          <Alert variant="warning">
            <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span>
                Kỳ thi này đã kết thúc lúc {formatDateTime(sessionDetail.data!.endTime)}. Đây là
                chế độ xem lại - sinh viên không thể tham gia mới.
              </span>
              <span className="flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link href="/teacher/submissions">Bài thu</Link>
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link href={`/teacher/grading?sessionId=${examSessionId}`}>
                    Chuẩn bị chấm
                  </Link>
                </Button>
              </span>
            </AlertDescription>
          </Alert>
        )}

        {phase === 'opened' && (
          <Alert variant="info">
            <AlertDescription>
              Phiên đã mở. Giờ làm bài bắt đầu lúc {formatDateTime(sessionDetail.data!.startTime)}.
            </AlertDescription>
          </Alert>
        )}

        {(phase === 'upcoming' || phase === 'draft') && (
          <Alert variant="info">
            <AlertDescription>
              Kỳ thi này chưa bắt đầu - sẽ mở lúc {formatDateTime(sessionDetail.data!.startTime)}.
              Sinh viên chưa thể tham gia trước thời điểm đó.
            </AlertDescription>
          </Alert>
        )}

        {phase === 'cancelled' && (
          <Alert variant="warning">
            <AlertDescription>
              Phiên thi này đã bị huỷ. Sinh viên không thể tham gia.
            </AlertDescription>
          </Alert>
        )}

        {subscribeError ? (
          // A distinct, visible failure state - role="alert" + destructive
          // styling - instead of silently rendering an empty roster when
          // the subscribe actually failed (expired JWT, not the session
          // owner, or a bogus session id).
          <Card>
            <CardHeader>
              <CardTitle>Không thể mở phòng chờ</CardTitle>
            </CardHeader>
            <CardContent>
              <Alert variant="destructive">
                <AlertDescription>
                  {SUBSCRIBE_ERROR_MESSAGES[subscribeError.code] ?? subscribeError.message}
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        ) : (
          <>
            <AccessRequestPanel
              requests={pendingAccessRequests}
              onResolved={(requestId) => {
                knownAccessRequestIds.current.delete(requestId);
                setPendingAccessRequests((prev) => prev.filter((r) => r.requestId !== requestId));
              }}
            />

            {sessionDetail.data && (
              <ExamMaterialsCard
                examSessionId={examSessionId}
                releaseAt={formatDateTime(sessionDetail.data.startTime)}
                // `collecting` cũng phải chặn, không chỉ `completed`:
                // API dùng `isExamOver()` và trả 403 cho cả hai (xem
                // exam-material.service.ts). Để nút sửa hiện ra ở đây sẽ
                // mời giảng viên bấm vào một thứ chắc chắn hỏng.
                canEdit={
                  sessionDetail.data.status !== 'completed' &&
                  sessionDetail.data.status !== 'collecting'
                }
              />
            )}

            <LobbyDashboard
              rosterSize={attendance.data?.rosterSize ?? 0}
              presentCount={statusCounts.presentCount}
              notJoinedCount={statusCounts.notJoinedCount}
              absentCount={statusCounts.absentCount}
              makeupCount={statusCounts.makeupCount}
              sharedMachineCount={statusCounts.sharedMachineCount}
              fullySubmitted={fullySubmitted}
              notSubmitted={notSubmitted}
              invalidCount={invalidCount}
              confirmedAt={attendance.data?.confirmedAt ?? null}
              confirmedCount={attendance.data?.confirmedCount ?? null}
              classId={attendance.data?.classId ?? null}
            />

            <SessionViolationsPanel examSessionId={examSessionId} />

            <LobbyRosterTable
              rows={lobbyRows}
              deliverables={deliverables}
              startTime={sessionDetail.data?.startTime ?? ''}
              filter={rosterFilter}
              onFilterChange={setRosterFilter}
              canConfirm={canFinalize}
              confirming={confirmAttendance.isPending}
              confirmError={confirmAttendance.error}
              onConfirm={() => confirmAttendance.mutate()}
              confirmedAt={attendance.data?.confirmedAt ?? null}
              confirmedCount={attendance.data?.confirmedCount ?? null}
              noClass={attendance.data?.classId === null}
              discrepancy={attendance.data?.discrepancy ?? null}
              submissionsError={submissions.isError}
              isLoading={attendance.isLoading}
              attendanceError={attendance.error}
              canRemoveManual={
                !!sessionDetail.data &&
                sessionDetail.data.status !== 'completed' &&
                sessionDetail.data.status !== 'collecting' &&
                sessionDetail.data.status !== 'cancelled'
              }
              removingMssv={
                removeManualRoster.isPending
                  ? (removeManualRoster.variables ?? null)
                  : null
              }
              onRemoveManual={(mssv) => {
                removeManualRoster.mutate(mssv, {
                  onSuccess: () => toast.success(`Đã gỡ ${mssv} khỏi danh sách dự thi`),
                  onError: (e) =>
                    toast.error(e instanceof Error ? e.message : 'Gỡ sinh viên thất bại'),
                });
              }}
            />
          </>
        )}
      </div>
    </main>
  );
}
