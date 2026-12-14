import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ChallengeNotes } from './ChallengeNotes';

describe('ChallengeNotes', () => {
  it('không có ghi chú nào → không render gì', () => {
    const { container } = render(<ChallengeNotes notes={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('có ghi chú nghi ngờ → hiện tên góc kiểm (tên đọc được) và nội dung, đánh dấu rõ là NGHI NGỜ', () => {
    render(<ChallengeNotes notes={[{ lens: 'gian_lan', suspected: true, note: 'đổi input vẫn ra cùng kết quả' }]} />);
    expect(screen.getByText('Có dấu hiệu gian lận không?')).toBeInTheDocument();
    expect(screen.getByText(/đổi input vẫn ra cùng kết quả/)).toBeInTheDocument();
    expect(screen.getByText(/hệ thống kiểm tra toàn bài thấy nghi vấn/i)).toBeInTheDocument();
  });

  it('ghi chú không nghi ngờ → KHÔNG nổi thành cảnh báo, nhưng vẫn đọc được trong mục thu gọn (§3.5: "không phát hiện gì" vẫn phải hiện)', () => {
    render(<ChallengeNotes notes={[{ lens: 'bo_sot', suspected: false, note: 'đã chạy đủ' }]} />);
    expect(screen.queryByText(/hệ thống kiểm tra toàn bài thấy nghi vấn/i)).not.toBeInTheDocument();
    expect(screen.getByText('Hệ thống kiểm tra toàn bài, không thấy vấn đề (1)')).toBeInTheDocument();
    expect(screen.getByText(/đã chạy đủ/)).toBeInTheDocument();
  });

  it('rubric theo câu hỏi (qs): góc Bỏ sót hỏi về bước đã làm đúng; rubric bảng lỗi giữ nhãn cũ', () => {
    const notes = [{ lens: 'bo_sot', suspected: true, note: 'bước 2 có chạy' }];
    const { unmount } = render(<ChallengeNotes notes={notes} qs />);
    expect(screen.getByText('Có bước nào làm đúng mà bị bỏ sót không?')).toBeInTheDocument();
    unmount();
    render(<ChallengeNotes notes={notes} />);
    expect(screen.getByText('Có bỏ sót lỗi nào không?')).toBeInTheDocument();
  });

  it('không bao giờ nói "lăng kính" với giảng viên (spec §2.2, sửa vi phạm #4)', () => {
    const { container } = render(
      <ChallengeNotes
        notes={[
          { lens: 'gian_lan', suspected: true, note: 'a' },
          { lens: 'bo_sot', suspected: false, note: 'b' },
        ]}
      />,
    );
    expect(container.textContent).not.toMatch(/lăng kính/i);
  });
});
