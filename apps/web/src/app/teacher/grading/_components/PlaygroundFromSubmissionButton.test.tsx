import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { PlaygroundFromSubmissionButton } from './PlaygroundFromSubmissionButton';

const h = vi.hoisted(() => ({
  open: vi.fn(),
}));

describe('PlaygroundFromSubmissionButton', () => {
  beforeEach(() => {
    h.open.mockReset();
    vi.stubGlobal('open', h.open);
  });

  it('mở tab playground ngay với resultId (tạo run ở tab mới)', () => {
    render(<PlaygroundFromSubmissionButton resultId="res-1" sessionId="sess-1" />);

    fireEvent.click(screen.getByRole('button', { name: /Chạy thử/i }));

    expect(h.open).toHaveBeenCalledWith(
      '/teacher/playground?resultId=res-1&fromGrading=1&sessionId=sess-1',
      '_blank',
    );
  });
});
