import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_NAV,
  TEACHER_NAV,
  flattenNavLeaves,
  isNavGroup,
} from './nav-config';

describe('TEACHER_NAV', () => {
  const labels = TEACHER_NAV.map((item) => item.label);
  const leaves = flattenNavLeaves(TEACHER_NAV);

  it('thứ tự đọc theo vòng đời: Trang chủ, Lớp của tôi, Đề thi, Kỳ thi, Cấu hình chấm, Công cụ', () => {
    expect(labels).toEqual([
      'Trang chủ',
      'Lớp của tôi',
      'Đề thi',
      'Kỳ thi',
      'Cấu hình chấm',
      'Công cụ',
    ]);
  });

  it('bốn nhóm accordion, mỗi nhóm đúng mục và đường dẫn', () => {
    const groups = TEACHER_NAV.filter(isNavGroup).map((g) => ({
      label: g.label,
      children: g.children.map((c) => [c.label, c.href]),
    }));
    expect(groups).toEqual([
      {
        label: 'Đề thi',
        children: [
          ['Soạn đề', '/teacher/exam-authoring'],
          ['Ngân hàng đề', '/teacher/exam-bank'],
        ],
      },
      {
        label: 'Kỳ thi',
        children: [
          ['Phiên thi', '/teacher/exam-sessions'],
          ['Bài thu', '/teacher/submissions'],
          ['Chấm điểm', '/teacher/grading'],
        ],
      },
      {
        label: 'Cấu hình chấm',
        children: [
          ['Rubric theo câu hỏi', '/teacher/rubrics'],
          ['Bảng lỗi', '/teacher/rules'],
        ],
      },
      {
        label: 'Công cụ',
        children: [
          ['Tiện ích IDE', '/teacher/ide-utilities'],
          ['Thử nghiệm', '/teacher/playground'],
        ],
      },
    ]);
  });

  it('Trang chủ trỏ dashboard giảng viên', () => {
    expect(leaves.find((i) => i.label === 'Trang chủ')?.href).toBe('/teacher/dashboard');
  });

  it('không còn "Rubric chung": /teacher/rubrics/qa chỉ redirect về dashboard', () => {
    expect(leaves.map((i) => i.label)).not.toContain('Rubric chung');
    expect(leaves.map((i) => i.href)).not.toContain('/teacher/rubrics/qa');
  });

  it('không còn "Trang kiến thức" ở top-level', () => {
    expect(labels).not.toContain('Trang kiến thức');
  });

  it('mọi leaf teacher đều có trang thật', () => {
    for (const item of leaves) {
      const file = join(process.cwd(), 'src/app', item.href, 'page.tsx');
      expect(existsSync(file), item.href).toBe(true);
    }
  });

  // Mục menu không được dẫn tới trang chỉ redirect: người dùng bấm vào rồi bị
  // đẩy đi chỗ khác, không có nội dung nào của mục đó.
  it('không leaf nào là trang chỉ redirect', () => {
    for (const item of leaves) {
      const src = readFileSync(join(process.cwd(), 'src/app', item.href, 'page.tsx'), 'utf8');
      expect(src, item.href).not.toMatch(/\bredirect\(/);
    }
  });
});

describe('ADMIN_NAV', () => {
  const leaves = flattenNavLeaves(ADMIN_NAV);
  const leafLabels = leaves.map((i) => i.label);
  const groups = ADMIN_NAV.filter(isNavGroup);

  it('hai nhóm accordion: Tổ chức học vụ + Cơ sở vật chất', () => {
    expect(groups.map((g) => g.label)).toEqual(['Tổ chức học vụ', 'Cơ sở vật chất']);
  });

  it('mục đơn top-level: Trang chủ, Tiện ích IDE, AI Agent & Chi tiêu, Nhật ký thao tác', () => {
    const topSingles = ADMIN_NAV.filter((e) => !isNavGroup(e)).map((e) => e.label);
    expect(topSingles).toEqual(['Trang chủ', 'Tiện ích IDE', 'AI Agent & Chi tiêu', 'Nhật ký thao tác']);
  });

  it('nhãn Giảng viên trỏ /admin/accounts; không còn "Quản lý tài khoản"', () => {
    expect(leafLabels).toContain('Giảng viên');
    expect(leafLabels).not.toContain('Quản lý tài khoản');
    expect(leaves.find((i) => i.label === 'Giảng viên')?.href).toBe('/admin/accounts');
  });

  it('Tổ chức học vụ gồm đúng chuỗi setup', () => {
    const hocVu = groups.find((g) => g.label === 'Tổ chức học vụ');
    expect(hocVu?.children.map((c) => c.label)).toEqual([
      'Giảng viên',
      'Sinh viên',
      'Năm học',
      'Môn học',
      'Lớp danh nghĩa',
      'Lớp học phần',
    ]);
  });

  it('Cơ sở vật chất: Phòng, Máy tính', () => {
    const csvc = groups.find((g) => g.label === 'Cơ sở vật chất');
    expect(csvc?.children.map((c) => c.label)).toEqual(['Phòng', 'Máy tính']);
  });

  // Quy tắc chung: không mục menu nào dẫn tới trang trống hay nhãn "cần backend".
  it('mọi leaf admin đều có trang thật, không dùng PlaceholderPage hay NeedsBackend', () => {
    for (const item of leaves) {
      const file = join(process.cwd(), 'src/app', item.href, 'page.tsx');
      expect(existsSync(file), item.href).toBe(true);
      const src = readFileSync(file, 'utf8');
      expect(src, item.href).not.toContain('PlaceholderPage');
      expect(src, item.href).not.toContain('NeedsBackend');
    }
  });
});
