'use client';

import type { ReactNode } from 'react';
import { ThemeProvider as NextThemesProvider } from 'next-themes';

interface ThemeProviderProps {
  children: ReactNode;
}

/**
 * Kích hoạt bộ token `.dark` đã định nghĩa sẵn trong `globals.css`
 * (`darkMode: 'class'` ở `tailwind.config.ts`). Mặc định luôn là `light`
 * để giữ trải nghiệm quen thuộc của giảng viên và không đổi giao diện bất ngờ.
 */
export function ThemeProvider({ children }: ThemeProviderProps) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="light"
      enableSystem={false}
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
