import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { OutsideRoomApproval, RosterApproval } from './entities/session-roster.entity';

export interface AccessRequestCandidate {
  examSessionId: string;
  studentId: string;
  examRoomId: string | null;
  outsideRoom: OutsideRoomApproval | null;
  /** Máy sinh viên đang ngồi lúc xin vào thi, kể cả khi máy thuộc phòng thi. */
  machine: RosterApproval | null;
}

export interface PendingAccessRequest extends AccessRequestCandidate {
  requestId: string;
  fullName: string;
  reason: string;
  needsRoster: boolean;
  requestedAt: string;
  /** The waiting agent's socket, so the decision can be delivered back to it. */
  socketId: string;
}

export function lobbyAccessRequest(request: PendingAccessRequest) {
  return {
    requestId: request.requestId,
    studentId: request.studentId,
    fullName: request.fullName,
    reason: request.reason,
    requestedAt: request.requestedAt,
    needsRoster: request.needsRoster,
    outsideRoom: request.outsideRoom && {
      hostname: request.outsideRoom.hostname,
      roomName: request.outsideRoom.roomName,
    },
  };
}

export function matchesOutsideRoomApproval(
  approval: OutsideRoomApproval | null | undefined,
  computerId: string,
  roomId: string,
  examRoomId: string,
): boolean {
  return approval?.computerId === computerId && approval.roomId === roomId && approval.examRoomId === examRoomId;
}

/**
 * Access requests waiting for an invigilator, held in memory.
 *
 * Not a table, on purpose. A request lives for the seconds between a student
 * being refused and the invigilator looking up; it is meaningless the moment
 * the exam ends, and it is never referenced by anything else. What *is*
 * durable - the approved machine and who approved it - is stored on the
 * session roster and in the audit log.
 *
 * The cost is that a server restart drops pending requests. During an exam
 * that restart also drops every agent socket, so those students are
 * reconnecting and re-asking anyway.
 *
 * A teacher's page refresh is the case that would hurt, and it does not:
 * these live server-side, and `teacher:subscribe` replays whatever is still
 * pending to the newly-subscribed socket.
 */
@Injectable()
export class AccessRequestStore {
  private readonly byId = new Map<string, PendingAccessRequest>();
  private readonly resolving = new Set<string>();

  create(input: Omit<PendingAccessRequest, 'requestId' | 'requestedAt'>): PendingAccessRequest {
    const existing = this.findFor(input);
    if (existing) {
      return existing;
    }

    const pending: PendingAccessRequest = {
      ...input,
      requestId: randomUUID(),
      requestedAt: new Date().toISOString(),
    };
    this.byId.set(pending.requestId, pending);
    return pending;
  }

  get(requestId: string): PendingAccessRequest | undefined {
    return this.byId.get(requestId);
  }

  remove(requestId: string): void {
    this.byId.delete(requestId);
  }

  beginResolve(requestId: string): boolean {
    if (!this.byId.has(requestId) || this.resolving.has(requestId)) return false;
    this.resolving.add(requestId);
    return true;
  }

  endResolve(requestId: string): void {
    this.resolving.delete(requestId);
  }

  /** Everything still waiting for one session — replayed on teacher:subscribe. */
  listForSession(examSessionId: string): PendingAccessRequest[] {
    return [...this.byId.values()].filter((r) => r.examSessionId === examSessionId);
  }

  /**
   * Drops whatever this socket was waiting on. Called from disconnect, so a
   * student who gave up and closed the agent stops occupying a card the
   * invigilator would otherwise have to clear by hand.
   */
  removeForSocket(socketId: string): PendingAccessRequest[] {
    const removed: PendingAccessRequest[] = [];
    for (const [id, pending] of this.byId) {
      if (pending.socketId === socketId) {
        this.byId.delete(id);
        removed.push(pending);
      }
    }
    return removed;
  }

  private findFor(input: Omit<PendingAccessRequest, 'requestId' | 'requestedAt'>): PendingAccessRequest | undefined {
    for (const pending of this.byId.values()) {
      if (
        pending.socketId === input.socketId &&
        pending.examSessionId === input.examSessionId &&
        pending.examRoomId === input.examRoomId &&
        pending.studentId.toLowerCase() === input.studentId.toLowerCase() &&
        pending.outsideRoom?.computerId === input.outsideRoom?.computerId &&
        pending.outsideRoom?.roomId === input.outsideRoom?.roomId
      ) {
        return pending;
      }
    }
    return undefined;
  }
}
