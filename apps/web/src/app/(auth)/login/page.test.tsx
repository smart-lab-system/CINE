import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import LoginPage from './page';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
}));

vi.mock('next-themes', () => ({
  useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn() }),
}));

// Exact strings, not /mật khẩu/i: the show/hide toggle is labelled
// "Hiện mật khẩu", so a loose pattern now matches two elements and throws.
function passwordInput() {
  return screen.getByLabelText('Mật khẩu');
}

function submit() {
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'someone@example.com' },
  });
  fireEvent.change(passwordInput(), {
    target: { value: 'correct-horse-battery' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  push.mockReset();
});

// Pins the fix for a real bug hit while following DEMO-RUNBOOK.md step 6:
// login used to send every role to /accounts, which is admin-only
// server-side (AccountsController's @Roles('admin')) - a teacher landed
// there anyway and saw a 403'd table sitting above a still-live "Tạo tài
// khoản mới" form with no explanation. Destinations updated for the
// role-scoped route rename (/admin/*, /teacher/*) - see the frontend
// rebuild design spec.
describe('LoginPage redirect', () => {
  it('sends a teacher to their dashboard, not the admin area', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ account: { id: '1', role: 'teacher' } }),
        { status: 200 },
      ),
    );

    render(<LoginPage />);
    submit();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/teacher/dashboard'));
  });

  it('sends an admin to the admin dashboard', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ account: { id: '2', role: 'admin' } }),
        { status: 200 },
      ),
    );

    render(<LoginPage />);
    submit();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/dashboard'));
  });

  it('falls back to the admin dashboard when the response body has no usable role', async () => {
    // Same safe default as before this fix, for a shape the client didn't
    // expect (rather than crashing on `body.account.role`).
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('not json', { status: 200 }),
    );

    render(<LoginPage />);
    submit();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/admin/dashboard'));
  });

  it('shows an error and does not redirect on invalid credentials', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 401 }),
    );

    render(<LoginPage />);
    submit();

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        /sai email hoặc mật khẩu/i,
      ),
    );
    expect(push).not.toHaveBeenCalled();
  });
});

// The accounts here are issued by the khoa admin, so people are typing a
// string they did not choose - being able to read it back is the point.
describe('LoginPage password visibility', () => {
  it('starts masked and only reveals the password on request', () => {
    render(<LoginPage />);

    expect(passwordInput()).toHaveAttribute('type', 'password');

    fireEvent.click(screen.getByRole('button', { name: 'Hiện mật khẩu' }));
    expect(passwordInput()).toHaveAttribute('type', 'text');

    fireEvent.click(screen.getByRole('button', { name: 'Ẩn mật khẩu' }));
    expect(passwordInput()).toHaveAttribute('type', 'password');
  });

  it('does not submit the form when the toggle is clicked', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    render(<LoginPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Hiện mật khẩu' }));

    // A bare <button> inside a <form> defaults to type="submit"; this pins
    // the explicit type="button" that stops the reveal from logging in.
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });
});

describe('LoginPage usability enhancements', () => {
  it('remembers only the email on successful login and restores it on revisit', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ account: { id: '1', role: 'teacher' } }),
        { status: 200 },
      ),
    );

    render(<LoginPage />);
    submit();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/teacher/dashboard'));
    expect(window.localStorage.getItem('examcollect.remembered-email')).toBe('someone@example.com');
    expect(JSON.stringify(window.localStorage)).not.toContain('correct-horse-battery');

    cleanup();
    render(<LoginPage />);
    expect(screen.getByLabelText('Email')).toHaveValue('someone@example.com');

    fireEvent.click(screen.getByRole('button', { name: 'Xóa email đã lưu' }));
    expect(screen.getByLabelText('Email')).toHaveValue('');
    expect(window.localStorage.getItem('examcollect.remembered-email')).toBeNull();
  });

  it('removes remembered email from localStorage when unchecking remember before submit', async () => {
    window.localStorage.setItem('examcollect.remembered-email', 'saved@example.com');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ account: { id: '1', role: 'teacher' } }),
        { status: 200 },
      ),
    );

    render(<LoginPage />);
    expect(screen.getByRole('button', { name: 'Xóa email đã lưu' })).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('Ghi nhớ email trên máy này'));
    submit();

    await waitFor(() => expect(push).toHaveBeenCalledWith('/teacher/dashboard'));
    expect(window.localStorage.getItem('examcollect.remembered-email')).toBeNull();
  });

  it('shows a Caps Lock warning when CapsLock modifier is active and clears it on blur', () => {
    render(<LoginPage />);
    const input = passwordInput();

    expect(screen.queryByText('Đang bật Caps Lock')).not.toBeInTheDocument();

    fireEvent.keyUp(input, { key: 'A', modifierCapsLock: true });
    expect(screen.getByText('Đang bật Caps Lock')).toBeInTheDocument();

    fireEvent.blur(input);
    expect(screen.queryByText('Đang bật Caps Lock')).not.toBeInTheDocument();

    fireEvent.keyUp(input, { key: 'A', modifierCapsLock: true });
    expect(screen.getByText('Đang bật Caps Lock')).toBeInTheDocument();

    fireEvent.keyUp(input, { key: 'a', modifierCapsLock: false });
    expect(screen.queryByText('Đang bật Caps Lock')).not.toBeInTheDocument();
  });

  it('opens the forgot-password help dialog without submitting the login form', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    render(<LoginPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Quên mật khẩu?' }));
    expect(await screen.findByText('Hỗ trợ cấp lại mật khẩu')).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
