import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  AiAgentsService,
  type InvestigationBudgetConfig,
  type LlmModelTier,
} from '../../admin/ai-agents.service';
import { GradingPipelineConfigEntity } from '../../admin/entities/grading-pipeline-config.entity';
import { ClassEntity } from '../../course/entities/class.entity';
import { ExamSessionEntity } from '../../exam-session/entities/exam-session.entity';
import {
  TEACHER_AGENT_ALLOWED_TOOLS,
  TeacherAiAgentEntity,
  type TeacherAgentDeliverableType,
  type TeacherAgentPipeline,
  type TeacherAgentTool,
} from '../entities/teacher-ai-agent.entity';
import {
  CreateTeacherAiAgentDto,
  DryRunTeacherAiAgentDto,
  ListTeacherAiAgentsQueryDto,
  TeacherAgentBudgetDto,
  UpdateTeacherAiAgentDto,
} from './teacher-ai-agents.dto';
import {
  GRADING_SKILL_OPTIONS,
  type GradingSkillId,
  type GradingSkillOption,
} from './grading-skills';

export type TeacherAgentScope = 'system' | 'custom';

export interface TeacherAiAgentView {
  id: string;
  slug: string;
  name: string;
  role: string;
  scope: TeacherAgentScope;
  courseName: string | null;
  deliverableType: TeacherAgentDeliverableType;
  pipeline: TeacherAgentPipeline;
  primaryModel: string;
  fallbackModel: string | null;
  systemPrompt: string;
  confidenceThreshold: number;
  tools: TeacherAgentTool[];
  skills: GradingSkillId[];
  budget: {
    maxTokens: number;
    maxRounds: number;
    maxToolCalls: number;
    maxWallSec: number;
  };
  enabled: boolean;
  attachedSessions: number;
  clonedFromId: string | null;
  updatedAt: string | null;
}

export interface TeacherAiAgentsListResponse {
  summary: {
    total: number;
    customCount: number;
    systemCount: number;
    activeCount: number;
    attachedSessionsTotal: number;
  };
  items: TeacherAiAgentView[];
}

export interface TeacherAiAgentPromptTemplate {
  key: string;
  label: string;
  prompt: string;
}

export interface TeacherAiAgentMetaResponse {
  models: LlmModelTier[];
  courses: string[];
  budgetCeiling: {
    maxTokens: number;
    maxRounds: number;
    maxToolCalls: number;
    maxWallSec: number;
  };
  allowedTools: readonly TeacherAgentTool[];
  availableSkills: readonly GradingSkillOption[];
  promptTemplates: TeacherAiAgentPromptTemplate[];
}

export interface DryRunCheckItem {
  code: string;
  severity: 'ok' | 'warn' | 'error';
  message: string;
}

export interface TeacherAiAgentDryRunResponse {
  valid: boolean;
  checks: DryRunCheckItem[];
  estimatedTokensPerSubmission: number;
  estimatedCostUsdPerSubmission: number | null;
}

const SYSTEM_AGENT_IDS = new Set(['sys-investigator', 'sys-advocate', 'sys-one-shot']);

const PROMPT_TEMPLATES: readonly TeacherAiAgentPromptTemplate[] = [
  {
    key: 'strict',
    label: 'Chấm chặt kỹ thuật',
    prompt:
      'Kiểm tra nghiêm ngặt độ phức tạp thuật toán, trường hợp biên và quản lý bộ nhớ. Mọi lỗi trừ điểm phải trích dẫn đúng file, dòng mã và kết quả test sandbox.',
  },
  {
    key: 'balanced',
    label: 'Chấm cân bằng (khuyến nghị)',
    prompt:
      'Đọc cấu trúc bài nộp, chạy bộ test chuẩn trong sandbox và đối chiếu từng tiêu chí rubric. Ghi nhận điểm thành phần cho các phần giải đúng một phần.',
  },
  {
    key: 'rubric_essay',
    label: 'Chấm báo cáo / tự luận',
    prompt:
      'Đối chiếu nội dung bài làm với từng tiêu chí rubric và đáp án mẫu. Trích dẫn nguyên văn đoạn bài làm làm bằng chứng, tránh suy diễn ngoài nội dung nộp.',
  },
];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeAgentSlug(raw: string): string {
  const ascii = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
  const slug = ascii
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return slug || 'custom-agent';
}

