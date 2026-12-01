import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { EMPTY_FILTERS } from '@/lib/submission-filters';
import { SubmissionsFilterBar } from './SubmissionsFilterBar';

const facets = {
  semesters: [
    { value: 'sem-1', label: 'Học kỳ 1 2026-2027', count: 12 },
    { value: 'sem-0', label: 'Học kỳ 2 2025-2026', count: 8 },
  ],
  kinds: [
    { value: 'attended-no-submission', label: 'Nghi mất bài', count: 1 },
    { value: 'partial', label: 'Thiếu file', count: 2 },
    { value: 'archive-issue', label: 'File nén thiếu nội dung', count: 1 },
    { value: 'never-attended', label: 'Vắng thi', count: 3 },
    { value: 'complete', label: 'Đã đủ', count: 6 },
  ],
  examTypes: [
    { value: 'GK', label: 'Giữa kỳ', count: 4 },
    { value: 'CK', label: 'Cuối kỳ', count: 3 },
  ],
  rooms: [
    { value: 'A3-01', label: 'A3-01', count: 5 },
    { value: 'A3-02', label: 'A3-02', count: 2 },
  ],
  classes: [
    { value: 'k-1', label: 'DHKTPM18ATT', count: 4 },
    { value: 'k-2', label: 'DHKTPM18BTT', count: 3 },
  ],
  archivedCount: 4,
  closedCount: 1,
};

const onChange = vi.fn();
beforeEach(() => onChange.mockReset());

describe('SubmissionsFilterBar', () => {
  // T1-SUBLIST-02: 5 pill lọc nhanh + đếm khớp
  it('hiển thị đủ 5 pill lọc nhanh với số đếm chính xác và gọi onChange đúng kind', () => {
    render(
      <SubmissionsFilterBar
        facets={facets}
        filters={EMPTY_FILTERS}
        onChange={onChange}
        totalInScope={13}
      />,
    );

    expect(screen.getByRole('button', { name: /Tất cả\s*13/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: /Nghi mất bài\s*1/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nộp dở \/ Lỗi nén\s*3/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Vắng thi\s*3/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Đã thu đủ\s*6/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Nghi mất bài/ }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ kinds: ['attended-no-submission'] }),
    );

    fireEvent.click(screen.getByRole('button', { name: /Nộp dở \/ Lỗi nén/ }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ kinds: ['partial', 'archive-issue'] }),
    );

    fireEvent.click(screen.getByRole('button', { name: /Đã thu đủ/ }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ complete: true }));
  });

  // T1-SUBLIST-03: Toggle Đã khép & Lưu trữ + nút Xoá bộ lọc giữ nguyên Học kỳ
  it('bật/tắt Hiện đã khép, Lưu trữ và nút Xoá bộ lọc giữ nguyên semesterName', () => {
    render(
      <SubmissionsFilterBar
        facets={facets}
        filters={{
          ...EMPTY_FILTERS,
          semesterName: 'sem-1',
          kinds: ['never-attended'],
        }}
        onChange={onChange}
        totalInScope={10}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Hiện đã khép/ }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ showClosed: false }));

    fireEvent.click(screen.getByRole('button', { name: /Lưu trữ/ }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ showArchived: true }));

    fireEvent.click(screen.getByRole('button', { name: /Xoá bộ lọc/ }));
    expect(onChange).toHaveBeenCalledWith({
      ...EMPTY_FILTERS,
      semesterName: 'sem-1',
    });
  });

  // T1-SUBLIST-04: Dropdown Học kỳ / Lớp / Phòng / Loại — ẩn Phòng/Loại/Lớp nếu <= 1, luôn giữ Học kỳ khi > 0
  it('ẩn dropdown Lớp / Phòng máy / Loại thi khi chỉ có 1 lựa chọn nhưng luôn giữ Học kỳ khi > 0', () => {
    render(
      <SubmissionsFilterBar
        facets={{
          ...facets,
          semesters: [facets.semesters[0]],
          rooms: [facets.rooms[0]],
          examTypes: [facets.examTypes[0]],
          classes: [facets.classes[0]],
        }}
        filters={{ ...EMPTY_FILTERS, semesterName: 'sem-1' }}
        onChange={onChange}
        totalInScope={5}
      />,
    );

    expect(screen.getByRole('combobox', { name: 'Học kỳ' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Lớp học phần' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Phòng máy' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Loại thi' })).not.toBeInTheDocument();
  });

  it('ưu tiên partialOrArchiveCount hợp nhất truyền từ ngoài để tránh đếm đôi', () => {
    render(
      <SubmissionsFilterBar
        facets={facets}
        filters={EMPTY_FILTERS}
        onChange={onChange}
        totalInScope={10}
        partialOrArchiveCount={2}
      />,
    );
    expect(screen.getByRole('button', { name: /Nộp dở \/ Lỗi nén\s*2/ })).toBeInTheDocument();
  });

  it('loại trừ lẫn nhau giữa pill Đã thu đủ và các pill lỗi (kinds)', () => {
    const { rerender } = render(
      <SubmissionsFilterBar
        facets={facets}
        filters={{ ...EMPTY_FILTERS, complete: true }}
        onChange={onChange}
        totalInScope={10}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Nghi mất bài/ }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ complete: false, kinds: ['attended-no-submission'] }),
    );

    onChange.mockReset();
    rerender(
      <SubmissionsFilterBar
        facets={facets}
        filters={{ ...EMPTY_FILTERS, kinds: ['attended-no-submission'] }}
        onChange={onChange}
        totalInScope={10}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Đã thu đủ/ }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ complete: true, kinds: [] }),
    );
  });

  it('chọn Học kỳ "Tất cả học kỳ" trả semesterName về null', () => {
    render(
      <SubmissionsFilterBar
        facets={facets}
        filters={{ ...EMPTY_FILTERS, semesterName: 'sem-1' }}
        onChange={onChange}
        totalInScope={10}
      />,
    );

    fireEvent.click(screen.getByRole('combobox', { name: 'Học kỳ' }));
    fireEvent.click(screen.getByRole('option', { name: 'Tất cả học kỳ' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ semesterName: null }));
  });
});
