'use client';

import { useId, useState } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { AutoTextarea } from '@/components/ui/auto-textarea';
import { Button } from '@/components/ui/button';
import { useResolveCases } from '@/hooks/useTestBundleDetail';
import type { ResolveCaseInput, TestBundleCase } from '@/lib/api/test-bundle';

/** Trần chữ tự nhập của máy chủ (`MAX_TYPED_OUTPUT_CHARS`): một output dài hơn bị cắt ở stdout của máy chạy bài, nên không thể là output thật. */
const MAX_TYPED_OUTPUT_CHARS = 65_535;

type Choice = ResolveCaseInput['choice'];
interface Picked {
  choice: Choice;
  typed: string;
}

const OPTIONS: { choice: Choice; label: string }[] = [
  { choice: 'main', label: 'Giữ đáp án chính' },
  { choice: 'check', label: 'Giữ đáp án kiểm' },
  { choice: 'typed', label: 'Tự nhập' },
  { choice: 'drop', label: 'Bỏ ca' },
];

/**
 * Xác nhận các ca CHỜ của một phiên bản gói (đợt 2). Một ca chờ là ca mà đáp án chính (đã chạy ra output mong đợi) và đáp án kiểm (viết độc
 * lập, chạy riêng) cho output KHÁC nhau: hệ thống không tự biết bên nào đúng và ca đó chưa được chấm. Giảng viên chọn cho TỪNG ca, rồi gửi
 * cả lô một lần: gói là append-only nên việc xác nhận tạo MỘT phiên bản mới, không sửa phiên bản này.
 *
 * Nút Xác nhận chỉ mở khi mọi ca đã chọn (và ô "Tự nhập" không rỗng): một lô thiếu ca sẽ bị máy chủ từ chối, và gửi nửa chừng không có nghĩa gì.
 * Sau khi gửi thành công biểu mẫu biến mất khỏi phiên bản này: gửi lần hai sẽ tạo thêm một phiên bản giống hệt.
 */
export function ResolveCasesPanel({ examSessionId, bundleId, cases }: { examSessionId: string; bundleId: string; cases: TestBundleCase[] }) {
  const resolve = useResolveCases(examSessionId);
  const [picked, setPicked] = useState<Record<string, Picked>>({});
  const uid = useId();

  const pending = cases.filter((c) => c.crossCheck === 'pending');
  if (pending.length === 0) return null;

  if (resolve.isSuccess) {
    const result = resolve.data;
    return (
      <Alert variant="success" role="status">
        <AlertDescription className="flex flex-col gap-1">
          <span>Đã tạo phiên bản {result.version} với các ca đã xác nhận (phiên bản này giữ nguyên). Phiên bản mới chưa duyệt.</span>
          {result.trustChanged && (
            <span>
              Đáp án mẫu của hệ thống đã bị bác ở bước này: độ tin cậy của nó hạ về chưa kiểm chứng, nên bài của phiên về giảng viên cho tới khi bạn đưa
              đáp án mới (tải đáp án của bạn hoặc sinh lại).
            </span>
          )}
          {!result.trustChanged && result.note && <span>{result.note}</span>}
        </AlertDescription>
      </Alert>
    );
  }

  const complete = pending.every((c) => {
    const p = picked[c.caseKey];
    return p !== undefined && (p.choice !== 'typed' || p.typed.trim() !== '');
  });

  const choose = (caseKey: string, choice: Choice) => setPicked((all) => ({ ...all, [caseKey]: { choice, typed: all[caseKey]?.typed ?? '' } }));
  const type = (caseKey: string, typed: string) => setPicked((all) => ({ ...all, [caseKey]: { choice: 'typed', typed } }));

  function submit() {
    if (!complete || resolve.isPending) return;
    const resolutions: ResolveCaseInput[] = pending.map((c) => {
      const p = picked[c.caseKey]!;
      return p.choice === 'typed' ? { caseKey: c.caseKey, choice: 'typed', output: p.typed } : { caseKey: c.caseKey, choice: p.choice };
    });
    resolve.mutate({ bundleId, resolutions });
  }

  return (
    <section aria-label="Ca chờ xác nhận" className="flex flex-col gap-3 rounded-lg border border-warning/50 bg-warning/5 p-3">
      <div className="flex flex-col gap-1">
        <p className="text-small font-semibold">{pending.length} ca chờ xác nhận</p>
        <p className="text-caption text-muted-foreground">
          Ở các ca dưới đây đáp án chính và đáp án kiểm (viết độc lập) cho output khác nhau. Chọn output đúng với đề cho từng ca; ca chưa chọn thì chưa
          được chấm và gói chưa duyệt được.
        </p>
        <p className="text-caption text-muted-foreground">
          Chọn đáp án kiểm, hay tự nhập chữ khác đáp án chính, nghĩa là đáp án mẫu của hệ thống sai ở ca đó: đáp án mẫu sẽ bị đánh dấu chưa kiểm chứng.
        </p>
      </div>

      <ul className="flex flex-col gap-3">
        {pending.map((c) => {
          const p = picked[c.caseKey];
          const name = `${uid}-${c.caseKey}`;
          return (
            <li key={c.caseKey}>
              <fieldset className="flex flex-col gap-2 rounded-md border border-border bg-surface p-3">
                <legend className="px-1 text-small font-semibold">
                  Ca {c.caseKey} <span className="font-normal text-muted-foreground">· nhóm {c.group}</span>
                </legend>

                <div className="flex flex-col gap-1">
                  <p className="text-caption text-muted-foreground">Input</p>
                  <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-md bg-surface-2 p-2 font-mono text-caption">{c.input}</pre>
                </div>

                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="text-caption font-medium">Đáp án chính</p>
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-md bg-surface-2 p-2 font-mono text-caption">{c.expectedOutput}</pre>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <p className="text-caption font-medium">Đáp án kiểm</p>
                    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-md bg-surface-2 p-2 font-mono text-caption">{c.checkOutput}</pre>
                  </div>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {OPTIONS.map((option) => (
                    <label key={option.choice} className="flex min-h-10 cursor-pointer items-center gap-2 text-small">
                      <input
                        type="radio"
                        name={name}
                        className="h-4 w-4 accent-accent"
                        checked={p?.choice === option.choice}
                        onChange={() => choose(c.caseKey, option.choice)}
                      />
                      {option.label}
                    </label>
                  ))}
                </div>

                {p?.choice === 'typed' && (
                  <AutoTextarea
                    rows={2}
                    className="font-mono"
                    aria-label={`Output đúng của ca ${c.caseKey}`}
                    maxLength={MAX_TYPED_OUTPUT_CHARS}
                    value={p.typed}
                    onChange={(e) => type(c.caseKey, e.target.value)}
                  />
                )}
              </fieldset>
            </li>
          );
        })}
      </ul>

      {resolve.isError && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{resolve.error.message}</AlertDescription>
        </Alert>
      )}

      <div>
        <Button type="button" disabled={!complete} loading={resolve.isPending} onClick={submit}>
          Xác nhận {pending.length} ca
        </Button>
      </div>
    </section>
  );
}
