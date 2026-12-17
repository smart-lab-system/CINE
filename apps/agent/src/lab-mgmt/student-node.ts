import { createSocket, type Socket as UdpSocket } from 'node:dgram';
import { connect, type Socket as TcpSocket } from 'node:net';
import { EventEmitter } from 'node:events';
import {
  encodeWireMessage,
  LAB_MGMT_ADVERTISE_MAGIC,
  LAB_MGMT_TCP_PORT,
  LAB_MGMT_UDP_PORT,
  parseWireMessage,
  type HubAdvertisePayload,
  type LabCommandRequest,
  type LabCommandResponse,
  type LabMachineInfo,
  type PromptIdentifyPayload,
} from './lan-protocol';
import { collectMachineHardware } from './machine-hardware';
import { APP_VERSION, getHostname, getLocalIp, getOsLabel } from './machine-identity';
import { readVscodeExtensionActivity } from './vscode-extension-activity';
import { scanVscodeExtensions } from './vscode-extensions-scan';

export interface StudentNodeState {
  mssv: string;
  fullName: string;
  machineId: string;
  hostname: string;
  localIp: string;
  connected: boolean;
  hubHostname: string | null;
  hubSessionId: string | null;
  statusMessage: string | null;
  lastError: string | null;
}

export interface IdentifyRequiredEvent {
  sessionCode: string;
  examLabel?: string;
}

export class StudentNode extends EventEmitter {
  private udp: UdpSocket | null = null;
  private tcp: TcpSocket | null = null;
  private hubHostname: string | null = null;
  private hubSessionId: string | null = null;
  private statusMessage: string | null = 'Đang tìm máy giảng viên trên LAN…';
  private lastError: string | null = null;
  private connecting = false;
  private stopped = false;
  /** Gửi lại khi TCP lên, kể cả sau reconnect. */
  private pendingExam: {
    examSessionId: string;
    sessionCode: string;
    mssv: string;
  } | null = null;

  constructor(
    private readonly machineId: string,
    private mssv: string,
    private fullName: string,
  ) {
    super();
  }

  /** Gắn MSSV sau khi đối chiếu danh mục - gửi lại register nếu đang nối Hub. */
  bindStudent(mssv: string, fullName: string): Promise<void> {
    this.mssv = mssv;
    this.fullName = fullName;
    this.statusMessage = this.tcp && !this.tcp.destroyed
      ? `Đã gắn với Hub ${this.hubHostname ?? ''} - ${fullName} (${mssv}).`
      : this.statusMessage;
    this.emitState();
    if (this.tcp && !this.tcp.destroyed && this.hubSessionId) {
      return collectMachineHardware().then((hw) => {
        if (!this.tcp || this.tcp.destroyed) return;
        this.writeRegister(this.tcp, hw, this.hubSessionId!);
      });
    }
    return Promise.resolve();
  }

  /**
   * Báo Hub phiên vừa vào thi được. Gửi khi đã có TCP; nếu chưa thì giữ
   * và gửi ngay sau register.
   */
  reportExamBound(report: { examSessionId: string; sessionCode: string; mssv: string }): void {
    const examSessionId = report.examSessionId.trim();
    const mssv = report.mssv.trim();
    const sessionCode = report.sessionCode.trim().toUpperCase();
    if (!examSessionId || !mssv) return;
    this.pendingExam = { examSessionId, sessionCode, mssv };
    this.flushExamBound();
  }

  getState(): StudentNodeState {
    return {
      mssv: this.mssv,
      fullName: this.fullName,
      machineId: this.machineId,
      hostname: getHostname(),
      localIp: getLocalIp(),
      connected: this.tcp !== null && !this.tcp.destroyed,
      hubHostname: this.hubHostname,
      hubSessionId: this.hubSessionId,
      statusMessage: this.statusMessage,
      lastError: this.lastError,
    };
  }

  private emitState(): void {
    this.emit('state', this.getState());
  }

  start(): void {
    this.udp = createSocket({ type: 'udp4', reuseAddr: true });
    this.udp.on('message', (msg, rinfo) => {
      this.handleAdvertiseFrom(msg, rinfo.address);
    });
    this.udp.bind(LAB_MGMT_UDP_PORT, () => {
      this.emitState();
    });
  }

  stop(): void {
    this.stopped = true;
    this.udp?.close();
    this.udp = null;
    this.tcp?.destroy();
    this.tcp = null;
  }

  /** Public cho test - nhận quảng bá Hub. */
  handleAdvertiseFrom(buf: Buffer, remoteAddress: string): void {
    if (this.stopped || this.connecting || (this.tcp && !this.tcp.destroyed)) {
      return;
    }
    let payload: HubAdvertisePayload;
    try {
      payload = JSON.parse(buf.toString('utf8')) as HubAdvertisePayload;
    } catch {
      return;
    }
    if (payload.magic !== LAB_MGMT_ADVERTISE_MAGIC) {
      return;
    }
    this.connectToHub(remoteAddress, payload.tcpPort || LAB_MGMT_TCP_PORT, payload);
  }

