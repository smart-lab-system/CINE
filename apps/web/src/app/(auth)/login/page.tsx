'use client';

import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowBigUpDash,
  ArrowRight,
  ClipboardCheck,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import { gsap, useGSAP, MOTION, MOTION_OK } from '@/lib/gsap';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { setAccessToken } from '@/lib/auth-token';
import { ForgotPasswordDialog } from './_components/ForgotPasswordDialog';
import { LoginShowcasePanel } from './_components/LoginShowcasePanel';

/** Chỉ lưu địa chỉ email lần đăng nhập gần nhất — tuyệt đối không lưu mật khẩu. */
const REMEMBERED_EMAIL_KEY = 'examcollect.remembered-email';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [rememberEmail, setRememberEmail] = useState(true);
  const [hasSavedEmail, setHasSavedEmail] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Typing a password blind is where most failed logins here actually come
  // from - the accounts are handed out by the khoa admin, so people are
  // transcribing a string they did not choose.
  const [showPassword, setShowPassword] = useState(false);
  const scope = useRef<HTMLElement>(null);

  // Khôi phục email đã nhớ sau khi mount để không gây hydration mismatch.
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(REMEMBERED_EMAIL_KEY);
      if (saved) {
        setEmail(saved);
        setRememberEmail(true);
        setHasSavedEmail(true);
      }
    } catch {
      // Safari private mode / storage bị chặn: bỏ qua êm ái.
    }
  }, []);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      mm.add(
        MOTION_OK,
        () => {
          const tl = gsap.timeline({
            defaults: {
              duration: MOTION.enter,
              ease: MOTION.easeOut,
              clearProps: 'opacity,visibility,transform',
            },
          });

          tl.from('[data-login-mark]', { autoAlpha: 0, y: -10 })
            .from('[data-login-card]', { autoAlpha: 0, y: 16, scale: 0.98 }, '<0.08')
            .from('[data-login-row]', { autoAlpha: 0, y: 8, stagger: MOTION.stagger }, '<0.12');
        },
        scope.current ?? undefined,
      );

      return () => mm.revert();
    },
    { scope },
  );

  function handlePasswordKey(event: KeyboardEvent<HTMLInputElement>) {
    if (typeof event.getModifierState === 'function') {
      setCapsLockOn(event.getModifierState('CapsLock'));
    }
  }

  function clearSavedEmail() {
    setEmail('');
    setHasSavedEmail(false);
    try {
      window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
    } catch {
      // Bỏ qua nếu trình duyệt chặn storage.
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);

    const form = new FormData(event.currentTarget);
    const submittedEmail = String(form.get('email') ?? '').trim();

    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: submittedEmail,
        password: form.get('password'),
      }),
    });

    if (!response.ok) {
      setError('Sai email hoặc mật khẩu.');
      setPending(false);
      return;
    }

    try {
      if (rememberEmail && submittedEmail) {
        window.localStorage.setItem(REMEMBERED_EMAIL_KEY, submittedEmail);
        setHasSavedEmail(true);
      } else {
        window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
        setHasSavedEmail(false);
      }
    } catch {
      // Không chặn luồng đăng nhập nếu storage không khả dụng.
    }

    const body = await response.json().catch(() => null);

    setAccessToken(typeof body?.accessToken === 'string' ? body.accessToken : null);

    const role = body?.account?.role;
    router.push(role === 'teacher' ? '/teacher/dashboard' : '/admin/dashboard');
  }

  return (
    <main className="grid min-h-screen w-full bg-background lg:grid-cols-12">
      {/* Cột trái: Form đăng nhập tập trung */}
      <section
        ref={scope}
        className="relative flex flex-col justify-between overflow-hidden px-4 py-6 sm:px-8 sm:py-8 lg:col-span-6 xl:col-span-5"
      >
        <div
          aria-hidden="true"
          className="grid-rule pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_bottom,black,transparent_75%)] opacity-55"
        />

        {/* Thanh đầu cột trái: thương hiệu trên mobile + nút chuyển Sáng/Tối */}
        <div className="relative z-10 flex items-center justify-between gap-2">
          <div data-login-mark className="flex items-center gap-2.5 lg:hidden">
            <span className="icon-chip h-10 w-10 bg-gradient-to-br from-primary to-accent text-primary-foreground shadow-sm">
              <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="flex flex-col leading-tight">
              <span className="text-h3 font-bold text-foreground">ExamCollect</span>
              <span className="text-caption text-muted-foreground">
                Thu bài &amp; Chấm điểm thông minh
              </span>
            </div>
          </div>
          <div className="hidden lg:block" />
          <ThemeToggle />
        </div>

        {/* Khối form căn giữa */}
        <div className="relative z-10 mx-auto my-8 flex w-full max-w-md flex-col gap-6">
          <Card data-login-card className="w-full border-border bg-surface shadow-lg">
            <CardHeader className="space-y-2 pb-4">
              <div className="inline-flex w-fit items-center gap-1.5 rounded-full bg-primary-subtle px-2.5 py-0.5 text-caption font-semibold text-primary">
                <Lock className="h-3 w-3" aria-hidden="true" />
                Cổng Giảng viên &amp; Quản trị viên
              </div>
              <h1 className="text-h1 text-foreground">
                Đăng nhập
              </h1>
              <CardDescription>
                Dùng tài khoản do quản trị viên khoa cấp cho bạn.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                <div data-login-row className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="sr-only">Địa chỉ email đăng nhập</span>
                    {hasSavedEmail && (
                      <button
                        type="button"
                        onClick={clearSavedEmail}
                        className="ml-auto text-caption font-medium text-muted-foreground transition-colors hover:text-foreground"
                      >
                        Xóa email đã lưu
                      </button>
                    )}
                  </div>
                  <FormField id="email" label="Email">
                    <div className="relative">
                      <Mail
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        id="email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="ten.ban@truong.edu.vn"
                        className="pl-9"
                        required
                      />
                    </div>
                  </FormField>
                </div>

                <div data-login-row className="space-y-1">
                  <FormField id="password" label="Mật khẩu">
                    <div className="relative">
                      <KeyRound
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        id="password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Nhập mật khẩu được cấp"
                        onKeyUp={handlePasswordKey}
                        onKeyDown={handlePasswordKey}
                        onBlur={() => setCapsLockOn(false)}
                        className="pl-9 pr-10"
                        required
                      />
                      {/* type="button" is load-bearing: inside a <form> a bare
                          <button> defaults to type="submit", so revealing the
                          password would submit the form. */}
                      <button
                        type="button"
                        onClick={() => setShowPassword((visible) => !visible)}
                        aria-pressed={showPassword}
                        aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                        title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground transition-colors duration-200 ease-smooth hover:text-foreground"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </FormField>
                  {capsLockOn && (
                    <p
                      role="status"
                      className="inline-flex items-center gap-1 rounded-md bg-warning-subtle px-2 py-0.5 text-caption font-semibold text-warning-strong"
                    >
                      <ArrowBigUpDash className="h-3.5 w-3.5" aria-hidden="true" />
                      Đang bật Caps Lock
                    </p>
                  )}
                </div>

                <div data-login-row className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <label className="flex cursor-pointer items-center gap-2 text-small text-muted-foreground select-none">
                    <input
                      type="checkbox"
                      checked={rememberEmail}
                      onChange={(e) => setRememberEmail(e.target.checked)}
                      className="h-4 w-4 rounded border-border accent-accent-strong"
                    />
                    <span>Ghi nhớ email trên máy này</span>
                  </label>
                  <ForgotPasswordDialog />
                </div>

                {/* Deliberately vague about which half was wrong: telling a
                    stranger "email đúng, sai mật khẩu" confirms that the
                    address is a real account here. */}
                {error && (
                  <Alert variant="destructive">
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                )}

                <div data-login-row className="pt-1">
                  <Button type="submit" size="lg" className="w-full" loading={pending}>
                    {pending ? (
                      'Đang đăng nhập…'
                    ) : (
                      <>
                        Đăng nhập
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <p className="flex items-center justify-center gap-2 text-center text-small text-muted-foreground">
            <ShieldCheck className="h-4 w-4 shrink-0 text-accent-strong" aria-hidden="true" />
            Chưa có tài khoản? Liên hệ quản trị viên khoa để được cấp.
          </p>
        </div>

        <div className="hidden lg:block" />
      </section>

      {/* Cột phải: Banner thương hiệu & xem trước hệ thống */}
      <LoginShowcasePanel />
    </main>
  );
}
