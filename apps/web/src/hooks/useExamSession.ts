'use client';

import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createExamSession,
  listExamSessions,
  listExamSessionsInRange,
  getExamSession,
  confirmBlueprint,
  declareDeliverableLanguage,
  finalizeExamSession,
  confirmSessionEnd,
  openSession,
  recollectSubmissions,
  listSubmissions,
  archiveRecheck,
  updateExamSessionSchedule,
  cancelExamSession,
  removeSessionRosterStudent,
  listSessionRoster,
  materializeSessionRoster,
  importSessionRoster,
  addSessionRosterStudent,
  replaceRequiredDeliverables,
  type CreateExamSessionInput,
  type DeclaredLanguage,
  type ExamSessionResponse,
  type OpenSessionResult,
  type RecollectResult,
  type ArchiveRecheckResult,
  type ReplaceRequiredDeliverablesInput,
  type SearchExamSessionsParams,
} from '@/lib/api/exam-session';
import { confirmAttendance, getAttendance } from '@/lib/api/attendance';
import {
  deleteExamMaterial,
  listExamMaterials,
  uploadExamMaterial,
} from '@/lib/api/exam-materials';

/**
 * TanStack Query mutation wrapping `createExamSession` - pages call this
 * hook, never `apiClient`/`lib/api/exam-session.ts` directly (see
 * CLAUDE.md's API-call-layering rule).
 */
export function useCreateExamSession() {
  return useMutation<ExamSessionResponse, Error, CreateExamSessionInput>({
    mutationFn: createExamSession,
  });
}

export function useUpdateExamSessionSchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      id: string;
      body: {
        examType?: ExamSessionResponse['examType'];
        roomId?: string;
        roomName?: string;
        startTime?: string;
        endTime?: string;
        startPeriod?: number;
        endPeriod?: number;
        durationMinutes?: number;
      };
    }) => updateExamSessionSchedule(args.id, args.body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['exam-sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['exam-sessions-range'] });
      void queryClient.invalidateQueries({ queryKey: ['exam-session'] });
    },
  });
}

export function useCancelExamSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => cancelExamSession(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['exam-sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['exam-sessions-range'] });
      void queryClient.invalidateQueries({ queryKey: ['exam-session'] });
    },
  });
}

function invalidateSessionRoster(queryClient: ReturnType<typeof useQueryClient>, examSessionId: string) {
  void queryClient.invalidateQueries({ queryKey: ['exam-session-roster', examSessionId] });
  void queryClient.invalidateQueries({ queryKey: ['exam-session', examSessionId] });
  void queryClient.invalidateQueries({
    queryKey: ['exam-sessions', examSessionId, 'attendance'],
  });
  void queryClient.invalidateQueries({
    queryKey: ['exam-session-submissions', examSessionId],
  });
}

export function useRefreshAfterAccessApproval(examSessionId: string) {
  const queryClient = useQueryClient();
  return useCallback(() => {
    invalidateSessionRoster(queryClient, examSessionId);
    void queryClient.invalidateQueries({ queryKey: ['submissions', 'overview'] });
    void queryClient.invalidateQueries({ queryKey: ['exam-sessions', examSessionId, 'grading-results'] });
  }, [examSessionId, queryClient]);
}

export function useSessionRoster(examSessionId: string | undefined) {
  return useQuery({
    queryKey: ['exam-session-roster', examSessionId],
    queryFn: () => listSessionRoster(examSessionId!),
    enabled: Boolean(examSessionId),
  });
}

export function useMaterializeSessionRoster(examSessionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => materializeSessionRoster(examSessionId),
    onSuccess: () => invalidateSessionRoster(queryClient, examSessionId),
  });
}

export function useImportSessionRoster(examSessionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      students: Array<{ mssv: string; name: string }>;
      removeMissing: boolean;
    }) => importSessionRoster(examSessionId, body),
    onSuccess: () => invalidateSessionRoster(queryClient, examSessionId),
  });
}

export function useAddSessionRosterStudent(examSessionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (student: { mssv: string; name: string }) =>
      addSessionRosterStudent(examSessionId, student),
    onSuccess: () => invalidateSessionRoster(queryClient, examSessionId),
  });
}