  private connectToHub(host: string, port: number, advertise: HubAdvertisePayload): void {
    this.connecting = true;
    this.statusMessage = `Đang kết nối tới Hub ${advertise.hostname} (${host})…`;
    this.emitState();

    const sock = connect({ host, port }, () => {
      this.tcp = sock;
      this.hubHostname = advertise.hostname;
      this.hubSessionId = advertise.sessionId;
      this.statusMessage = `Đã gắn với Hub ${advertise.hostname}.`;
      this.lastError = null;
      this.connecting = false;
      this.emitState();

      void collectMachineHardware().then((hw) => {
        if (sock.destroyed) return;
        this.writeRegister(sock, hw, advertise.sessionId);
      });
    });

    let buffer = '';
    sock.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let idx: number;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        const msg = parseWireMessage(line);
        if (!msg) continue;
        if (msg.type === 'hub_reject') {
          this.lastError = msg.message;
          this.statusMessage = null;
          this.emitState();
          sock.destroy();
          return;
        }
        if (msg.type === 'command') {
          void this.handleCommand(sock, msg.request);
        }
      }
    });

    sock.on('error', (err) => {
      this.lastError = err.message;
      this.connecting = false;
      this.tcp = null;
      this.emitState();
    });

    sock.on('close', () => {
      this.tcp = null;
      this.connecting = false;
      if (!this.stopped) {
        this.statusMessage = 'Mất kết nối Hub - đang chờ quảng bá lại…';
        this.emitState();
      }
    });
  }

  private writeRegister(
    sock: TcpSocket,
    hw: Awaited<ReturnType<typeof collectMachineHardware>>,
    labMgmtSessionId: string,
  ): void {
    const machine: LabMachineInfo = {
      machineId: this.machineId,
      hostname: hw.hostname,
      localIp: hw.localIp,
      role: 'student_node',
      studentMssv: this.mssv,
      studentFullName: this.fullName,
      labMgmtSessionId,
      appVersion: APP_VERSION,
      os: hw.os,
      lastSeen: new Date().toISOString(),
      cpu: hw.cpu,
      ramGb: hw.ramGb,
      storage: hw.storage,
      gpu: hw.gpu,
      macAddress: hw.macAddress,
    };
    sock.write(encodeWireMessage({ type: 'register', machine }));
    this.flushExamBound();
  }

  private flushExamBound(): void {
    if (!this.pendingExam || !this.tcp || this.tcp.destroyed) return;
    this.tcp.write(
      encodeWireMessage({
        type: 'exam_bound',
        machineId: this.machineId,
        examSessionId: this.pendingExam.examSessionId,
        sessionCode: this.pendingExam.sessionCode,
        mssv: this.pendingExam.mssv,
      }),
    );
  }

  private async handleCommand(sock: TcpSocket, request: LabCommandRequest): Promise<void> {
    const base = {
      requestId: request.requestId,
      machineId: this.machineId,
      mssv: this.mssv,
    };

    let response: LabCommandResponse;
    try {
      if (request.command === 'PING') {
        response = { ...base, ok: true, payload: { pongAt: new Date().toISOString() } };
      } else if (request.command === 'GET_MACHINE_INFO') {
        const hw = await collectMachineHardware({ force: true });
        response = {
          ...base,
          ok: true,
          payload: {
            machineId: this.machineId,
            hostname: hw.hostname,
            localIp: hw.localIp,
            os: hw.os,
            mssv: this.mssv,
            cpu: hw.cpu,
            ramGb: hw.ramGb,
            storage: hw.storage,
            gpu: hw.gpu,
            macAddress: hw.macAddress,
          },
        };
      } else if (request.command === 'SCAN_VSCODE_EXTENSIONS') {
        const scan = scanVscodeExtensions();
        response = scan.ok
          ? {
              ...base,
              ok: true,
              payload: { extensions: scan.extensions, vscodeVersion: scan.vscodeVersion },
            }
          : { ...base, ok: false, error: scan.error };
      } else if (request.command === 'READ_VSCODE_EXTENSION_ACTIVITY') {
        const activity = readVscodeExtensionActivity();
        response = {
          ...base,
          ok: true,
          payload: { events: activity.events, warnings: activity.warnings },
        };
      } else if (request.command === 'PROMPT_IDENTIFY') {
        const raw = request.payload;
        const sessionCode =
          raw && typeof raw === 'object' && typeof (raw as PromptIdentifyPayload).sessionCode === 'string'
            ? (raw as PromptIdentifyPayload).sessionCode.trim().toUpperCase()
            : '';
        if (!sessionCode) {
          response = { ...base, ok: false, error: 'Thiếu mã phiên trong lệnh PROMPT_IDENTIFY.' };
        } else {
          const examLabel =
            raw && typeof raw === 'object' && typeof (raw as PromptIdentifyPayload).examLabel === 'string'
              ? (raw as PromptIdentifyPayload).examLabel
              : undefined;
          const event: IdentifyRequiredEvent = { sessionCode, examLabel };
          this.statusMessage = examLabel
            ? `Giảng viên yêu cầu nhập MSSV để vào: ${examLabel}`
            : 'Giảng viên yêu cầu nhập MSSV để vào phiên thi.';
          this.emitState();
          this.emit('identifyRequired', event);
          response = { ...base, ok: true, payload: { accepted: true } };
        }
      } else if (request.command === 'CANCEL_IDENTIFY') {
        this.emit('identifyCancelled');
        this.statusMessage = this.tcp && !this.tcp.destroyed
          ? `Đã gắn với Hub ${this.hubHostname ?? ''}.`
          : this.statusMessage;
        this.emitState();
        response = { ...base, ok: true, payload: { cancelled: true } };
      } else {
        response = { ...base, ok: false, error: `Lệnh không hỗ trợ: ${String(request.command)}` };
      }
    } catch (err) {
      response = {
        ...base,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }

    sock.write(encodeWireMessage({ type: 'command_response', response }));
  }
}
