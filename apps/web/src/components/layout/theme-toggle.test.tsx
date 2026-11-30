import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { ThemeToggle } from './theme-toggle';

const setTheme = vi.fn();
let currentTheme = 'light';

vi.mock('next-themes', () => ({
  useTheme: () => ({
    resolvedTheme: currentTheme,
    setTheme,
  }),
}));

afterEach(() => {
  cleanup();
  setTheme.mockReset();
  currentTheme = 'light';
});

describe('ThemeToggle', () => {
  it('switches from light to dark on click', () => {
    currentTheme = 'light';
    render(<ThemeToggle />);

    const btn = screen.getByRole('button', { name: 'Chuyển sang giao diện tối' });
    fireEvent.click(btn);
    expect(setTheme).toHaveBeenCalledWith('dark');
  });

  it('switches from dark to light on click', () => {
    currentTheme = 'dark';
    render(<ThemeToggle />);

    const btn = screen.getByRole('button', { name: 'Chuyển sang giao diện sáng' });
    fireEvent.click(btn);
    expect(setTheme).toHaveBeenCalledWith('light');
  });
});
