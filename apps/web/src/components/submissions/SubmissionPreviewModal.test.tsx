import { useState } from 'react';
import JSZip from 'jszip';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SubmissionPreviewModal, type SubmissionPreviewItem } from './SubmissionPreviewModal';
import { MAX_TEXT_PREVIEW_BYTES } from './submission-preview-utils';

const mockConvertToHtml = vi.hoisted(() => vi.fn());
vi.mock('mammoth', () => ({
  default: { convertToHtml: mockConvertToHtml },
  convertToHtml: mockConvertToHtml,
}));

const mockGetSubmissionBrowse = vi.hoisted(() => vi.fn());
const mockGetSubmissionBrowseFile = vi.hoisted(() => vi.fn());
const mockRequestSubmissionExtract = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/submission-browse', () => ({
  getSubmissionBrowse: mockGetSubmissionBrowse,
  getSubmissionBrowseFile: mockGetSubmissionBrowseFile,
  requestSubmissionExtract: mockRequestSubmissionExtract,
}));

describe('SubmissionPreviewModal', () => {
  let createObjectUrlSpy: ReturnType<typeof vi.fn>;
  let revokeObjectUrlSpy: ReturnType<typeof vi.fn>;
  let blobCounter = 0;

  beforeEach(() => {
    vi.clearAllMocks();
    blobCounter = 0;
    createObjectUrlSpy = vi.fn(() => `blob:mock-${++blobCounter}`);
    revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectUrlSpy,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectUrlSpy,
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // T1-VIEW-02: Giải nén .zip thật, ẩn __MACOSX, đánh dấu ✓ / ✕, bấm tệp xem code
  it('T1-VIEW-02: renders a real .zip tree, filters __MACOSX, marks required/missing, and previews selected file', async () => {
    const zip = new JSZip();
    zip.file('src/main.cpp', 'int main() {\n  return 42;\n}\n');
    zip.file('src/helper.h', '#pragma once\nint add(int a, int b);\n');
    zip.file('__MACOSX/._main.cpp', 'junk');
    const zipBlob = await zip.generateAsync({ type: 'blob' });

    const item: SubmissionPreviewItem = {
      id: 'sub-1',
      studentMssv: 'HS2410018',
      studentName: 'Nguyễn Ngọc Bình',
      fileName: 'HS2410018.zip',
      fileSizeBytes: zipBlob.size,
      requiredEntries: ['src/main.cpp', 'README.txt'],
      downloadUrl: 'https://example.test/HS2410018.zip',
    };

    render(
      <SubmissionPreviewModal
        open
        onOpenChange={vi.fn()}
        items={[item]}
        activeIndex={0}
        fetchBlob={async () => zipBlob}
      />,
    );

    expect(await screen.findByText('Cấu trúc gói nộp')).toBeInTheDocument();
    expect(screen.getByText('Thiếu tệp bắt buộc:')).toBeInTheDocument();
    expect(screen.getByText('README.txt')).toBeInTheDocument();
    expect(screen.queryByText('__MACOSX')).not.toBeInTheDocument();

    // Bấm chọn main.cpp
    fireEvent.click(screen.getByRole('button', { name: /main\.cpp/ }));
    expect(await screen.findByText(/return 42;/)).toBeInTheDocument();
  });

  // T1-VIEW-04: Xem mã nguồn, tìm chữ highlight, Wrap, A+/A-, Copy fallback không có clipboard
  it('T1-VIEW-04: previews source code with line numbers, search highlight, wrap, font size, and safe copy', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
    });
    const execSpy = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', {
      value: execSpy,
      configurable: true,
    });

    const codeBlob = new Blob(['def solve(n):\n    total = n * 2\n    return total\n'], {
      type: 'text/plain',
    });
    const item: SubmissionPreviewItem = {
      id: 'sub-code',
      studentMssv: 'HS2410019',
      studentName: 'Vũ Ngọc Nam',
      fileName: 'solve.py',
      downloadUrl: 'https://example.test/solve.py',
    };

    render(
      <SubmissionPreviewModal
        open
        onOpenChange={vi.fn()}
        items={[item]}
        activeIndex={0}
        fetchBlob={async () => codeBlob}
      />,
    );

    expect(await screen.findByText('def solve(n):')).toBeInTheDocument();

    const searchInput = screen.getByLabelText('Tìm trong tệp');
    fireEvent.change(searchInput, { target: { value: 'total' } });
    expect(screen.getByTestId('code-match-count')).toHaveTextContent('2 dòng khớp');

    const wrapBtn = screen.getByRole('button', { name: /Wrap/ });
    expect(wrapBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(wrapBtn);
    expect(wrapBtn).toHaveAttribute('aria-pressed', 'true');

    const codeTable = screen.getByTestId('code-viewer-body').querySelector('table');
    expect(codeTable).toHaveStyle({ fontSize: '13px' });
    fireEvent.click(screen.getByLabelText('Tăng cỡ chữ'));
    expect(codeTable).toHaveStyle({ fontSize: '14px' });
    fireEvent.click(screen.getByRole('button', { name: /Sao chép/ }));

    await waitFor(() => {
      expect(execSpy).toHaveBeenCalledWith('copy');
    });
    expect(await screen.findByText('Đã chép')).toBeInTheDocument();
  });

  // T1-VIEW-05: Tệp text > 2 MB chuyển sang thẻ fallback + nút tải về máy
  it('T1-VIEW-05: shows safe fallback instead of freezing DOM when text file exceeds 2 MB', async () => {
    const item: SubmissionPreviewItem = {
      id: 'sub-big-txt',
      studentMssv: 'HS2410020',
      studentName: 'Lê Hoàng Phúc',
      fileName: 'output.log',
      fileSizeBytes: MAX_TEXT_PREVIEW_BYTES + 512_000,
      downloadUrl: 'https://example.test/output.log',
    };
    const fetchSpy = vi.fn();

    render(
      <SubmissionPreviewModal
        open
        onOpenChange={vi.fn()}
        items={[item]}
        activeIndex={0}
        fetchBlob={fetchSpy}
      />,
    );

    expect(await screen.findByText(/vượt quá giới hạn xem trước trực tiếp/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tải về máy để kiểm tra/ })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  // T1-VIEW-06: Xem .docx qua mammoth + lọc XSS tuyệt đối
  it('T1-VIEW-06: converts .docx via mammoth and strips XSS payloads before rendering', async () => {
    mockConvertToHtml.mockResolvedValue({
      value: '<h2>Câu 1</h2><script>alert("xss")</script><p onclick="evil()">Trình bày thuật toán</p>',
    });

    const docxBlob = new Blob(['fake-docx'], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const item: SubmissionPreviewItem = {
      id: 'sub-docx',
      studentMssv: 'HS2410021',
      studentName: 'Phan Hoàng Cường',
      fileName: 'HS2410021.docx',
      downloadUrl: 'https://example.test/HS2410021.docx',
    };

    render(
      <SubmissionPreviewModal
        open
        onOpenChange={vi.fn()}
        items={[item]}
        activeIndex={0}
        fetchBlob={async () => docxBlob}
      />,
    );

    const article = await screen.findByTestId('preview-docx-content');
    expect(article).toHaveTextContent('Câu 1');
    expect(article).toHaveTextContent('Trình bày thuật toán');
    expect(article.innerHTML).not.toContain('<script');
    expect(article.innerHTML).not.toContain('onclick');
  });

  // T1-VIEW-07: Xem .pdf qua Blob URL iframe & gọi URL.revokeObjectURL khi unmount
  it('T1-VIEW-07: renders .pdf in iframe with blob URL and revokes it on unmount', async () => {
    const pdfBlob = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    const item: SubmissionPreviewItem = {
      id: 'sub-pdf',
      studentMssv: 'HS2410022',
      studentName: 'Lê Minh Mai',
      fileName: 'baocao.pdf',
      downloadUrl: 'https://example.test/baocao.pdf',
    };

    const { unmount } = render(
      <SubmissionPreviewModal
        open
        onOpenChange={vi.fn()}
        items={[item]}
        activeIndex={0}
        fetchBlob={async () => pdfBlob}
      />,
    );

    const iframe = await screen.findByTestId('preview-pdf-iframe');
    expect(iframe).toHaveAttribute('src', 'blob:mock-1');

    unmount();
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-1');
  });

  // T1-VIEW-08: Xem ảnh & .svg an toàn qua <img> (0 raw <svg> vào DOM), Zoom & Xoay 90°
  it('T1-VIEW-08: renders .svg safely inside <img> with zoom/rotate controls and revokes URL on close', async () => {
    const svgBlob = new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], {
      type: 'image/svg+xml',
    });
    const item: SubmissionPreviewItem = {
      id: 'sub-svg',
      studentMssv: 'HS2410023',
      studentName: 'Trần Hoàng Bình',
      fileName: 'diagram.svg',
      downloadUrl: 'https://example.test/diagram.svg',
    };

    const { rerender } = render(
      <SubmissionPreviewModal
        open
        onOpenChange={vi.fn()}
        items={[item]}
        activeIndex={0}
        fetchBlob={async () => svgBlob}
      />,
    );

    const img = await screen.findByTestId('preview-image');
    expect(img.tagName).toBe('IMG');
    expect(img).toHaveAttribute('src', 'blob:mock-1');

    fireEvent.click(screen.getByLabelText('Phóng to'));
    fireEvent.click(screen.getByLabelText('Xoay 90 độ'));
    expect(screen.getByTestId('image-zoom-value')).toHaveTextContent('125%');
    expect(img).toHaveStyle({ transform: 'scale(1.25) rotate(90deg)' });

    fireEvent.click(screen.getByRole('button', { name: 'Vừa khung' }));
    expect(screen.getByTestId('image-zoom-value')).toHaveTextContent('100%');

    rerender(
      <SubmissionPreviewModal
        open={false}
        onOpenChange={vi.fn()}
        items={[item]}
        activeIndex={0}
        fetchBlob={async () => svgBlob}
      />,
    );
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-1');
  });

  // T1-VIEW-09: Fallback nhị phân / nén hỏng
  it('T1-VIEW-09: shows clear fallback reason for unreadable .rar and .exe binary files', async () => {
    const rarItem: SubmissionPreviewItem = {
      id: 'sub-rar-bad',
      studentMssv: 'HS2410024',
      studentName: 'Phan Hoàng Dung',
      fileName: 'HS2410024.rar',
      archiveCheckStatus: 'unreadable',
      archiveCheckError: 'Header nén bị hỏng ở byte 128',
      downloadUrl: 'https://example.test/HS2410024.rar',
    };

    const { rerender } = render(
      <SubmissionPreviewModal open onOpenChange={vi.fn()} items={[rarItem]} activeIndex={0} />,
    );

    expect(await screen.findByText('Header nén bị hỏng ở byte 128')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Tải về máy để kiểm tra/ })).toBeInTheDocument();

    const exeItem: SubmissionPreviewItem = {
      id: 'sub-exe',
      studentMssv: 'HS2410025',
      studentName: 'Hoàng Quang Yến',
      fileName: 'program.exe',
      downloadUrl: 'https://example.test/program.exe',
    };

    rerender(
      <SubmissionPreviewModal open onOpenChange={vi.fn()} items={[exeItem]} activeIndex={0} />,
    );
    expect(await screen.findByText(/Định dạng tệp nhị phân không hỗ trợ xem trước/i)).toBeInTheDocument();
  });

  // T1-VIEW-10: Điều hướng ‹ SV trước / SV sau ›, disable ở biên, revoke Blob URL của SV cũ
  it('T1-VIEW-10: navigates across students with Prev/Next, disables bounds, and revokes old Blob URLs', async () => {
    const students: SubmissionPreviewItem[] = [
      { id: '1', studentMssv: 'SV01', studentName: 'An', fileName: 'a.pdf', downloadUrl: 'https://example.test/a.pdf' },
      { id: '2', studentMssv: 'SV02', studentName: 'Bình', fileName: 'b.py', downloadUrl: 'https://example.test/b.py' },
      { id: '3', studentMssv: 'SV03', studentName: 'Chi', fileName: 'c.png', downloadUrl: 'https://example.test/c.png' },
    ];

    function Wrapper() {
      const [idx, setIdx] = useState(0);
      return (
        <SubmissionPreviewModal
          open
          onOpenChange={vi.fn()}
          items={students}
          activeIndex={idx}
          onActiveIndexChange={setIdx}
          fetchBlob={async (url) => {
            if (url.endsWith('.pdf')) return new Blob(['%PDF'], { type: 'application/pdf' });
            if (url.endsWith('.py')) return new Blob(['print("Binh")'], { type: 'text/plain' });
            return new Blob(['png'], { type: 'image/png' });
          }}
        />
      );
    }

    render(<Wrapper />);
    expect(await screen.findByTestId('preview-pdf-iframe')).toBeInTheDocument();
    expect(screen.getByTestId('preview-nav-counter')).toHaveTextContent('1/3');
    expect(screen.getByRole('button', { name: /SV trước/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /SV sau/ }));
    expect(await screen.findByText('print("Binh")')).toBeInTheDocument();
    expect(screen.getByTestId('preview-nav-counter')).toHaveTextContent('2/3');
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-1');

    fireEvent.click(screen.getByRole('button', { name: /SV sau/ }));
    expect(await screen.findByTestId('preview-image')).toBeInTheDocument();
    expect(screen.getByTestId('preview-nav-counter')).toHaveTextContent('3/3');
    expect(screen.getByRole('button', { name: /SV sau/ })).toBeDisabled();
  });

  // T1-VIEW-11: Lỗi mạng 403/500 hiện thông báo + nút Thử lại & Tải về máy
  it('T1-VIEW-11: shows network error with Retry and Download buttons and recovers on Retry', async () => {
    let attempt = 0;
    const fetchBlob = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) {
        throw new Error('Không tải được tệp bài nộp (HTTP 500)');
      }
      return new Blob(['recovered = True'], { type: 'text/plain' });
    });

    const item: SubmissionPreviewItem = {
      id: 'sub-err',
      studentMssv: 'HS2410099',
      studentName: 'Trần Thử Lại',
      fileName: 'retry.py',
      downloadUrl: 'https://example.test/retry.py',
    };

    render(
      <SubmissionPreviewModal
        open
        onOpenChange={vi.fn()}
        items={[item]}
        activeIndex={0}
        fetchBlob={fetchBlob}
      />,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('HTTP 500');
    expect(screen.getAllByRole('button', { name: /Tải về máy/ }).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /Thử lại/ }));
    expect(await screen.findByText('recovered = True')).toBeInTheDocument();
  });

  // .rar server-browse flow when resultId is available
  it('browses .rar archive via submission-browse API when resultId is provided', async () => {
    mockGetSubmissionBrowse.mockResolvedValue({
      status: 'ready',
      entryCount: 1,
      error: null,
      fileName: 'project.rar',
      tree: {
        root: [{ name: 'main.c', type: 'file', size: 24 }],
      },
    });
    mockGetSubmissionBrowseFile.mockResolvedValue({
      downloadUrl: 'https://example.test/extracted/main.c',
      expiresIn: 60,
      path: 'main.c',
      size: 24,
    });

    const rarItem: SubmissionPreviewItem = {
      id: 'sub-rar-ok',
      resultId: 'res-rar-1',
      studentMssv: 'HS2410088',
      studentName: 'Lê Văn Rar',
      fileName: 'project.rar',
      downloadUrl: 'https://example.test/project.rar',
    };

    render(
      <SubmissionPreviewModal
        open
        onOpenChange={vi.fn()}
        items={[rarItem]}
        activeIndex={0}
        fetchBlob={async () => new Blob(['#include <stdio.h>\nint main(){return 0;}'], { type: 'text/plain' })}
      />,
    );

    expect(await screen.findByText('Cấu trúc gói nộp')).toBeInTheDocument();
    expect(await screen.findByText('#include <stdio.h>')).toBeInTheDocument();
    expect(mockGetSubmissionBrowse).toHaveBeenCalledWith('res-rar-1');
    expect(mockGetSubmissionBrowseFile).toHaveBeenCalledWith('res-rar-1', 'main.c');
  });
});
