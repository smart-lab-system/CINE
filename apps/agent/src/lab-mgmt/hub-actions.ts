/**
 * Handlers nút trên Teacher Hub - mỗi action độc lập, không chain tự động.
 * Spec §5: register máy không được gọi các hàm này.
 */

import type { ComparedExtension } from './allowlist-compare';
import { compareInventory, summarizeComparisons } from './allowlist-compare';
import type { EffectiveExtension } from './allowlist-compare';
import type { RegisteredNode, TeacherHub } from './teacher-hub';

export type HubActionName =
  | 'refresh_machines'
  | 'scan_extensions'
  | 'read_extension_activity'
  | 'compare_allowlist'
  | 'aggregate_room'
  | 'sync_backend'
  | 'prompt_identify';

/** Đảm bảo register path không gọi action nghiệp vụ - dùng trong test. */
export const ACTIONS_NOT_TRIGGERED_ON_REGISTER: readonly HubActionName[] = [
  'scan_extensions',
  'read_extension_activity',
  'compare_allowlist',
  'aggregate_room',
  'sync_backend',
  'prompt_identify',
] as const;

export function refreshMachines(hub: TeacherHub): void {
  hub.refreshRegistry();
}

export async function scanExtensions(
  hub: TeacherHub,
  machineIds?: string[],
): Promise<void> {
  await hub.sendCommand('SCAN_VSCODE_EXTENSIONS', machineIds);
}

export async function readExtensionActivity(
  hub: TeacherHub,
  machineIds?: string[],
): Promise<void> {
  await hub.sendCommand('READ_VSCODE_EXTENSION_ACTIVITY', machineIds);
}

export async function promptIdentify(
  hub: TeacherHub,
  payload: { sessionCode: string; examLabel?: string | null },
  machineIds?: string[],
): Promise<void> {
  await hub.sendCommand('PROMPT_IDENTIFY', machineIds, {
    sessionCode: payload.sessionCode,
    examLabel: payload.examLabel ?? undefined,
  });
}

export async function cancelIdentify(
  hub: TeacherHub,
  machineIds?: string[],
): Promise<void> {
  await hub.sendCommand('CANCEL_IDENTIFY', machineIds);
}

export interface MachineComparison {
  machineId: string;
  studentMssv: string;
  hostname: string;
  rows: ComparedExtension[];
  extensionCount: number;
  violationCount: number;
  status: 'clean' | 'has_violations';
  error?: string;
}

export function compareAllowlist(
  nodes: RegisteredNode[],
  effective: EffectiveExtension[],
): MachineComparison[] {
  return nodes.map((node) => {
    if (node.inventoryError) {
      return {
        machineId: node.machineId,
        studentMssv: node.studentMssv ?? '',
        hostname: node.hostname,
        rows: [],
        extensionCount: 0,
        violationCount: 0,
        status: 'has_violations',
        error: node.inventoryError,
      };
    }
    if (!node.inventory) {
      return {
        machineId: node.machineId,
        studentMssv: node.studentMssv ?? '',
        hostname: node.hostname,
        rows: [],
        extensionCount: 0,
        violationCount: 0,
        status: 'clean',
        error: 'Chưa quét - bấm «Quét extension VS Code» trước.',
      };
    }
    const rows = compareInventory(node.inventory, effective);
    const summary = summarizeComparisons(rows);
    return {
      machineId: node.machineId,
      studentMssv: node.studentMssv ?? '',
      hostname: node.hostname,
      rows,
      ...summary,
    };
  });
}

export interface RoomAggregate {
  machinesWithInventory: number;
  machinesWithViolations: number;
  blockedExtensionIds: string[];
}

/** Máy đã có MSSV - chỉ những máy này được quét và gửi kết quả extension. */
export function machineIdsWithMssv(
  nodes: Array<{ machineId: string; studentMssv?: string | null }>,
): string[] {
  return nodes.filter((n) => (n.studentMssv ?? '').trim().length > 0).map((n) => n.machineId);
}

/** Bỏ bản đối chiếu không có MSSV hoặc chưa có dòng extension. */
export function scansWithMssv(comparisons: MachineComparison[]): MachineComparison[] {
  return comparisons.filter((c) => c.studentMssv.trim().length > 0 && c.rows.length > 0);
}

export function aggregateRoom(comparisons: MachineComparison[]): RoomAggregate {
  const blocked = new Set<string>();
  let withInv = 0;
  let withViol = 0;
  for (const c of comparisons) {
    if (c.rows.length > 0 || c.error) withInv += 1;
    if (c.violationCount > 0 || c.error) withViol += 1;
    for (const row of c.rows) {
      if (row.verdict === 'blocked') blocked.add(row.extensionId);
    }
  }
  return {
    machinesWithInventory: withInv,
    machinesWithViolations: withViol,
    blockedExtensionIds: [...blocked].sort(),
  };
}
