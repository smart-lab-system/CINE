import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import {
  normalizeAgentSlug,
  TeacherAiAgentsService,
} from './teacher-ai-agents.service';
import type { TeacherAiAgentEntity } from '../entities/teacher-ai-agent.entity';

function makeEntity(overrides: Partial<TeacherAiAgentEntity> = {}): TeacherAiAgentEntity {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    ownerId: 'teacher-1',
    slug: 'ctdl-strict-c',
    name: 'Giám khảo CTDL (C/C++)',
    role: 'Chấm chặt con trỏ & độ phức tạp',
    courseName: 'CTDL & Giải thuật',
    deliverableType: 'code_project',
    pipeline: 'investigator',
    primaryModel: 'occ/claude-sonnet-5',
    fallbackModel: 'cnb/glm-5.3',
    systemPrompt: 'Chấm nghiêm ngặt độ phức tạp và trích dẫn dòng lỗi cụ thể.',
    confidenceThreshold: '0.900',
    tools: ['sandbox_exec', 'read_files', 'rubric_check'],
    skills: ['cpp_memory_pointers', 'dsa_complexity_audit'],
    maxTokens: 100_000,
    maxRounds: 8,
    maxToolCalls: 12,
    maxWallSec: 180,
    enabled: true,
    clonedFromId: null,
    createdAt: new Date('2026-12-10T00:00:00Z'),
    updatedAt: new Date('2026-12-10T00:00:00Z'),
    ...overrides,
  } as TeacherAiAgentEntity;
}