export function useRemoveSessionRosterStudent(examSessionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (studentMssv: string) =>
      removeSessionRosterStudent(examSessionId, studentMssv),
    onSuccess: () => invalidateSessionRoster(queryClient, examSessionId),
  });
}

/**
 * Powers the "Quản lý kỳ thi" list page and the teacher dashboard's
 * upcoming/active-session count.
 */
export function useExamSessions(params: SearchExamSessionsParams) {
  return useQuery({
    queryKey: ['exam-sessions', params],
    queryFn: () => listExamSessions(params),
  });
}

/**
 * Một tuần phiên thi cho chế độ xem lịch.
 *
 * Hook RIÊNG, cố ý không phải một nhánh bên trong `useExamSessions`. Hook kia
 * có **ba** nơi dùng - trang danh sách, dashboard giảng viên và trang tạo
 * phiên - nên đổi chữ ký hay đổi ngữ nghĩa phân trang của nó để phục vụ cái
 * lịch là làm vỡ hai trang không liên quan gì tới việc này.
 *
 * `queryKey` cũng tách hẳn: một tuần không phân trang và một trang danh sách
 * là hai hình dạng dữ liệu khác nhau, nên chúng không được dùng chung ô cache.
 */
export function useExamSessionsInRange(
  params: SearchExamSessionsParams & { from: string; to: string },
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: ['exam-sessions-range', params],
    queryFn: () => listExamSessionsInRange(params),
    enabled: options?.enabled ?? true,
  });
}

/**
 * Powers the lobby page's "has this session started/ended?" banner - the
 * live roster itself still comes from the WebSocket (`teacher:subscribe`),
 * this is only for the session's own start/end/status metadata.
 */
export function useExamSessionDetail(id: string | undefined) {
  return useQuery({
    queryKey: ['exam-session', id],
    queryFn: () => getExamSession(id!),
    enabled: !!id,
  });
}

/** Ghi `blueprint_confirmed_at`. Làm mới chi tiết phiên để nút bắt đầu chấm đọc cờ mới. */
export function useConfirmBlueprint(examSessionId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => confirmBlueprint(examSessionId!),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['exam-session', examSessionId] });
    },
  });
}

/**
 * Khai ngôn ngữ của MỘT yêu cầu nộp code (G1 §3). `onSettled`: một lượt bị từ chối (409: phiên đã khoá hay bài đã
 * có kết quả) cũng làm mới chi tiết phiên, để ô chọn không giữ một giá trị mà server vừa phản bác. Làm mới cả overview:
 * ngôn ngữ null → cpp/python đổi `testBundleMissingCount` của phiên (Java và chưa khai không bị đếm).
 */
export function useDeclareDeliverableLanguage(examSessionId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ deliverableId, language }: { deliverableId: string; language: DeclaredLanguage }) =>
      declareDeliverableLanguage(examSessionId!, deliverableId, language),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['exam-session', examSessionId] });
      void queryClient.invalidateQueries({ queryKey: ['submissions', 'overview'] });
    },
  });
}

/**
 * "Chốt bài ngay". On success the session detail is invalidated so the
 * page re-reads the real status from the server rather than assuming the
 * mutation result is still current - the scheduled sweep may have
 * finalized it in the same second.
 */
export function useFinalizeExamSession(id: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation<ExamSessionResponse, Error, void>({
    mutationFn: () => finalizeExamSession(id!),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['exam-session', id] });
    },
  });
}

/** PUT file bắt buộc khi `scheduled` (create-slim). */
export function useReplaceRequiredDeliverables(examSessionId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ReplaceRequiredDeliverablesInput) =>
      replaceRequiredDeliverables(examSessionId!, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['exam-session', examSessionId] });
    },
  });
}

/**
 * "Mở phiên thi" - freeze roster + flip `scheduled → active`.
 * Invalidate cả chi tiết phiên (status đổi) và attendance (roster mới).
 */
