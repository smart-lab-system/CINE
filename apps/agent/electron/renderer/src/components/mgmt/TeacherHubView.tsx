import { useEffect, useState } from 'react';
import type {
  CompareResultPayload,
  ExamAutoMonitorState,
  MachineComparison,
  RoomAggregate,
  TeacherHubState,
  VsixDownloadResult,
} from '../../../../shared/ipc';
import { AppButton, StatusLine } from '../ui';
import { ExtensionActivityPanel } from './ExtensionActivityPanel';
import { ProposeRoomDialog } from './ProposeRoomDialog';
import { VsixDownloadPanel } from './VsixDownloadPanel';

function autoMonitorPhaseLabel(phase: ExamAutoMonitorState['phase']): string {
  switch (phase) {
    case 'waiting_active':
      return 'Chờ phiên active / máy SV';
    case 'running':
      return 'Đang chạy pipeline…';
    case 'baseline_done':
      return 'Đã chạy baseline';
    case 'periodic':
      return 'Theo dõi định kỳ (10 phút)';
    case 'finalized':
      return 'Đã chạy lượt cuối (finalize)';
    default:
      return 'Tắt';
  }
}

export function TeacherHubView({
  teacherEmail,
  onLeave,
}: {
  teacherEmail: string;
  onLeave: () => void;
}) {
  const [hub, setHub] = useState<TeacherHubState | null>(null);
  const [examLabel, setExamLabel] = useState<string | null>(null);
  const [examSessionCode, setExamSessionCode] = useState<string | null>(null);
  const [courseId, setCourseId] = useState<string | null>(null);
  const [examSessionId, setExamSessionId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comparisons, setComparisons] = useState<MachineComparison[]>([]);
  const [aggregate, setAggregate] = useState<RoomAggregate | null>(null);
  const [vsix, setVsix] = useState<VsixDownloadResult | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [proposeOpen, setProposeOpen] = useState(false);
  const [autoMon, setAutoMon] = useState<ExamAutoMonitorState | null>(null);

  useEffect(() => {
    const unsub = window.agent.onHubState(setHub);
    const unsubAuto = window.agent.onExamAutoMonitorState(setAutoMon);
    void window.agent.mgmtGetHubState().then(setHub);
    void window.agent.mgmtGetExamAutoMonitorState().then(setAutoMon);
    const applyContext = (ctx: {
      examLabel: string | null;
      examSessionCode: string | null;
      courseId: string | null;
      examSessionId: string | null;
      notice: string | null;
    }): void => {
      setExamLabel(ctx.examLabel);
      setExamSessionCode(ctx.examSessionCode);
      setCourseId(ctx.courseId);
      setExamSessionId(ctx.examSessionId);
      setNotice(ctx.notice);
      if (ctx.courseId) void window.agent.mgmtSetCourseId(ctx.courseId);
    };
    void window.agent.mgmtGetContext().then(applyContext);
    const unsubCtx = window.agent.onMgmtContext(applyContext);
    return () => {
      unsub();
      unsubAuto();
      unsubCtx();
    };
  }, []);

  const run = async (label: string, fn: () => Promise<void>): Promise<void> => {
    setBusy(label);
    setError(null);
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const leave = async (): Promise<void> => {
    await window.agent.mgmtLeaveSession();
    onLeave();
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-4">
      <div>
        <h1 className="text-h2 font-bold">Teacher Hub</h1>
        <p className="text-caption text-muted-foreground">
          {teacherEmail}
          {hub ? ` · ${hub.hostname} · ${hub.localIp}` : ''}
        </p>
        {hub?.statusMessage && (
          <p className="mt-1 text-caption text-muted-foreground">{hub.statusMessage}</p>
        )}
      </div>

      {examLabel ? (
        <p className="rounded-md border border-border bg-surface px-3 py-2 text-small">
          <span className="font-semibold">Kỳ thi: </span>
          {examLabel}
          {examSessionCode ? (
            <span className="mt-0.5 block font-mono text-caption text-muted-foreground">
              Mã phiên {examSessionCode}
            </span>
          ) : null}
          {courseId ? (
            <span className="mt-0.5 block font-mono text-caption text-muted-foreground">
              courseId {courseId}
            </span>
          ) : null}
        </p>
      ) : (
        <p className="text-caption text-muted-foreground">
          Hub đang mở. Theo dõi extension tự chạy khi sinh viên vào phiên bằng MSSV và mã phiên.
        </p>
      )}

      <div className="rounded-md border border-border bg-surface px-3 py-2 text-small">
        <span className="font-semibold">Theo dõi extension</span>
        <span className="mt-0.5 block text-caption text-muted-foreground">
          Tự quét, đối chiếu và gửi máy đã có MSSV. Máy chưa có MSSV được bỏ qua.
          VSIX blocked chỉ ở lượt cuối khi phiên collecting/completed.
        </span>
        <span className="mt-1 block text-caption text-muted-foreground">
          {examSessionId
            ? autoMon
              ? `${autoMonitorPhaseLabel(autoMon.phase)}${autoMon.lastSessionStatus ? ` · status ${autoMon.lastSessionStatus}` : ''}${autoMon.lastResultSummary ? ` · ${autoMon.lastResultSummary}` : ''}${autoMon.lastError ? ` · lỗi: ${autoMon.lastError}` : ''}`
              : 'Đang chờ trạng thái theo dõi…'
            : 'Chờ sinh viên nhập MSSV và mã phiên.'}
        </span>
      </div>

      {notice && <StatusLine tone="danger">{notice}</StatusLine>}

      <div className="flex flex-col gap-1.5">
        <AppButton
          type="button"
          disabled={!!busy}
          onClick={() => void run('refresh', () => window.agent.mgmtRefreshMachines())}
        >
          Làm mới danh sách máy
        </AppButton>
        <AppButton
          type="button"
          disabled={!!busy}
          onClick={() =>
            void run('scan', async () => {
              const ids = selected.size > 0 ? [...selected] : undefined;
              await window.agent.mgmtScanExtensions(ids);
              setMessage('Đã gửi lệnh quét extension.');
              const state = await window.agent.mgmtGetHubState();
              setHub(state);
            })
          }
        >
          Quét extension VS Code
        </AppButton>
        <AppButton
          type="button"
          disabled={!!busy}
          onClick={() =>
            void run('activity', async () => {
              const ids = selected.size > 0 ? [...selected] : undefined;
              await window.agent.mgmtReadExtensionActivity(ids);
              setMessage('Đã lấy log cài / gỡ extension.');
              const state = await window.agent.mgmtGetHubState();
              setHub(state);
            })
          }
        >
          Xem log cài / gỡ extension
        </AppButton>
        <AppButton
          type="button"
          disabled={!!busy}
          onClick={() =>
            void run('compare', async () => {
              if (courseId) await window.agent.mgmtSetCourseId(courseId);
              const result: CompareResultPayload = await window.agent.mgmtCompareAllowlist();
              setComparisons(result.comparisons);
              setAggregate(null);
              setVsix(null);
              if (result.warning) setMessage(result.warning);
              else setMessage(`Đã đối chiếu ${result.comparisons.length} máy.`);
            })
          }
        >
          Đối chiếu allowlist
        </AppButton>
        <AppButton
          type="button"
          disabled={!!busy}
          onClick={() =>
            void run('vsix', async () => {
              const result = await window.agent.mgmtDownloadViolationVsix();
              setVsix(result);
              if (!result.ok) {
                setError(result.error ?? 'Tải VSIX thất bại.');
                return;
              }
              if (result.entries.length === 0) {
                setMessage('Không có extension vi phạm để tải.');
                return;
              }
              const fresh = result.entries.filter((entry) => entry.status === 'downloaded').length;
              const had = result.entries.filter((entry) => entry.status === 'already').length;
              setMessage(`Vừa tải ${fresh}, đã có ${had}.`);
            })
          }
        >
          Tải VSIX extension vi phạm
        </AppButton>
        <AppButton
          type="button"
          disabled={!!busy}
          onClick={() =>
            void run('agg', async () => {
              const agg = await window.agent.mgmtAggregateRoom();
              setAggregate(agg);
              setMessage(agg ? 'Đã tổng hợp phòng máy.' : 'Chưa có kết quả đối chiếu.');
            })
          }
        >
          Tổng hợp phòng máy
        </AppButton>
        <AppButton
          type="button"
          disabled={!!busy}
          onClick={() =>
            void run('sync', async () => {
              const result = await window.agent.mgmtSyncBackend();
              if (!result.ok) {
                setError(result.error ?? 'Đồng bộ thất bại.');
                return;
              }
              const a = result.artifact;
              if (!a) {
                setMessage('Đã ghi kết quả quét.');
                return;
              }
              const vsixLine = `VSIX: tải lên ${a.uploaded}, bỏ qua ${a.skipped}, lỗi ${a.failed}.`;
              if (a.failed > 0 && a.uploaded === 0 && a.skipped === 0) {
                setMessage(`Đã ghi kết quả quét. ${vsixLine}`);
                setError('Không tải được VSIX lên kho lưu trữ - kiểm tra mạng / Marketplace / STORAGE endpoint.');
              } else {
                setMessage(`Đã ghi kết quả quét. ${vsixLine}`);
              }
            })
          }
        >
          Đồng bộ lên hệ thống
        </AppButton>
        <AppButton
          type="button"
          disabled={!!busy}
          onClick={() => {
            setError(null);
            setProposeOpen(true);
          }}
        >
          Đề xuất thông tin phòng máy
        </AppButton>
      </div>

      <ProposeRoomDialog
        open={proposeOpen}
        onClose={() => setProposeOpen(false)}
        onSubmitted={(msg) => setMessage(msg)}
      />

      {busy && <p className="text-caption text-muted-foreground">Đang xử lý: {busy}…</p>}
      {message && <StatusLine tone="info">{message}</StatusLine>}
      {error && <StatusLine tone="danger">{error}</StatusLine>}

      <section>
        <h2 className="mb-1 text-small font-bold">Máy sinh viên ({hub?.nodes.length ?? 0})</h2>
        {(hub?.nodes.length ?? 0) === 0 ? (
          <p className="text-caption text-muted-foreground">Chưa có máy nào đăng ký.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {hub!.nodes.map((n) => (
              <li key={n.machineId} className="rounded-md border border-border px-2 py-1.5 text-caption">
                <label className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={selected.has(n.machineId)}
                    onChange={(e) => {
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(n.machineId);
                        else next.delete(n.machineId);
                        return next;
                      });
                    }}
                  />
                  <span>
                    <strong>
                      {n.studentFullName ? `${n.studentFullName} · ` : ''}
                      {n.studentMssv ?? '-'}
                    </strong>{' '}
                    · {n.hostname} · {n.localIp}
                    {n.inventory && (
                      <span className="block text-muted-foreground">
                        Đã quét: {n.inventory.length} extension
                        {n.inventoryAt ? ` (${n.inventoryAt})` : ''}
                      </span>
                    )}
                    {n.inventoryError && (
                      <span className="block text-danger-strong">{n.inventoryError}</span>
                    )}
                    {n.activityAt && !n.activityError && (
                      <span className="block text-muted-foreground">
                        Log hôm nay: {n.activityLog?.length ?? 0} sự kiện
                      </span>
                    )}
                    {n.activityError && (
                      <span className="block text-danger-strong">{n.activityError}</span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ExtensionActivityPanel machines={hub?.nodes ?? []} />

      {comparisons.length > 0 && (
        <section>
          <h2 className="mb-1 text-small font-bold">Kết quả đối chiếu</h2>
          <ul className="flex flex-col gap-2">
            {comparisons.map((c) => (
              <li key={c.machineId} className="rounded-md border border-border px-2 py-1.5 text-caption">
                <strong>{c.studentMssv || c.hostname}</strong> - {c.status}
                {c.error && <span className="block text-warning-strong">{c.error}</span>}
                {c.violationCount > 0 && (
                  <span className="block">
                    Vi phạm: {c.rows.filter((r) => r.verdict === 'blocked').map((r) => r.extensionId).join(', ')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {vsix?.ok && vsix.folder && (
        <VsixDownloadPanel folder={vsix.folder} entries={vsix.entries} />
      )}

      {aggregate && (
        <section className="rounded-md bg-surface-2 px-2 py-2 text-caption">
          <p>Máy có dữ liệu: {aggregate.machinesWithInventory}</p>
          <p>Máy có vi phạm: {aggregate.machinesWithViolations}</p>
          <p>Extension bị chặn: {aggregate.blockedExtensionIds.join(', ') || '-'}</p>
        </section>
      )}

      <AppButton type="button" variant="ghost" onClick={() => void leave()}>
        Thoát Hub / Quay lại
      </AppButton>
    </div>
  );
}
