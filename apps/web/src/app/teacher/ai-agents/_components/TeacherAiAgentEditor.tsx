'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Gauge,
  Layers,
  Play,
  Save,
  Sparkles,
  Wrench,
  XCircle,
} from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useDryRunTeacherAiAgent } from '@/hooks/useTeacherAiAgents';
import type {
  CreateTeacherAiAgentInput,
  TeacherAgentDeliverableType,
  TeacherAgentPipeline,
  TeacherAgentSkillId,
  TeacherAgentTool,
  TeacherAiAgentMetaResponse,
  TeacherAiAgentView,
} from '@/lib/api/teacher-ai-agents';

const TOOL_LABELS: Record<TeacherAgentTool, { label: string; hint: string }> = {
  sandbox_exec: { label: 'Sandbox thực thi test', hint: 'Biên dịch & chạy test case an toàn' },
  read_files: { label: 'Đọc mã nguồn & tài liệu', hint: 'Duyệt cây thư mục và nội dung bài nộp' },
  static_lint: { label: 'Phân tích tĩnh (Lint)', hint: 'Kiểm tra cảnh báo biên dịch & chuẩn mã' },
  rubric_check: { label: 'Đối chiếu Rubric', hint: 'Ánh xạ bằng chứng với từng tiêu chí điểm' },
};

const PIPELINE_LABELS: Record<TeacherAgentPipeline, string> = {
  investigator: 'Investigator (Điều tra + Sandbox)',
  advocate: 'Advocate (Phản biện mù)',
  one_shot: 'One-Shot (Chấm nhanh 1 lượt)',
};

const DELIVERABLE_LABELS: Record<TeacherAgentDeliverableType, string> = {
  code_project: 'Mã nguồn / Dự án lập trình',
  document: 'Tài liệu / Báo cáo / Tự luận',
  mixed: 'Hỗn hợp (Mã nguồn + Báo cáo)',
};

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export interface TeacherAiAgentEditorProps {
  mode: 'create' | 'edit';
  meta: TeacherAiAgentMetaResponse;
  initialAgent?: TeacherAiAgentView | null;
  clonedFromId?: string | null;
  isSubmitting: boolean;
  submitError: string | null;
  onSubmit: (payload: CreateTeacherAiAgentInput) => void;
}