describe('TeacherAiAgentsService', () => {
  let service: TeacherAiAgentsService;
  let agentsRepo: Record<string, jest.Mock>;
  let sessionsRepo: Record<string, jest.Mock>;
  let classesRepo: Record<string, jest.Mock>;
  let pipelineConfigsRepo: Record<string, jest.Mock>;
  let adminAiAgents: Record<string, jest.Mock>;

  beforeEach(() => {
    const mockQb = (rows: unknown[] = []) => ({
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue(rows),
    });

    agentsRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      create: jest.fn((data) => ({
        id: '22222222-2222-4222-8222-222222222222',
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      })),
      save: jest.fn(async (entity) => entity),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    sessionsRepo = {
      createQueryBuilder: jest.fn(() => mockQb([])),
      count: jest.fn().mockResolvedValue(0),
      find: jest.fn().mockResolvedValue([]),
    };

    classesRepo = {
      createQueryBuilder: jest.fn(() => mockQb([{ courseName: 'CTDL & Giải thuật' }])),
    };

    pipelineConfigsRepo = {
      find: jest.fn().mockResolvedValue([]),
    };

    adminAiAgents = {
      listModels: jest.fn().mockResolvedValue([
        {
          tier: 'Tầng 1',
          model: 'occ/claude-sonnet-5',
          provider: 'ViLao AI',
          inPerMTok: 3,
          outPerMTok: 15,
          breakerState: 'closed',
        },
        {
          tier: 'Tầng 2',
          model: 'cnb/glm-5.3',
          provider: 'ViLao AI',
          inPerMTok: 0.8,
          outPerMTok: 2.4,
          breakerState: 'closed',
        },
      ]),
      getSystemBudgetCeiling: jest.fn().mockResolvedValue({
        maxTokens: 150_000,
        maxRounds: 12,
        maxToolCalls: 20,
        maxWallMs: 240_000,
      }),
    };

    service = new TeacherAiAgentsService(
      agentsRepo as never,
      sessionsRepo as never,
      classesRepo as never,
      pipelineConfigsRepo as never,
      adminAiAgents as never,
    );
  });

  it('normalizes Vietnamese names to clean ASCII slugs', () => {
    expect(normalizeAgentSlug('Giám khảo CTDL & Giải thuật (C/C++)')).toBe(
      'giam-khao-ctdl-giai-thuat-c-c',
    );
    expect(normalizeAgentSlug('   Đồ án Web   ')).toBe('do-an-web');
  });

  it('lists custom + 3 system agents with summary counts and scope filter', async () => {
    agentsRepo.find.mockResolvedValue([makeEntity()]);

    const all = await service.listForTeacher('teacher-1', { scope: 'all' });
    expect(all.summary.total).toBe(4);
    expect(all.summary.customCount).toBe(1);
    expect(all.summary.systemCount).toBe(3);

    const customOnly = await service.listForTeacher('teacher-1', { scope: 'custom' });
    expect(customOnly.items).toHaveLength(1);
    expect(customOnly.items[0].scope).toBe('custom');
  });

  it('creates a valid custom agent and rejects duplicate slug with 409', async () => {
    const dto = {
      name: 'Agent Java OOP',
      role: 'Chấm thiết kế lớp & kế thừa',
      courseName: 'Lập trình hướng đối tượng',
      deliverableType: 'code_project' as const,
      pipeline: 'investigator' as const,
      primaryModel: 'occ/claude-sonnet-5',
      fallbackModel: 'cnb/glm-5.3',
      systemPrompt: 'Kiểm tra tính đóng gói, kế thừa và chạy đủ unit test.',
      confidenceThreshold: 0.88,
      tools: ['sandbox_exec' as const, 'read_files' as const],
      budget: { maxTokens: 120_000, maxRounds: 8, maxToolCalls: 14, maxWallSec: 180 },
    };

    const created = await service.createForTeacher('teacher-1', dto);
    expect(created.slug).toBe('agent-java-oop');
    expect(created.scope).toBe('custom');

    agentsRepo.findOne.mockResolvedValueOnce(makeEntity({ slug: 'agent-java-oop' }));
    await expect(service.createForTeacher('teacher-1', dto)).rejects.toThrow(ConflictException);
  });

  it('rejects creating an agent whose budget exceeds system ceiling', async () => {
    await expect(
      service.createForTeacher('teacher-1', {
        name: 'Quá trần',
        role: 'Kiểm thử giới hạn ngân sách',
        deliverableType: 'code_project',
        pipeline: 'investigator',
        primaryModel: 'occ/claude-sonnet-5',
        systemPrompt: 'Chấm bài và trích dẫn đầy đủ bằng chứng từ mã nguồn.',
        confidenceThreshold: 0.85,
        tools: ['read_files'],
        budget: { maxTokens: 300_000, maxRounds: 8, maxToolCalls: 10, maxWallSec: 120 },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('blocks editing or deleting system agents and other teachers agents', async () => {
    await expect(
      service.updateForTeacher('sys-investigator', 'teacher-1', { name: 'Hack' }),
    ).rejects.toThrow(ForbiddenException);

    await expect(service.deleteForTeacher('sys-advocate', 'teacher-1')).rejects.toThrow(
      ForbiddenException,
    );

    agentsRepo.findOne.mockResolvedValueOnce(makeEntity({ ownerId: 'other-teacher' }));
    await expect(
      service.deleteForTeacher('11111111-1111-4111-8111-111111111111', 'teacher-1'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks deleting an agent still attached to exam sessions with 409', async () => {
    agentsRepo.findOne.mockResolvedValueOnce(makeEntity());
    sessionsRepo.find.mockResolvedValueOnce([
      { id: 'sess-1', name: 'Thi GK CTDL', code: 'CTDL01' },
    ]);

    await expect(
      service.deleteForTeacher('11111111-1111-4111-8111-111111111111', 'teacher-1'),
    ).rejects.toThrow(ConflictException);
  });

  it('computes dry-run checks, warnings and cost estimate', async () => {
    const res = await service.dryRunForTeacher('teacher-1', {
      pipeline: 'one_shot',
      deliverableType: 'code_project',
      primaryModel: 'occ/claude-sonnet-5',
      fallbackModel: 'occ/claude-sonnet-5',
      systemPrompt: 'Chấm nhanh dựa trên rubric và đáp án mẫu chuẩn.',
      confidenceThreshold: 0.85,
      tools: ['sandbox_exec', 'rubric_check'],
      budget: { maxTokens: 40_000, maxRounds: 1, maxToolCalls: 0, maxWallSec: 60 },
    });

    expect(res.valid).toBe(true);
    expect(res.checks.some((c) => c.code === 'oneshot_sandbox_unused')).toBe(true);
    expect(res.checks.some((c) => c.code === 'fallback_same_as_primary')).toBe(true);
    expect(res.estimatedCostUsdPerSubmission).toBeGreaterThan(0);
  });

  it('exposes availableSkills in meta and persists skills on create/dry-run', async () => {
    const meta = await service.getMeta('teacher-1');
    expect(meta.availableSkills.length).toBeGreaterThanOrEqual(5);
    expect(meta.availableSkills.some((s) => s.id === 'cpp_memory_pointers')).toBe(true);

    const created = await service.createForTeacher('teacher-1', {
      name: 'Agent CTDL Nâng cao',
      role: 'Kiểm tra bộ nhớ và độ phức tạp',
      deliverableType: 'code_project',
      pipeline: 'investigator',
      primaryModel: 'occ/claude-sonnet-5',
      systemPrompt: 'Chấm chặt các lỗi con trỏ và trường hợp biên.',
      confidenceThreshold: 0.9,
      tools: ['sandbox_exec', 'read_files'],
      skills: ['cpp_memory_pointers', 'dsa_overflow_edges'],
      budget: { maxTokens: 100_000, maxRounds: 8, maxToolCalls: 12, maxWallSec: 180 },
    });
    expect(created.skills).toEqual(['cpp_memory_pointers', 'dsa_overflow_edges']);

    const dry = await service.dryRunForTeacher('teacher-1', {
      pipeline: 'investigator',
      deliverableType: 'code_project',
      primaryModel: 'occ/claude-sonnet-5',
      systemPrompt: 'Chấm chặt các lỗi con trỏ và trường hợp biên trong bài nộp.',
      confidenceThreshold: 0.9,
      tools: ['sandbox_exec', 'read_files'],
      skills: ['cpp_memory_pointers'],
      budget: { maxTokens: 100_000, maxRounds: 8, maxToolCalls: 12, maxWallSec: 180 },
    });
    expect(dry.checks.some((c) => c.code === 'skills_attached')).toBe(true);
  });
});
