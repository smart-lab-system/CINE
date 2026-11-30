import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { SetupStepper } from './SetupStepper';

describe('SetupStepper', () => {
  it('hiển thị đầy đủ 5 bước, đánh dấu bước hiện tại và đếm Bước X/5', () => {
    const onStepChange = vi.fn();
    render(
      <SetupStepper
        step="folder"
        onStepChange={onStepChange}
        isDirty={() => false}
        errorStep={null}
      />,
    );

    expect(screen.getByText('Bước 3/5')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thư mục bài làm' })).toHaveAttribute(
      'aria-current',
      'step',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Đề thi & Rubric' }));
    expect(onStepChange).toHaveBeenCalledWith('exam');
  });

  it('hiển thị chỉ báo cuộn trái/phải khi thanh bước tràn ngang khung nhìn', () => {
    const { container } = render(
      <SetupStepper
        step="info"
        onStepChange={() => {}}
        isDirty={() => false}
        errorStep={null}
      />,
    );

    const scroller = container.querySelector('.overflow-x-auto') as HTMLDivElement;
    expect(scroller).not.toBeNull();

    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 360 });
    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 820 });
    Object.defineProperty(scroller, 'scrollLeft', { configurable: true, writable: true, value: 0 });

    fireEvent.scroll(scroller);
    expect(container.querySelector('[data-scroll-hint="right"]')).not.toBeNull();
    expect(container.querySelector('[data-scroll-hint="left"]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Cuộn sang bước sau' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Cuộn sang bước trước' })).toBeDisabled();

    scroller.scrollLeft = 200;
    fireEvent.scroll(scroller);
    expect(container.querySelector('[data-scroll-hint="left"]')).not.toBeNull();
    expect(container.querySelector('[data-scroll-hint="right"]')).not.toBeNull();

    scroller.scrollLeft = 460;
    fireEvent.scroll(scroller);
    expect(container.querySelector('[data-scroll-hint="left"]')).not.toBeNull();
    expect(container.querySelector('[data-scroll-hint="right"]')).toBeNull();
  });
});