export function TeacherAiAgentEditor({
  mode,
  meta,
  initialAgent,
  clonedFromId,
  isSubmitting,
  submitError,
  onSubmit,
}: TeacherAiAgentEditorProps) {
  const defaultPrimary = meta.models[0]?.model ?? 'occ/claude-sonnet-5';
  const defaultFallback = meta.models[1]?.model ?? '';

  const [name, setName] = useState(
    initialAgent
      ? mode === 'create'
        ? `${initialAgent.name} (Bản sao)`
        : initialAgent.name
      : '',
  );
  const [slug, setSlug] = useState(
    initialAgent
      ? mode === 'create'
        ? `${initialAgent.slug}-custom`
        : initialAgent.slug
      : '',
  );
  const [slugTouched, setSlugTouched] = useState(Boolean(initialAgent));
  const [role, setRole] = useState(initialAgent?.role ?? '');
  const [courseName, setCourseName] = useState(initialAgent?.courseName ?? '');
  const [deliverableType, setDeliverableType] = useState<TeacherAgentDeliverableType>(
    initialAgent?.deliverableType ?? 'code_project',
  );
  const [pipeline, setPipeline] = useState<TeacherAgentPipeline>(
    initialAgent?.pipeline ?? 'investigator',
  );
  const [primaryModel, setPrimaryModel] = useState(
    initialAgent?.primaryModel ?? defaultPrimary,
  );
  const [fallbackModel, setFallbackModel] = useState(
    initialAgent?.fallbackModel ?? defaultFallback,
  );
  const [systemPrompt, setSystemPrompt] = useState(
    initialAgent?.systemPrompt ?? meta.promptTemplates[1]?.prompt ?? '',
  );
  const [confidenceThreshold, setConfidenceThreshold] = useState(
    initialAgent?.confidenceThreshold ?? 0.88,
  );
  const [tools, setTools] = useState<TeacherAgentTool[]>(
    initialAgent?.tools ?? ['sandbox_exec', 'read_files', 'rubric_check'],
  );
  const [skills, setSkills] = useState<TeacherAgentSkillId[]>(
    initialAgent?.skills ?? [],
  );
  const [maxTokens, setMaxTokens] = useState(
    Math.min(initialAgent?.budget.maxTokens ?? 100_000, meta.budgetCeiling.maxTokens),
  );
  const [maxRounds, setMaxRounds] = useState(
    Math.min(initialAgent?.budget.maxRounds ?? 8, meta.budgetCeiling.maxRounds),
  );
  const [maxToolCalls, setMaxToolCalls] = useState(
    Math.min(initialAgent?.budget.maxToolCalls ?? 12, meta.budgetCeiling.maxToolCalls),
  );
  const [maxWallSec, setMaxWallSec] = useState(
    Math.min(initialAgent?.budget.maxWallSec ?? 180, meta.budgetCeiling.maxWallSec),
  );
  const [enabled, setEnabled] = useState(initialAgent?.enabled ?? true);
  const [validationError, setValidationError] = useState<string | null>(null);

  const dryRun = useDryRunTeacherAiAgent();

  const resolvedSlug = useMemo(
    () => (slugTouched ? slugify(slug) : slugify(name)),
    [slugTouched, slug, name],
  );

  const modelOptions = useMemo(() => {
    const list = [...meta.models];
    const seen = new Set(list.map((m) => m.model));
    for (const candidate of [primaryModel, fallbackModel]) {
      if (candidate && !seen.has(candidate)) {
        list.push({
          tier: 'Hiện tại',
          model: candidate,
          provider: 'Cấu hình',
          inPerMTok: null,
          outPerMTok: null,
        });
        seen.add(candidate);
      }
    }
    return list;
  }, [meta.models, primaryModel, fallbackModel]);

  function toggleTool(tool: TeacherAgentTool) {
    setTools((prev) =>
      prev.includes(tool) ? prev.filter((t) => t !== tool) : [...prev, tool],
    );
  }

  function toggleSkill(skillId: TeacherAgentSkillId) {
    setSkills((prev) =>
      prev.includes(skillId) ? prev.filter((id) => id !== skillId) : [...prev, skillId],
    );
  }

  function handleRunDryRun() {
    dryRun.mutate({
      name: name.trim() || undefined,
      pipeline,
      deliverableType,
      primaryModel,
      fallbackModel: fallbackModel || null,
      systemPrompt,
      confidenceThreshold,
      tools,
      skills,
      budget: { maxTokens, maxRounds, maxToolCalls, maxWallSec },
    });
  }

  function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setValidationError(null);

    if (name.trim().length < 2) {
      setValidationError('Tên AI Agent phải có ít nhất 2 ký tự.');
      return;
    }
    if (role.trim().length < 4) {
      setValidationError('Mô tả vai trò cần ít nhất 4 ký tự.');
      return;
    }
    if (systemPrompt.trim().length < 10) {
      setValidationError('System Prompt cần ít nhất 10 ký tự.');
      return;
    }

    onSubmit({
      name: name.trim(),
      slug: resolvedSlug || undefined,
      role: role.trim(),
      courseName: courseName.trim() || null,
      deliverableType,
      pipeline,
      primaryModel,
      fallbackModel: fallbackModel || null,
      systemPrompt: systemPrompt.trim(),
      confidenceThreshold,
      tools,
      skills,
      budget: { maxTokens, maxRounds, maxToolCalls, maxWallSec },
      enabled,
      clonedFromId: mode === 'create' ? clonedFromId ?? null : undefined,
    });
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      {/* Breadcrumb + Top Actions */}
      <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <nav aria-label="Đường dẫn" className="mb-1 flex items-center gap-1.5 text-caption text-muted-foreground">
            <Link href="/teacher/ai-agents" className="font-medium hover:text-foreground">
              AI Agent chấm bài
            </Link>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="font-semibold text-foreground">
              {mode === 'create' ? 'Tạo mới' : `Chỉnh sửa · ${initialAgent?.slug ?? ''}`}
            </span>
          </nav>
          <h1 className="text-h1 text-foreground">
            {mode === 'create' ? 'Tạo AI Agent chấm bài mới' : `Chỉnh sửa: ${initialAgent?.name}`}
          </h1>
          <p className="mt-1 text-small text-muted-foreground">
            Cấu hình vai trò, model LLM, system prompt và giới hạn tài nguyên trong trần hệ thống Admin cấp phép.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" asChild>
            <Link href="/teacher/ai-agents">
              <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Quay lại danh sách
            </Link>
          </Button>
          <Button type="submit" form="teacher-ai-agent-form" disabled={isSubmitting}>
            <Save className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {isSubmitting ? 'Đang lưu…' : mode === 'create' ? 'Tạo AI Agent' : 'Lưu thay đổi'}
          </Button>
        </div>
      </div>

      {(validationError || submitError) && (
        <Alert variant="destructive">
          <AlertDescription>{validationError ?? submitError}</AlertDescription>
        </Alert>
      )}

      {/* 2-Column Dedicated Page Layout (8/12 Form + 4/12 Sticky Live Summary & Dry-Run) */}
      <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
        <form
          id="teacher-ai-agent-form"
          onSubmit={handleFormSubmit}
          className="flex flex-col gap-5 lg:col-span-8"
        >
          {/* Section 1: Identity & Scope */}
          <section className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
              <Bot className="h-4 w-4 text-accent-strong" aria-hidden="true" />
              <h2 className="text-h3 text-foreground">1. Định danh &amp; Phạm vi áp dụng</h2>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="field-name" className="mb-1.5 block text-small font-medium text-foreground">
                  Tên AI Agent <span className="text-destructive">*</span>
                </label>
                <input
                  id="field-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ví dụ: Giám khảo CTDL & Giải thuật (C/C++)"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-small text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label htmlFor="field-slug" className="mb-1.5 block text-small font-medium text-foreground">
                  Mã định danh (Slug)
                </label>
                <input
                  id="field-slug"
                  type="text"
                  value={slugTouched ? slug : resolvedSlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value);
                  }}
                  placeholder="ctdl-strict-c"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-small text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label htmlFor="field-course" className="mb-1.5 block text-small font-medium text-foreground">
                  Học phần áp dụng
                </label>
                <input
                  id="field-course"
                  type="text"
                  list="teacher-courses-list"
                  value={courseName}
                  onChange={(e) => setCourseName(e.target.value)}
                  placeholder="Để trống = Tất cả môn của tôi"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-small text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
                <datalist id="teacher-courses-list">
                  {meta.courses.map((course) => (
                    <option key={course} value={course} />
                  ))}
                </datalist>
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="field-role" className="mb-1.5 block text-small font-medium text-foreground">
                  Mô tả vai trò ngắn gọn <span className="text-destructive">*</span>
                </label>
                <input
                  id="field-role"
                  type="text"
                  required
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="Ví dụ: Chấm chặt độ phức tạp O(n log n), kiểm tra con trỏ & rò rỉ bộ nhớ"
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-small text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label htmlFor="field-deliverable" className="mb-1.5 block text-small font-medium text-foreground">
                  Loại bài nộp mục tiêu
                </label>
                <select
                  id="field-deliverable"
                  value={deliverableType}
                  onChange={(e) => setDeliverableType(e.target.value as TeacherAgentDeliverableType)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-small text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  {(Object.keys(DELIVERABLE_LABELS) as TeacherAgentDeliverableType[]).map((key) => (
                    <option key={key} value={key}>
                      {DELIVERABLE_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end">
                <label className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-border bg-surface-2 px-3 py-2 text-small">
                  <span className="font-medium text-foreground">Cho phép chọn khi chấm bài</span>
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                </label>
              </div>
            </div>
          </section>

          {/* Section 2: Pipeline & LLM Models */}
          <section className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <div className="mb-4 flex items-center gap-2">
              <Cpu className="h-4 w-4 text-accent-strong" aria-hidden="true" />
              <h2 className="text-h3 text-foreground">2. Pipeline &amp; Model LLM</h2>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="field-pipeline" className="mb-1.5 block text-small font-medium text-foreground">
                  Kiến trúc Pipeline
                </label>
                <select
                  id="field-pipeline"
                  value={pipeline}
                  onChange={(e) => setPipeline(e.target.value as TeacherAgentPipeline)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-small text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  {(Object.keys(PIPELINE_LABELS) as TeacherAgentPipeline[]).map((key) => (
                    <option key={key} value={key}>
                      {PIPELINE_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="field-primary-model" className="mb-1.5 block text-small font-medium text-foreground">
                  Model chính (LLM) <span className="text-destructive">*</span>
                </label>
                <select
                  id="field-primary-model"
                  value={primaryModel}
                  onChange={(e) => setPrimaryModel(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-caption text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  {modelOptions.map((m) => (
                    <option key={m.model} value={m.model}>
                      {m.model} ({m.tier})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="field-fallback-model" className="mb-1.5 block text-small font-medium text-foreground">
                  Model dự phòng (Fallback)
                </label>
                <select
                  id="field-fallback-model"
                  value={fallbackModel}
                  onChange={(e) => setFallbackModel(e.target.value)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-caption text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                >
                  <option value="">Không dùng model dự phòng</option>
                  {modelOptions.map((m) => (
                    <option key={m.model} value={m.model}>
                      {m.model} ({m.tier})
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <div className="mb-1.5 flex items-center justify-between text-small">
                  <label htmlFor="field-confidence" className="font-medium text-foreground">
                    Ngưỡng tin cậy tự chốt (Confidence Threshold)
                  </label>
                  <span className="font-mono text-caption font-semibold text-accent-strong">
                    {confidenceThreshold.toFixed(2)}
                  </span>
                </div>
                <input
                  id="field-confidence"
                  type="range"
                  min={0.5}
                  max={0.99}
                  step={0.01}
                  value={confidenceThreshold}
                  onChange={(e) => setConfidenceThreshold(Number(e.target.value))}
                  className="w-full accent-primary"
                />
                <p className="mt-1 text-caption text-muted-foreground">
                  Bài có độ tin cậy thấp hơn ngưỡng này sẽ được gắn cờ để giảng viên duyệt thủ công.
                </p>
              </div>
            </div>
          </section>

          {/* Section 3: System Prompt & Tools */}
          <section className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-accent-strong" aria-hidden="true" />
                <h2 className="text-h3 text-foreground">3. Chỉ dẫn chấm bài (System Prompt) &amp; Công cụ</h2>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {meta.promptTemplates.map((tpl) => (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => setSystemPrompt(tpl.prompt)}
                    className="rounded-md border border-border bg-surface-2 px-2.5 py-1 text-caption font-medium text-foreground hover:bg-accent-subtle hover:text-accent-strong"
                  >
                    Mẫu: {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="field-prompt" className="mb-1.5 block text-small font-medium text-foreground">
                  System Prompt <span className="text-destructive">*</span>
                </label>
                <textarea
                  id="field-prompt"
                  rows={5}
                  required
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  placeholder="Nhập hướng dẫn chấm bài, tiêu chí ưu tiên và yêu cầu trích dẫn bằng chứng..."
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-small text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
                <p className="mt-1.5 text-caption text-muted-foreground">
                  Chỉ dẫn này và các kỹ năng chọn bên dưới sẽ được nối thêm vào sau prompt cốt lõi của hệ thống khi chấm (không ghi đè luật bằng chứng sandbox).
                </p>
              </div>

              {meta.availableSkills && meta.availableSkills.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-small font-medium text-foreground">
                      <Layers className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                      <span>Kỹ năng chấm chuyên biệt (Skills theo học phần)</span>
                    </div>
                    <span className="text-caption text-muted-foreground">
                      Đã chọn {skills.length}/{meta.availableSkills.length}
                    </span>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {meta.availableSkills.map((skill) => {
                      const checked = skills.includes(skill.id);
                      return (
                        <label
                          key={skill.id}
                          className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-small transition-colors ${
                            checked
                              ? 'border-primary/40 bg-accent-subtle/50'
                              : 'border-border bg-background hover:bg-surface-2'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSkill(skill.id)}
                            className="mt-0.5 h-4 w-4 accent-primary"
                          />
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-foreground">{skill.label}</span>
                              <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                {skill.category}
                              </span>
                            </span>
                            <span className="mt-0.5 block text-caption text-muted-foreground">
                              {skill.summary}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <div className="mb-2 flex items-center gap-1.5 text-small font-medium text-foreground">
                  <Wrench className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>Công cụ được phép kích hoạt</span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {meta.allowedTools.map((tool) => {
                    const checked = tools.includes(tool);
                    const info = TOOL_LABELS[tool];
                    return (
                      <label
                        key={tool}
                        className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-small transition-colors ${
                          checked
                            ? 'border-primary/40 bg-accent-subtle/50'
                            : 'border-border bg-background hover:bg-surface-2'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTool(tool)}
                          className="mt-0.5 h-4 w-4 accent-primary"
                        />
                        <span>
                          <span className="block font-medium text-foreground">{info.label}</span>
                          <span className="block text-caption text-muted-foreground">{info.hint}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Section 4: Budget Ceiling */}
          <section className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Gauge className="h-4 w-4 text-accent-strong" aria-hidden="true" />
                <h2 className="text-h3 text-foreground">4. Giới hạn tài nguyên (InvestigationBudget)</h2>
              </div>
              <span className="text-caption text-muted-foreground">
                Không vượt trần Admin cấp phép
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="field-max-tokens" className="mb-1 flex justify-between text-small font-medium text-foreground">
                  <span>Trần Token / bài</span>
                  <span className="text-caption text-muted-foreground">
                    Tối đa {meta.budgetCeiling.maxTokens.toLocaleString('vi-VN')}
                  </span>
                </label>
                <input
                  id="field-max-tokens"
                  type="number"
                  min={1000}
                  max={meta.budgetCeiling.maxTokens}
                  step={1000}
                  value={maxTokens}
                  onChange={(e) => setMaxTokens(Number(e.target.value))}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-small text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label htmlFor="field-max-rounds" className="mb-1 flex justify-between text-small font-medium text-foreground">
                  <span>Số vòng suy luận tối đa</span>
                  <span className="text-caption text-muted-foreground">
                    Tối đa {meta.budgetCeiling.maxRounds}
                  </span>
                </label>
                <input
                  id="field-max-rounds"
                  type="number"
                  min={1}
                  max={meta.budgetCeiling.maxRounds}
                  value={maxRounds}
                  onChange={(e) => setMaxRounds(Number(e.target.value))}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-small text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label htmlFor="field-max-tools" className="mb-1 flex justify-between text-small font-medium text-foreground">
                  <span>Số lượt gọi Tool tối đa</span>
                  <span className="text-caption text-muted-foreground">
                    Tối đa {meta.budgetCeiling.maxToolCalls}
                  </span>
                </label>
                <input
                  id="field-max-tools"
                  type="number"
                  min={0}
                  max={meta.budgetCeiling.maxToolCalls}
                  value={maxToolCalls}
                  onChange={(e) => setMaxToolCalls(Number(e.target.value))}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-small text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>

              <div>
                <label htmlFor="field-max-wall" className="mb-1 flex justify-between text-small font-medium text-foreground">
                  <span>Thời gian tối đa (giây)</span>
                  <span className="text-caption text-muted-foreground">
                    Tối đa {meta.budgetCeiling.maxWallSec}s
                  </span>
                </label>
                <input
                  id="field-max-wall"
                  type="number"
                  min={10}
                  max={meta.budgetCeiling.maxWallSec}
                  value={maxWallSec}
                  onChange={(e) => setMaxWallSec(Number(e.target.value))}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-small text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>
          </section>
        </form>

        {/* Right Sticky Column (4/12): Live Summary & Dry-Run */}
        <aside className="flex flex-col gap-4 lg:sticky lg:top-6 lg:col-span-4">
          <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
            <h2 className="text-small font-semibold text-foreground">Tóm tắt cấu hình trực tiếp</h2>
            <dl className="mt-3 space-y-2.5 text-caption">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Slug</dt>
                <dd className="truncate font-mono font-medium text-foreground">
                  {resolvedSlug || 'chua-nhap'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Pipeline</dt>
                <dd className="font-medium text-foreground">{pipeline}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Model chính</dt>
                <dd className="truncate font-mono text-foreground">{primaryModel}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Dự phòng</dt>
                <dd className="truncate font-mono text-foreground">
                  {fallbackModel || 'Không có'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Học phần</dt>
                <dd className="truncate font-medium text-foreground">
                  {courseName.trim() || 'Tất cả môn của tôi'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Kỹ năng (Skills)</dt>
                <dd className="font-medium text-foreground">
                  {skills.length > 0 ? `${skills.length} kỹ năng` : 'Mặc định'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-muted-foreground">Trần ngân sách</dt>
                <dd className="font-mono text-foreground">
                  {maxTokens.toLocaleString('vi-VN')} tok · {maxRounds} vòng · {maxWallSec}s
                </dd>
              </div>
            </dl>

            <div className="mt-4 border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={handleRunDryRun}
                disabled={dryRun.isPending}
              >
                <Play className="mr-1.5 h-4 w-4" aria-hidden="true" />
                {dryRun.isPending ? 'Đang kiểm tra…' : 'Kiểm tra nhanh cấu hình (Dry-Run)'}
              </Button>

              {dryRun.error && (
                <Alert variant="destructive" className="mt-3">
                  <AlertDescription>{dryRun.error.message}</AlertDescription>
                </Alert>
              )}

              {dryRun.data && (
                <div className="mt-3 space-y-2.5 rounded-lg border border-border bg-surface-2 p-3">
                  <div className="flex items-center justify-between text-caption">
                    <span className="font-semibold text-foreground">
                      {dryRun.data.valid ? 'Cấu hình hợp lệ' : 'Cần sửa lỗi cấu hình'}
                    </span>
                    <span className="font-mono text-muted-foreground">
                      ~{dryRun.data.estimatedTokensPerSubmission.toLocaleString('vi-VN')} tok/bài
                      {dryRun.data.estimatedCostUsdPerSubmission !== null
                        ? ` · ~$${dryRun.data.estimatedCostUsdPerSubmission.toFixed(4)}`
                        : ''}
                    </span>
                  </div>
                  <ul className="space-y-1.5 text-caption">
                    {dryRun.data.checks.map((item) => (
                      <li key={item.code} className="flex items-start gap-2">
                        {item.severity === 'ok' && (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
                        )}
                        {item.severity === 'warn' && (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                        )}
                        {item.severity === 'error' && (
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" aria-hidden="true" />
                        )}
                        <span className="text-foreground">{item.message}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