@Injectable()
export class TeacherAiAgentsService {
  constructor(
    @InjectRepository(TeacherAiAgentEntity)
    private readonly agents: Repository<TeacherAiAgentEntity>,
    @InjectRepository(ExamSessionEntity)
    private readonly sessions: Repository<ExamSessionEntity>,
    @InjectRepository(ClassEntity)
    private readonly classes: Repository<ClassEntity>,
    @InjectRepository(GradingPipelineConfigEntity)
    private readonly pipelineConfigs: Repository<GradingPipelineConfigEntity>,
    private readonly adminAiAgents: AiAgentsService,
  ) {}

  async listForTeacher(
    teacherId: string,
    query: ListTeacherAiAgentsQueryDto = {},
  ): Promise<TeacherAiAgentsListResponse> {
    const [systemItems, customRows, attachRows] = await Promise.all([
      this.buildSystemAgentViews(),
      this.agents.find({
        where: { ownerId: teacherId },
        order: { updatedAt: 'DESC', createdAt: 'DESC' },
      }),
      this.sessions
        .createQueryBuilder('s')
        .select('s.ai_agent_id', 'agentId')
        .addSelect('COUNT(*)', 'cnt')
        .where('s.teacher_id = :teacherId', { teacherId })
        .andWhere('s.ai_agent_id IS NOT NULL')
        .groupBy('s.ai_agent_id')
        .getRawMany<{ agentId: string; cnt: string }>(),
    ]);

    const attachedByAgent = new Map<string, number>();
    for (const row of attachRows) {
      if (row.agentId) attachedByAgent.set(row.agentId, Number(row.cnt) || 0);
    }

    const customItems = customRows.map((row) =>
      this.toView(row, attachedByAgent.get(row.id) ?? 0),
    );
    const allItems = [...customItems, ...systemItems];

    const summary = {
      total: allItems.length,
      customCount: customItems.length,
      systemCount: systemItems.length,
      activeCount: allItems.filter((a) => a.enabled).length,
      attachedSessionsTotal: customItems.reduce((acc, a) => acc + a.attachedSessions, 0),
    };

    const scope = query.scope ?? 'all';
    const pipeline = query.pipeline ?? 'all';
    const search = query.search?.trim().toLowerCase() ?? '';

    const filtered = allItems.filter((item) => {
      if (scope !== 'all' && item.scope !== scope) return false;
      if (pipeline !== 'all' && item.pipeline !== pipeline) return false;
      if (search) {
        const haystack = [
          item.name,
          item.slug,
          item.role,
          item.courseName ?? '',
          item.primaryModel,
          item.fallbackModel ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    return { summary, items: filtered };
  }

  async getMeta(teacherId: string): Promise<TeacherAiAgentMetaResponse> {
    const [models, ceiling, classCourses, sessionCourses] = await Promise.all([
      this.adminAiAgents.listModels(),
      this.adminAiAgents.getSystemBudgetCeiling(),
      this.classes
        .createQueryBuilder('c')
        .select('DISTINCT c.name', 'courseName')
        .where('c.teacher_id = :teacherId', { teacherId })
        .andWhere('c.name IS NOT NULL')
        .getRawMany<{ courseName: string }>(),
      this.sessions
        .createQueryBuilder('s')
        .select('DISTINCT s.course_name', 'courseName')
        .where('s.teacher_id = :teacherId', { teacherId })
        .andWhere('s.course_name IS NOT NULL')
        .getRawMany<{ courseName: string }>(),
    ]);

    const courseSet = new Set<string>();
    for (const row of [...sessionCourses, ...classCourses]) {
      const name = row.courseName?.trim();
      if (name) courseSet.add(name);
    }

    return {
      models,
      courses: Array.from(courseSet).sort((a, b) => a.localeCompare(b, 'vi')),
      budgetCeiling: this.toCeilingSec(ceiling),
      allowedTools: TEACHER_AGENT_ALLOWED_TOOLS,
      availableSkills: GRADING_SKILL_OPTIONS,
      promptTemplates: [...PROMPT_TEMPLATES],
    };
  }

  async getOneForTeacher(id: string, teacherId: string): Promise<TeacherAiAgentView> {
    if (SYSTEM_AGENT_IDS.has(id)) {
      const systemViews = await this.buildSystemAgentViews();
      const found = systemViews.find((item) => item.id === id);
      if (!found) throw new NotFoundException('Không tìm thấy AI Agent mặc định.');
      return found;
    }

    if (!UUID_RE.test(id)) {
      throw new NotFoundException('Không tìm thấy AI Agent.');
    }

    const entity = await this.agents.findOne({ where: { id } });
    if (!entity) throw new NotFoundException('Không tìm thấy AI Agent.');
    if (entity.ownerId !== teacherId) {
      throw new ForbiddenException('Bạn không có quyền truy cập AI Agent này.');
    }

    const attached = await this.sessions.count({
      where: { teacherId, aiAgentId: entity.id },
    });
    return this.toView(entity, attached);
  }

  async createForTeacher(
    teacherId: string,
    dto: CreateTeacherAiAgentDto,
  ): Promise<TeacherAiAgentView> {
    const slug = normalizeAgentSlug(dto.slug?.trim() || dto.name);
    const existing = await this.agents.findOne({ where: { ownerId: teacherId, slug } });
    if (existing) {
      throw new ConflictException(`Mã slug "${slug}" đã tồn tại trong danh sách AI Agent của bạn.`);
    }

    await this.validateModelsAndBudget(dto.primaryModel, dto.fallbackModel ?? null, dto.budget);

    const entity = this.agents.create({
      ownerId: teacherId,
      slug,
      name: dto.name.trim(),
      role: dto.role.trim(),
      courseName: dto.courseName?.trim() || null,
      deliverableType: dto.deliverableType,
      pipeline: dto.pipeline,
      primaryModel: dto.primaryModel.trim(),
      fallbackModel: dto.fallbackModel?.trim() || null,
      systemPrompt: dto.systemPrompt.trim(),
      confidenceThreshold: dto.confidenceThreshold.toFixed(3),
      tools: dto.tools,
      skills: dto.skills ?? [],
      maxTokens: dto.budget.maxTokens,
      maxRounds: dto.budget.maxRounds,
      maxToolCalls: dto.budget.maxToolCalls,
      maxWallSec: dto.budget.maxWallSec,
      enabled: dto.enabled ?? true,
      clonedFromId: dto.clonedFromId?.trim() || null,
    });

    const saved = await this.agents.save(entity);
    return this.toView(saved, 0);
  }

  async updateForTeacher(
    id: string,
    teacherId: string,
    dto: UpdateTeacherAiAgentDto,
  ): Promise<TeacherAiAgentView> {
    if (SYSTEM_AGENT_IDS.has(id)) {
      throw new ForbiddenException(
        'Không thể chỉnh sửa AI Agent mặc định của hệ thống. Hãy nhân bản để tạo phiên bản tùy chỉnh.',
      );
    }
    if (!UUID_RE.test(id)) {
      throw new NotFoundException('Không tìm thấy AI Agent.');
    }

    const entity = await this.agents.findOne({ where: { id } });
    if (!entity) throw new NotFoundException('Không tìm thấy AI Agent.');
    if (entity.ownerId !== teacherId) {
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa AI Agent này.');
    }

    if (dto.slug !== undefined) {
      const nextSlug = normalizeAgentSlug(dto.slug);
      if (nextSlug !== entity.slug) {
        const collision = await this.agents.findOne({
          where: { ownerId: teacherId, slug: nextSlug },
        });
        if (collision && collision.id !== entity.id) {
          throw new ConflictException(
            `Mã slug "${nextSlug}" đã được dùng bởi một AI Agent khác của bạn.`,
          );
        }
        entity.slug = nextSlug;
      }
    }

    const nextPrimary = dto.primaryModel !== undefined ? dto.primaryModel.trim() : entity.primaryModel;
    const nextFallback =
      dto.fallbackModel !== undefined ? (dto.fallbackModel?.trim() || null) : entity.fallbackModel;
    const nextBudget: TeacherAgentBudgetDto = dto.budget ?? {
      maxTokens: entity.maxTokens,
      maxRounds: entity.maxRounds,
      maxToolCalls: entity.maxToolCalls,
      maxWallSec: entity.maxWallSec,
    };

    if (
      dto.primaryModel !== undefined ||
      dto.fallbackModel !== undefined ||
      dto.budget !== undefined
    ) {
      await this.validateModelsAndBudget(nextPrimary, nextFallback, nextBudget);
    }

    if (dto.name !== undefined) entity.name = dto.name.trim();
    if (dto.role !== undefined) entity.role = dto.role.trim();
    if (dto.courseName !== undefined) entity.courseName = dto.courseName?.trim() || null;
    if (dto.deliverableType !== undefined) entity.deliverableType = dto.deliverableType;
    if (dto.pipeline !== undefined) entity.pipeline = dto.pipeline;
    entity.primaryModel = nextPrimary;
    entity.fallbackModel = nextFallback;
    if (dto.systemPrompt !== undefined) entity.systemPrompt = dto.systemPrompt.trim();
    if (dto.confidenceThreshold !== undefined) {
      entity.confidenceThreshold = dto.confidenceThreshold.toFixed(3);
    }
    if (dto.tools !== undefined) entity.tools = dto.tools;
    if (dto.skills !== undefined) entity.skills = dto.skills;
    entity.maxTokens = nextBudget.maxTokens;
    entity.maxRounds = nextBudget.maxRounds;
    entity.maxToolCalls = nextBudget.maxToolCalls;
    entity.maxWallSec = nextBudget.maxWallSec;
    if (dto.enabled !== undefined) entity.enabled = dto.enabled;

    const saved = await this.agents.save(entity);
    const attached = await this.sessions.count({
      where: { teacherId, aiAgentId: saved.id },
    });
    return this.toView(saved, attached);
  }

  async deleteForTeacher(
    id: string,
    teacherId: string,
  ): Promise<{ deleted: true; id: string }> {
    if (SYSTEM_AGENT_IDS.has(id)) {
      throw new ForbiddenException('Không thể xóa AI Agent mặc định của hệ thống.');
    }
    if (!UUID_RE.test(id)) {
      throw new NotFoundException('Không tìm thấy AI Agent.');
    }

    const entity = await this.agents.findOne({ where: { id } });
    if (!entity) throw new NotFoundException('Không tìm thấy AI Agent.');
    if (entity.ownerId !== teacherId) {
      throw new ForbiddenException('Bạn không có quyền xóa AI Agent này.');
    }

    const attachedSessions = await this.sessions.find({
      where: { aiAgentId: entity.id },
      select: { id: true, name: true, code: true },
      take: 5,
    });
    if (attachedSessions.length > 0) {
      const names = attachedSessions.map((s) => `${s.name} (${s.code})`).join(', ');
      throw new ConflictException(
        `AI Agent đang được gắn cho ${attachedSessions.length} phiên thi (${names}). Hãy gỡ khỏi phiên thi hoặc chuyển sang Tạm tắt trước khi xóa.`,
      );
    }

    await this.agents.delete({ id: entity.id, ownerId: teacherId });
    return { deleted: true, id: entity.id };
  }

  async dryRunForTeacher(
    _teacherId: string,
    dto: DryRunTeacherAiAgentDto,
  ): Promise<TeacherAiAgentDryRunResponse> {
    const [models, ceilingRaw] = await Promise.all([
      this.adminAiAgents.listModels(),
      this.adminAiAgents.getSystemBudgetCeiling(),
    ]);
    const ceiling = this.toCeilingSec(ceilingRaw);
    const checks: DryRunCheckItem[] = [];

    const primaryMeta = models.find((m) => m.model === dto.primaryModel.trim());
    if (models.length > 0 && !primaryMeta) {
      checks.push({
        code: 'primary_model_unknown',
        severity: 'error',
        message: `Model chính "${dto.primaryModel}" không nằm trong danh mục LLM được Admin cấp phép.`,
      });
    } else if (primaryMeta?.breakerState === 'open') {
      checks.push({
        code: 'primary_model_breaker_open',
        severity: 'warn',
        message: `Model chính "${primaryMeta.model}" đang mở cầu dao (lỗi gần đây) — khuyến nghị cấu hình model dự phòng.`,
      });
    } else {
      checks.push({
        code: 'primary_model_ok',
        severity: 'ok',
        message: `Model chính "${dto.primaryModel}" sẵn sàng.`,
      });
    }

    if (dto.fallbackModel?.trim()) {
      const fbMeta = models.find((m) => m.model === dto.fallbackModel!.trim());
      if (models.length > 0 && !fbMeta) {
        checks.push({
          code: 'fallback_model_unknown',
          severity: 'error',
          message: `Model dự phòng "${dto.fallbackModel}" không nằm trong danh mục LLM hợp lệ.`,
        });
      } else if (dto.fallbackModel.trim() === dto.primaryModel.trim()) {
        checks.push({
          code: 'fallback_same_as_primary',
          severity: 'warn',
          message: 'Model dự phòng trùng với model chính — sẽ không dự phòng được khi model chính quá tải.',
        });
      }
    }

    if (dto.budget.maxTokens > ceiling.maxTokens) {
      checks.push({
        code: 'budget_tokens_exceeded',
        severity: 'error',
        message: `Trần token (${dto.budget.maxTokens.toLocaleString('vi-VN')}) vượt giới hạn hệ thống (${ceiling.maxTokens.toLocaleString('vi-VN')}).`,
      });
    }
    if (dto.budget.maxRounds > ceiling.maxRounds) {
      checks.push({
        code: 'budget_rounds_exceeded',
        severity: 'error',
        message: `Số vòng tối đa (${dto.budget.maxRounds}) vượt giới hạn hệ thống (${ceiling.maxRounds}).`,
      });
    }
    if (dto.budget.maxToolCalls > ceiling.maxToolCalls) {
      checks.push({
        code: 'budget_tools_exceeded',
        severity: 'error',
        message: `Số lượt gọi tool tối đa (${dto.budget.maxToolCalls}) vượt giới hạn hệ thống (${ceiling.maxToolCalls}).`,
      });
    }
    if (dto.budget.maxWallSec > ceiling.maxWallSec) {
      checks.push({
        code: 'budget_wall_exceeded',
        severity: 'error',
        message: `Thời gian tối đa (${dto.budget.maxWallSec}s) vượt giới hạn hệ thống (${ceiling.maxWallSec}s).`,
      });
    }

    if (dto.pipeline === 'one_shot' && dto.tools.includes('sandbox_exec')) {
      checks.push({
        code: 'oneshot_sandbox_unused',
        severity: 'warn',
        message: 'Pipeline One-Shot chấm trong 1 lượt gọi nên công cụ sandbox_exec sẽ không được kích hoạt.',
      });
    }

    if (dto.systemPrompt.trim().length < 30) {
      checks.push({
        code: 'prompt_too_short',
        severity: 'warn',
        message: 'System prompt khá ngắn — nên bổ sung tiêu chí trích dẫn bằng chứng để giảm sai lệch điểm.',
      });
    }

    if (dto.skills && dto.skills.length > 0) {
      checks.push({
        code: 'skills_attached',
        severity: 'ok',
        message: `Đã gắn ${dto.skills.length} kỹ năng kiểm tra chuyên biệt (sẽ nối vào sau system prompt cốt lõi khi chấm).`,
      });
    }

    const estimatedTokensPerSubmission = Math.min(
      dto.budget.maxTokens,
      Math.round(dto.budget.maxTokens * (dto.pipeline === 'one_shot' ? 0.25 : 0.42)),
    );
    let estimatedCostUsdPerSubmission: number | null = null;
    if (primaryMeta && primaryMeta.inPerMTok !== null && primaryMeta.outPerMTok !== null) {
      const estIn = estimatedTokensPerSubmission * 0.78;
      const estOut = estimatedTokensPerSubmission * 0.22;
      estimatedCostUsdPerSubmission =
        Math.round(
          ((estIn / 1_000_000) * primaryMeta.inPerMTok +
            (estOut / 1_000_000) * primaryMeta.outPerMTok) *
            10_000,
        ) / 10_000;
    }

    const hasError = checks.some((c) => c.severity === 'error');
    if (!hasError) {
      checks.push({
        code: 'budget_ok',
        severity: 'ok',
        message: 'Ngân sách thực thi nằm trong trần hệ thống Admin cho phép.',
      });
    }

    return {
      valid: !hasError,
      checks,
      estimatedTokensPerSubmission,
      estimatedCostUsdPerSubmission,
    };
  }

  async verifyOwnedEnabledAgent(
    agentId: string,
    teacherId: string,
  ): Promise<TeacherAiAgentEntity> {
    const entity = await this.agents.findOne({ where: { id: agentId } });
    if (!entity || entity.ownerId !== teacherId) {
      throw new BadRequestException('AI Agent này không thuộc về chủ phiên thi.');
    }
    if (!entity.enabled) {
      throw new BadRequestException('AI Agent đang tạm tắt — hãy bật lại hoặc chọn agent khác.');
    }
    return entity;
  }

  private async validateModelsAndBudget(
    primaryModel: string,
    fallbackModel: string | null,
    budget: TeacherAgentBudgetDto,
  ): Promise<void> {
    const [models, ceilingRaw] = await Promise.all([
      this.adminAiAgents.listModels(),
      this.adminAiAgents.getSystemBudgetCeiling(),
    ]);
    const ceiling = this.toCeilingSec(ceilingRaw);

    if (models.length > 0) {
      const allowed = new Set(models.map((m) => m.model));
      if (!allowed.has(primaryModel)) {
        throw new BadRequestException(
          `Model chính "${primaryModel}" không nằm trong danh mục LLM của hệ thống.`,
        );
      }
      if (fallbackModel && !allowed.has(fallbackModel)) {
        throw new BadRequestException(
          `Model dự phòng "${fallbackModel}" không nằm trong danh mục LLM của hệ thống.`,
        );
      }
    }

    if (budget.maxTokens > ceiling.maxTokens) {
      throw new BadRequestException(
        `Trần token (${budget.maxTokens}) vượt giới hạn hệ thống (${ceiling.maxTokens}).`,
      );
    }
    if (budget.maxRounds > ceiling.maxRounds) {
      throw new BadRequestException(
        `Số vòng tối đa (${budget.maxRounds}) vượt giới hạn hệ thống (${ceiling.maxRounds}).`,
      );
    }
    if (budget.maxToolCalls > ceiling.maxToolCalls) {
      throw new BadRequestException(
        `Số lượt gọi tool tối đa (${budget.maxToolCalls}) vượt giới hạn hệ thống (${ceiling.maxToolCalls}).`,
      );
    }
    if (budget.maxWallSec > ceiling.maxWallSec) {
      throw new BadRequestException(
        `Thời gian tối đa (${budget.maxWallSec}s) vượt giới hạn hệ thống (${ceiling.maxWallSec}s).`,
      );
    }
  }

  private async buildSystemAgentViews(): Promise<TeacherAiAgentView[]> {
    const [models, ceilingRaw, configs] = await Promise.all([
      this.adminAiAgents.listModels(),
      this.adminAiAgents.getSystemBudgetCeiling(),
      this.pipelineConfigs.find({ where: { scopeType: 'global' } }),
    ]);

    const ceiling = this.toCeilingSec(ceilingRaw);
    const defaultPrimary = models[0]?.model ?? 'occ/claude-sonnet-5';
    const defaultFallback = models[1]?.model ?? defaultPrimary;

    const byDeliverable = new Map(configs.map((c) => [c.deliverableType, c]));
    const codeCfg = byDeliverable.get('code_project');
    const docCfg = byDeliverable.get('document');
    const imgCfg = byDeliverable.get('image');

    return [
      {
        id: 'sys-investigator',
        slug: 'investigator',
        name: 'Investigator Agent',
        role: 'Điều tra mã nguồn, chạy test sandbox & tổng hợp bằng chứng',
        scope: 'system',
        courseName: null,
        deliverableType: 'code_project',
        pipeline: 'investigator',
        primaryModel: codeCfg?.primaryModel || defaultPrimary,
        fallbackModel: codeCfg?.escalationModel ?? defaultFallback,
        systemPrompt: PROMPT_TEMPLATES[1].prompt,
        confidenceThreshold: codeCfg?.confidenceThreshold
          ? Number(codeCfg.confidenceThreshold)
          : 0.88,
        tools: ['sandbox_exec', 'read_files', 'rubric_check'],
        skills: [],
        budget: ceiling,
        enabled: true,
        attachedSessions: 0,
        clonedFromId: null,
        updatedAt: codeCfg?.updatedAt?.toISOString() ?? null,
      },
      {
        id: 'sys-advocate',
        slug: 'advocate',
        name: 'Advocate Agent',
        role: 'Phản biện mù rubric & đối soát sai lệch chấm điểm',
        scope: 'system',
        courseName: null,
        deliverableType: 'document',
        pipeline: 'advocate',
        primaryModel: docCfg?.primaryModel || defaultPrimary,
        fallbackModel: docCfg?.escalationModel ?? defaultFallback,
        systemPrompt:
          'Đánh giá độc lập lại điểm số và bằng chứng của Investigator, phát hiện các điểm trừ thiếu thuyết phục hoặc bỏ sót phần làm đúng.',
        confidenceThreshold: docCfg?.confidenceThreshold
          ? Number(docCfg.confidenceThreshold)
          : 0.85,
        tools: ['read_files', 'rubric_check'],
        skills: [],
        budget: {
          maxTokens: Math.min(90_000, ceiling.maxTokens),
          maxRounds: Math.min(6, ceiling.maxRounds),
          maxToolCalls: Math.min(8, ceiling.maxToolCalls),
          maxWallSec: Math.min(120, ceiling.maxWallSec),
        },
        enabled: true,
        attachedSessions: 0,
        clonedFromId: null,
        updatedAt: docCfg?.updatedAt?.toISOString() ?? null,
      },
      {
        id: 'sys-one-shot',
        slug: 'one-shot',
        name: 'One-Shot Grader',
        role: 'Chấm nhanh một lượt & dự phòng khi pipeline chính vượt ngưỡng',
        scope: 'system',
        courseName: null,
        deliverableType: 'mixed',
        pipeline: 'one_shot',
        primaryModel: imgCfg?.primaryModel || defaultPrimary,
        fallbackModel: imgCfg?.escalationModel ?? defaultFallback,
        systemPrompt: PROMPT_TEMPLATES[2].prompt,
        confidenceThreshold: imgCfg?.confidenceThreshold
          ? Number(imgCfg.confidenceThreshold)
          : 0.8,
        tools: ['rubric_check'],
        skills: [],
        budget: {
          maxTokens: Math.min(40_000, ceiling.maxTokens),
          maxRounds: 1,
          maxToolCalls: 0,
          maxWallSec: Math.min(60, ceiling.maxWallSec),
        },
        enabled: true,
        attachedSessions: 0,
        clonedFromId: null,
        updatedAt: imgCfg?.updatedAt?.toISOString() ?? null,
      },
    ];
  }

  private toCeilingSec(ceiling: InvestigationBudgetConfig) {
    return {
      maxTokens: ceiling.maxTokens,
      maxRounds: ceiling.maxRounds,
      maxToolCalls: ceiling.maxToolCalls,
      maxWallSec: Math.max(10, Math.round(ceiling.maxWallMs / 1000)),
    };
  }

  private toView(entity: TeacherAiAgentEntity, attachedSessions: number): TeacherAiAgentView {
    return {
      id: entity.id,
      slug: entity.slug,
      name: entity.name,
      role: entity.role,
      scope: 'custom',
      courseName: entity.courseName,
      deliverableType: entity.deliverableType,
      pipeline: entity.pipeline,
      primaryModel: entity.primaryModel,
      fallbackModel: entity.fallbackModel,
      systemPrompt: entity.systemPrompt,
      confidenceThreshold: Number(entity.confidenceThreshold),
      tools: Array.isArray(entity.tools) ? entity.tools : [],
      skills: Array.isArray(entity.skills) ? entity.skills : [],
      budget: {
        maxTokens: entity.maxTokens,
        maxRounds: entity.maxRounds,
        maxToolCalls: entity.maxToolCalls,
        maxWallSec: entity.maxWallSec,
      },
      enabled: entity.enabled,
      attachedSessions,
      clonedFromId: entity.clonedFromId,
      updatedAt: entity.updatedAt?.toISOString() ?? null,
    };
  }
}
