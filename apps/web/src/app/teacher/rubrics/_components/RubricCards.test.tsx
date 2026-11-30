import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { RubricCards } from './RubricCards';

describe('RubricCards', () => {
  it('vẽ danh sách thẻ <ul role="list"> với link chi tiết, tên, môn, số cách giải, người tạo và học kỳ', () => {
    render(
      <RubricCards
        rows={[
          {
            id: 'r1',
            name: '01_largest_product',
            courseId: 'c1',
            courseLabel: 'Cấu trúc dữ liệu',
            approachCount: 2,
            createdByName: 'GV Demo',
            createdTermLabel: 'HK1 (2026-2027)',
          },
        ]}
      />,
    );

    expect(screen.getByRole('list')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /01_largest_product/ });
    expect(link).toHaveAttribute('href', '/teacher/rubrics/r1');
    expect(link).toHaveTextContent('2 cách giải');
    expect(link).toHaveTextContent('Cấu trúc dữ liệu');
    expect(link).toHaveTextContent('GV Demo');
    expect(link).toHaveTextContent('HK1 (2026-2027)');
  });
});
