import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import type { RubricCoverageEntry } from '@/lib/api/test-bundle';
import { RubricCoveragePanel } from './RubricCoveragePanel';

const entry = (over: Partial<RubricCoverageEntry> = {}): RubricCoverageEntry => ({
  group: 'bien_am',
  ruleKeys: ['sai_bien_am'],
  caseCount: 2,
  agreedCount: 0,
  pendingCount: 0,
  notCheckedCount: 0,
  ...over,
});

describe('RubricCoveragePanel', () => {
  it('không vẽ gì khi coverage undefined hoặc rỗng', () => {
    const { container, rerender } = render(<RubricCoveragePanel coverage={undefined} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<RubricCoveragePanel coverage={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('mỗi nhóm một dòng: tên nhóm, khoá luật, số ca', () => {
    render(
      <RubricCoveragePanel
        coverage={[
          entry({ group: 'bien_am', ruleKeys: ['sai_bien_am_a', 'sai_bien_am_b'], caseCount: 2 }),
          entry({ group: 'tran', ruleKeys: ['sai_tran'], caseCount: 1 }),
        ]}
      />,
    );
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText('bien_am')).toBeInTheDocument();
    expect(rows[0].textContent).toContain('sai_bien_am_a');
    expect(rows[0].textContent).toContain('sai_bien_am_b');
    expect(rows[0].textContent).toContain('2 ca');
    expect(within(rows[1]).getByText('tran')).toBeInTheDocument();
    expect(rows[1].textContent).toContain('1 ca');
  });

  it('nhóm 0 ca có chữ cảnh báo bằng chữ: luật chưa đo được cho tới khi gói có ca ở nhóm này', () => {
    render(<RubricCoveragePanel coverage={[entry({ group: 'tran', ruleKeys: ['sai_tran'], caseCount: 0 })]} />);
    const row = screen.getByRole('listitem');
    expect(row.textContent).toMatch(/chưa có ca nào/i);
    expect(row.textContent).toMatch(/chưa đo được/i);
    expect(row.textContent).toContain('sai_tran');
  });

  it('nhóm có ca với agreedCount 0 và notCheckedCount > 0 ghi "chưa đối chiếu ca nào"', () => {
    render(<RubricCoveragePanel coverage={[entry({ caseCount: 2, agreedCount: 0, notCheckedCount: 2 })]} />);
    expect(screen.getByRole('listitem').textContent).toMatch(/chưa đối chiếu ca nào/i);
  });

  it('nhóm có ca mà notCheckedCount 0 và agreedCount 0 (không áp dụng) im lặng về đối chiếu', () => {
    render(<RubricCoveragePanel coverage={[entry({ caseCount: 2, agreedCount: 0, notCheckedCount: 0 })]} />);
    const text = screen.getByRole('listitem').textContent ?? '';
    expect(text).not.toMatch(/đối chiếu/i);
    expect(text).not.toMatch(/chưa đo được/i);
  });

  it('nhóm 0 ca không đồng thời ghi "chưa đối chiếu" (không có ca nào để đối chiếu)', () => {
    render(<RubricCoveragePanel coverage={[entry({ caseCount: 0, notCheckedCount: 0 })]} />);
    expect(screen.getByRole('listitem').textContent).not.toMatch(/đối chiếu/i);
  });

  it('nhóm có ca chờ xác nhận ghi số ca chờ bằng chữ; nhóm không có ca chờ thì không nhắc', () => {
    render(
      <RubricCoveragePanel
        coverage={[entry({ group: 'bien_am', caseCount: 3, agreedCount: 1, pendingCount: 2 }), entry({ group: 'tran', caseCount: 2, agreedCount: 2, pendingCount: 0 })]}
      />,
    );
    const rows = screen.getAllByRole('listitem');
    expect(rows[0].textContent).toMatch(/2 ca chờ xác nhận/);
    expect(rows[1].textContent).not.toMatch(/chờ xác nhận/);
  });
});
