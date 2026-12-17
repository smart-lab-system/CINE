import { useState, type FormEvent } from 'react';
import { AppButton, Field, Spinner, StatusLine } from '../ui';

const MSSV_MAX = 20;
const CODE_LENGTH = 6;
const NON_ALPHANUMERIC = /[^A-Za-z0-9]/g;

function sanitizeMssv(raw: string): string {
  return raw.replace(NON_ALPHANUMERIC, '').slice(0, MSSV_MAX);
}

function sanitizeCode(raw: string): string {
  return raw.replace(NON_ALPHANUMERIC, '').toUpperCase().slice(0, CODE_LENGTH);
}

/**
 * Máy SV: nhập MSSV và mã phiên ngay khi mở app.
 * Node vẫn tự tìm Hub trên LAN để nhận lệnh quét extension.
 */
export function WaitForHubView() {
  const [mssv, setMssv] = useState('');
  const [sessionCode, setSessionCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const cleanedMssv = sanitizeMssv(mssv);
    const cleanedCode = sanitizeCode(sessionCode);
    if (cleanedMssv.length < 4) {
      setError('Nhập MSSV hợp lệ (4-20 ký tự chữ/số).');
      return;
    }
    if (cleanedCode.length !== CODE_LENGTH) {
      setError('Mã phiên gồm đúng 6 ký tự chữ/số.');
      return;
    }
    setBusy(true);
    setError(null);
    const result = await window.agent.mgmtJoinExam({
      mssv: cleanedMssv,
      sessionCode: cleanedCode,
    });
    if (!result.ok) {
      setBusy(false);
      setError(result.error ?? 'Không vào được phiên thi.');
      return;
    }
    // Giữ spinner - App.tsx chuyển JoinScreen / ConfirmedBadge khi joinPhase đổi.
  };

  if (busy) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-5">
        <Spinner />
        <p className="text-small font-semibold">Đang xác nhận MSSV và vào phiên thi…</p>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="flex h-full items-center justify-center px-8 py-10"
    >
      <div className="flex w-full max-w-sm flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h1 className="text-h2 font-bold">Vào phòng thi</h1>
          <p className="text-small text-muted-foreground">
            Nhập MSSV và mã phiên giảng viên đã phát.
          </p>
        </div>
        <Field
          label="MSSV"
          value={mssv}
          onChange={(e) => setMssv(sanitizeMssv(e.target.value))}
          autoComplete="off"
          autoFocus
          required
        />
        <Field
          label="Mã phiên thi"
          value={sessionCode}
          onChange={(e) => setSessionCode(sanitizeCode(e.target.value))}
          placeholder="VD: Q7X4KD"
          hint="Đúng 6 ký tự, tự viết hoa."
          autoComplete="off"
          required
        />
        {error && <StatusLine tone="danger">{error}</StatusLine>}
        <AppButton type="submit" disabled={mssv.length < 4 || sessionCode.length < CODE_LENGTH}>
          Vào phiên thi
        </AppButton>
      </div>
    </form>
  );
}