export function useOpenSession(id: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation<OpenSessionResult, Error, void>({
    mutationFn: () => openSession(id!),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['exam-session', id] });
      void queryClient.invalidateQueries({ queryKey: ['exam-sessions'] });
      void queryClient.invalidateQueries({ queryKey: ['exam-sessions', id, 'attendance'] });
    },
  });
}

/** "Xác nhận kết thúc" - `collecting → completed`. Xem confirmSessionEnd. */
export function useConfirmSessionEnd(id: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation<ExamSessionResponse, Error, void>({
    mutationFn: () => confirmSessionEnd(id!),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['exam-session', id] });
    },
  });
}

/**
 * "Thu lại". KHÔNG invalidate gì cả - và đó là chủ ý, không phải thiếu
 * sót: lệnh này không đổi trạng thái nào ở server, nó chỉ nhờ vài cái
 * máy nộp lại bài. Bài về sẽ tới qua `lobby:submission_status` như mọi
 * bài khác, và trang đã lắng nghe sự kiện đó rồi. Invalidate ở đây sẽ
 * đọc lại đúng lúc chưa có gì mới để đọc.
 */
export function useRecollect(id: string | undefined) {
  return useMutation<RecollectResult, Error, void>({
    mutationFn: () => recollectSubmissions(id!),
  });
}

/**
 * Initial state for the submission table. Live updates arrive over the
 * socket (`lobby:submission_status`); this is only the "what already
 * happened before this page opened" half.
 *
 * No polling interval: the socket is the live channel, and a poll on top
 * would fight it for the same state.
 */
export function useSubmissions(examSessionId: string | undefined) {
  return useQuery({
    queryKey: ['exam-session-submissions', examSessionId],
    queryFn: () => listSubmissions(examSessionId!),
    enabled: !!examSessionId,
  });
}

/**
 * "Kiểm lại" file nén. KHÁC `useRecollect`: trang dùng hook này (Màn bài
 * nộp, post-hoc) không có socket sống để tự nhận kết quả, nên phải tự
 * invalidate - `useRecollect` cố ý không làm vậy vì trang lobby của nó CÓ
 * `lobby:submission_status`. `archive_check_status` đã đổi thành `pending`
 * ngay trong transaction của request (ArchiveRecheckService.requeue), nên
 * refetch ngay sau khi thành công là đọc đúng, không đọc sớm.
 */
export function useArchiveRecheck(examSessionId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation<ArchiveRecheckResult, Error, void>({
    mutationFn: () => archiveRecheck(examSessionId!),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['exam-session-submissions', examSessionId],
      });
    },
  });
}

/* --------------------------------------------------------------- attendance */

/**
 * Who is in the room, from the server's attendance log rather than from
 * whatever this tab happened to witness. That is the whole point: a refresh
 * mid-exam used to lose the lobby entirely.
 */
export function useAttendance(examSessionId: string) {
  return useQuery({
    queryKey: ['exam-sessions', examSessionId, 'attendance'],
    queryFn: () => getAttendance(examSessionId),
    enabled: Boolean(examSessionId),
  });
}

export function useConfirmAttendance(examSessionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => confirmAttendance(examSessionId),
    onSuccess: () => {
      // The baseline changes what every row's "after the count" mark means,
      // so the whole view is re-read rather than patched.
      void queryClient.invalidateQueries({
        queryKey: ['exam-sessions', examSessionId, 'attendance'],
      });
    },
  });
}

/* ---------------------------------------------------------------- materials */

export function useExamMaterials(examSessionId: string) {
  return useQuery({
    queryKey: ['exam-sessions', examSessionId, 'materials'],
    queryFn: () => listExamMaterials(examSessionId),
    enabled: Boolean(examSessionId),
  });
}

export function useUploadExamMaterial(examSessionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => uploadExamMaterial(examSessionId, file),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['exam-sessions', examSessionId, 'materials'],
      });
    },
  });
}

export function useDeleteExamMaterial(examSessionId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (materialId: string) => deleteExamMaterial(examSessionId, materialId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['exam-sessions', examSessionId, 'materials'],
      });
    },
  });
}
