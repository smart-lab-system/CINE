import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TeacherAiAgentsPage from './page';
import { TeacherAiAgentEditor } from './_components/TeacherAiAgentEditor';
import type {
  TeacherAiAgentMetaResponse,
  TeacherAiAgentsListResponse,
} from '@/lib/api/teacher-ai-agents';

const mockListResponse: TeacherAiAgentsListResponse = {
  summary: {
    total: 2,
    customCount: 1,
    systemCount: 1,
    activeCount: 2,
    attachedSessionsTotal: 1,
  },
  items: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      slug: 'ctdl-strict-c',
      name: 'Giám khảo CTDL (C/C++)',
      role: 'Chấm chặt con trỏ và độ phức tạp',
      scope: 'custom',
      courseName: 'CTDL & Giải thuật',
      deliverableType: 'code_project',
      pipeline: 'investigator',
      primaryModel: 'occ/claude-sonnet-5',
      fallbackModel: 'cnb/glm-5.3',
      systemPrompt: 'Chấm chặt độ phức tạp và trích dẫn dòng lỗi.',
      confidenceThreshold: 0.9,
      tools: ['sandbox_exec', 'read_files'],
      skills: ['cpp_memory_pointers', 'dsa_complexity_audit'],
      budget: { maxTokens: 100000, maxRounds: 8, maxToolCalls: 12, maxWallSec: 180 },
      enabled: true,
      attachedSessions: 1,
      clonedFromId: 'sys-investigator',
      updatedAt: '2026-12-14T00:00:00.000Z',
    },
    {
      id: 'sys-investigator',
      slug: 'investigator',
      name: 'Investigator Agent',
      role: 'Điều tra mã nguồn & chạy sandbox mặc định',
      scope: 'system',
      courseName: null,
      deliverableType: 'code_project',
      pipeline: 'investigator',
      primaryModel: 'occ/claude-sonnet-5',
      fallbackModel: 'cnb/glm-5.3',
      systemPrompt: 'Mặc định hệ thống.',
      confidenceThreshold: 0.88,
      tools: ['sandbox_exec', 'read_files', 'rubric_check'],
      skills: [],
      budget: { maxTokens: 150000, maxRounds: 12, maxToolCalls: 20, maxWallSec: 240 },
      enabled: true,
      attachedSessions: 0,
      clonedFromId: null,
      updatedAt: null,
    },
  ],
};

const mockMeta: TeacherAiAgentMetaResponse = {
  models: [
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
  ],
  courses: ['CTDL & Giải thuật'],
  budgetCeiling: { maxTokens: 150000, maxRounds: 12, maxToolCalls: 20, maxWallSec: 240 },
  allowedTools: ['sandbox_exec', 'read_files', 'static_lint', 'rubric_check'],
  availableSkills: [
    {
      id: 'oop_design_principles',
      label: 'Thiết kế hướng đối tượng (OOP)',
      category: 'OOP',
      summary: 'Kiểm tra đóng gói, kế thừa và đa hình.',
    },
    {
      id: 'cpp_memory_pointers',
      label: 'Quản lý bộ nhớ & Con trỏ (C/C++)',
      category: 'C/C++',
      summary: 'Kiểm tra rò rỉ bộ nhớ và con trỏ null.',
    },
  ],
  promptTemplates: [
    { key: 'strict', label: 'Chấm chặt', prompt: 'Chấm chặt thuật toán và bộ nhớ.' },
    { key: 'balanced', label: 'Cân bằng', prompt: 'Chấm cân bằng theo rubric chuẩn.' },
  ],
};

const mockDeleteMutate = vi.fn();
const mockDryRunMutate = vi.fn();

vi.mock('@/hooks/useTeacherAiAgents', () => ({
  useTeacherAiAgents: () => ({
    data: mockListResponse,
    isLoading: false,
    isError: false,
    isFetching: false,
    refetch: vi.fn(),
  }),
  useUpdateTeacherAiAgent: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
  useDeleteTeacherAiAgent: () => ({
    mutate: mockDeleteMutate,
    isPending: false,
  }),
  useDryRunTeacherAiAgent: () => ({
    mutate: mockDryRunMutate,
    isPending: false,
    data: {
      valid: true,
      checks: [{ code: 'budget_ok', severity: 'ok', message: 'Ngân sách hợp lệ.' }],
      estimatedTokensPerSubmission: 42000,
      estimatedCostUsdPerSubmission: 0.24,
    },
    error: null,
  }),
}));

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('TeacherAiAgentsPage & TeacherAiAgentEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders custom + system agents and opens delete confirmation modal for custom agent', () => {
    wrap(<TeacherAiAgentsPage />);

    expect(screen.getByText('Quản lý AI Agent chấm bài')).toBeTruthy();
    expect(screen.getByText('Giám khảo CTDL (C/C++)')).toBeTruthy();
    expect(screen.getByText('Investigator Agent')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Xóa Giám khảo CTDL/i }));
    expect(screen.getByText('Xóa AI Agent tùy chỉnh')).toBeTruthy();
    expect(screen.getAllByText(/1 phiên thi/i).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByRole('button', { name: /Xác nhận xóa/i }));
    expect(mockDeleteMutate).toHaveBeenCalledWith(
      '11111111-1111-4111-8111-111111111111',
      expect.any(Object),
    );
  });

  it('submits full-page TeacherAiAgentEditor form and triggers Dry-Run', () => {
    const onSubmit = vi.fn();
    wrap(
      <TeacherAiAgentEditor
        mode="create"
        meta={mockMeta}
        isSubmitting={false}
        submitError={null}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Tên AI Agent/i), {
      target: { value: 'Giám khảo Java OOP' },
    });
    fireEvent.change(screen.getByLabelText(/Mô tả vai trò/i), {
      target: { value: 'Kiểm tra thiết kế lớp và unit test' },
    });
    fireEvent.click(screen.getByLabelText(/Thiết kế hướng đối tượng \(OOP\)/i));

    fireEvent.click(screen.getByRole('button', { name: /Kiểm tra nhanh cấu hình/i }));
    expect(mockDryRunMutate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Tạo AI Agent$/i }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Giám khảo Java OOP',
        slug: 'giam-khao-java-oop',
        pipeline: 'investigator',
        primaryModel: 'occ/claude-sonnet-5',
        skills: ['oop_design_principles'],
      }),
    );
  });
});
