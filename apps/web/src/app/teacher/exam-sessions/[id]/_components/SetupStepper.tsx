'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SETUP_STEPS, stepIndex } from './setup-steps';
import type { SetupStepId } from './setup-draft';

const SCROLL_EDGE_EPSILON = 4;

export function SetupStepper({
  step,
  onStepChange,
  isDirty,
  errorStep,
}: {
  step: SetupStepId;
  onStepChange: (step: SetupStepId) => void;
  isDirty: (step: SetupStepId) => boolean;
  errorStep: SetupStepId | null;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);
  const [scrollHints, setScrollHints] = useState({ left: false, right: false });

  const updateScrollHints = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScrollLeft = el.scrollWidth - el.clientWidth;
    if (maxScrollLeft <= SCROLL_EDGE_EPSILON) {
      setScrollHints((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      return;
    }
    const left = el.scrollLeft > SCROLL_EDGE_EPSILON;
    const right = el.scrollLeft < maxScrollLeft - SCROLL_EDGE_EPSILON;
    setScrollHints((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    currentRef.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    updateScrollHints();
  }, [step, updateScrollHints]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollHints();

    const onScroll = () => updateScrollHints();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', updateScrollHints);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(updateScrollHints);
      observer.observe(el);
    }

    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', updateScrollHints);
      observer?.disconnect();
    };
  }, [updateScrollHints]);

  const activeIndex = Math.max(0, stepIndex(step));
  const hasHorizontalOverflow = scrollHints.left || scrollHints.right;

  function scrollStepsBy(delta: number) {
    scrollRef.current?.scrollBy?.({ left: delta, behavior: 'smooth' });
  }

  return (
    <nav aria-label="Các bước thiết lập" className="sticky top-0 z-10 bg-background/95 py-1 backdrop-blur">
      <div className="flex items-center justify-between gap-2 px-1 pb-1 text-caption text-muted-foreground sm:hidden">
        <span className="tabular-nums font-medium text-foreground">
          Bước {activeIndex + 1}/{SETUP_STEPS.length}
        </span>
        {hasHorizontalOverflow ? (
          <div className="flex items-center gap-1">
            <span>Vuốt để xem thêm</span>
            <button
              type="button"
              aria-label="Cuộn sang bước trước"
              disabled={!scrollHints.left}
              onClick={() => scrollStepsBy(-180)}
              className="grid h-8 w-8 place-items-center rounded border border-border bg-surface text-foreground transition-colors hover:bg-surface-2 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Cuộn sang bước sau"
              disabled={!scrollHints.right}
              onClick={() => scrollStepsBy(180)}
              className="grid h-8 w-8 place-items-center rounded border border-border bg-surface text-foreground transition-colors hover:bg-surface-2 disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>

      <div className="relative">
        <div ref={scrollRef} className="overflow-x-auto">
          <ol className="flex w-max min-w-full gap-1">
            {SETUP_STEPS.map((item) => {
              const current = item.id === step;
              const error = errorStep === item.id;
              const dirty = isDirty(item.id);
              const Icon = item.icon;
              return (
                <li key={item.id} className="min-w-max flex-1">
                  <button
                    type="button"
                    aria-current={current ? 'step' : undefined}
                    ref={current ? currentRef : undefined}
                    onClick={() => onStepChange(item.id)}
                    className={cn(
                      'flex w-full items-center gap-2 min-h-10 rounded-md border-b-2 px-3 py-2 text-small font-medium transition-[background-color,color,transform] duration-200 ease-smooth active:translate-y-px',
                      error
                        ? 'border-danger text-danger-strong'
                        : current
                          ? 'border-primary bg-primary-subtle text-primary'
                          : 'border-transparent text-muted-foreground hover:bg-surface-2 hover:text-foreground',
                    )}
                  >
                    <span
                      className={cn(
                        'relative grid h-8 w-8 place-items-center rounded-full',
                        error
                          ? 'bg-danger-subtle text-danger-strong'
                          : current
                            ? 'bg-primary-subtle text-primary'
                            : 'bg-surface-2',
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {error ? (
                        <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-danger" />
                      ) : dirty ? (
                        <span className="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-warning" />
                      ) : null}
                    </span>
                    <span className="whitespace-nowrap">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>

        {scrollHints.left ? (
          <div
            data-scroll-hint="left"
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-background to-transparent"
          />
        ) : null}
        {scrollHints.right ? (
          <div
            data-scroll-hint="right"
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent"
          />
        ) : null}
      </div>
    </nav>
  );
}
