import { createHash } from 'node:crypto';
import { deflateSync } from 'node:zlib';

export type ConsoleLineTone =
  | 'meta'
  | 'divider'
  | 'cmd'
  | 'ok'
  | 'err'
  | 'dim'
  | 'stdin'
  | 'out'
  | 'out_warn'
  | 'seal';

export interface ConsoleLine {
  tone: ConsoleLineTone;
  text: string;
}

export interface CaptureIntegrityPayload {
  workerNode: string;
  capturedAtIso: string;
  caseName: string;
  status: string;
  compilerCmd: string | null;
  runCmd: string | null;
  stdinText: string;
  rawStdout: string;
  rawStderr: string;
  exitCode: number | null;
  wallMs: number;
}

/**
 * Tính mã băm toàn vẹn SHA-256 trên toàn bộ dữ liệu gốc của lượt chạy Worker.
 * Bất kỳ chỉnh sửa 1 ký tự nào ở DB đều làm sai lệch mã băm này khi kiểm chứng lại.
 */
export function computeCaptureIntegrityHash(payload: CaptureIntegrityPayload): string {
  const canonical = JSON.stringify({
    workerNode: payload.workerNode,
    capturedAtIso: payload.capturedAtIso,
    caseName: payload.caseName,
    status: payload.status,
    compilerCmd: payload.compilerCmd ?? null,
    runCmd: payload.runCmd ?? null,
    stdinText: payload.stdinText,
    rawStdout: payload.rawStdout,
    rawStderr: payload.rawStderr,
    exitCode: payload.exitCode ?? null,
    wallMs: payload.wallMs,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function verifyCaptureIntegrity(
  payload: CaptureIntegrityPayload,
  storedSha256: string,
): { valid: boolean; expectedSha256: string; storedSha256: string } {
  const expectedSha256 = computeCaptureIntegrityHash(payload);
  return {
    valid: expectedSha256 === storedSha256,
    expectedSha256,
    storedSha256,
  };
}

export function buildSealId(mssv: string, caseName: string, integritySha256: string): string {
  const safeMssv = (mssv || 'UNKNOWN').replace(/[^A-Za-z0-9]/g, '').slice(0, 12);
  const safeCase = (caseName || 'CASE').replace(/[^A-Za-z0-9_]/g, '').toUpperCase().slice(0, 10);
  const shortHash = integritySha256.slice(0, 8).toUpperCase();
  return `SEAL-${safeMssv}-${safeCase}-${shortHash}`;
}

export function buildConsoleTranscriptLines(params: {
  workerNode: string;
  capturedAtIso: string;
  studentLabel: string;
  caseName: string;
  status: string;
  compilerCmd: string | null;
  compileOk: boolean;
  compileMs: number;
  compileLog: string;
  runCmd: string | null;
  stdinText: string;
  rawStdout: string;
  rawStderr: string;
  exitCode: number | null;
  wallMs: number;
  peakMemKb: number | null;
  sealId: string;
}): ConsoleLine[] {
  const lines: ConsoleLine[] = [
    { tone: 'meta', text: `[CINE WORKER CAPTURE]  ${params.capturedAtIso}  |  Node: ${params.workerNode}` },
    { tone: 'meta', text: `[SUBMISSION]           ${params.studentLabel}  |  Case: ${params.caseName}` },
    { tone: 'divider', text: '------------------------------------------------------------------------------------------' },
  ];

  if (params.compilerCmd) {
    lines.push({ tone: 'cmd', text: `$ ${params.compilerCmd}` });
  }

  if (!params.compileOk) {
    const errLines = (params.compileLog || 'Compilation failed').split(/\r?\n/).slice(0, 10);
    for (const l of errLines) lines.push({ tone: 'err', text: l });
    lines.push({
      tone: 'err',
      text: `[COMPILE FAILED] exit=1  |  elapsed=${params.compileMs}ms  |  test execution skipped`,
    });
  } else {
    if (params.compilerCmd) {
      lines.push({ tone: 'ok', text: `[COMPILE OK] exit=0  |  elapsed=${params.compileMs}ms` });
    }
    if (params.runCmd) {
      lines.push({ tone: 'cmd', text: `$ ${params.runCmd}` });
    }
    lines.push({ tone: 'dim', text: `--- stdin (${Buffer.byteLength(params.stdinText, 'utf8')} bytes) ---` });
    const stdinPreview = (params.stdinText || '(empty)').replace(/\n$/, '').split(/\r?\n/).slice(0, 4);
    for (const l of stdinPreview) lines.push({ tone: 'stdin', text: l });

    lines.push({ tone: 'dim', text: '--- raw stdout / stderr (100% unmodified from worker) ---' });
    const combined = [params.rawStdout, params.rawStderr].filter(Boolean).join('\n').trimEnd();
    const outLines = (combined || '(empty output)').split(/\r?\n/).slice(0, 8);
    const outTone: ConsoleLineTone = params.status === 'pass' || params.status === 'ran' ? 'out' : 'out_warn';
    for (const l of outLines) lines.push({ tone: outTone, text: l });

    lines.push({ tone: 'divider', text: '------------------------------------------------------------------------------------------' });
    const memLabel = params.peakMemKb != null ? `${(params.peakMemKb / 1024).toFixed(1)} MB` : 'n/a';
    lines.push({
      tone: params.status === 'pass' || params.status === 'ran' ? 'ok' : 'err',
      text: `[EXECUTION END] exit=${params.exitCode ?? 0}  |  wall=${params.wallMs}ms  |  mem=${memLabel}  |  result=${params.status.toUpperCase()}`,
    });
  }

  lines.push({
    tone: 'seal',
    text: `[IMMUTABLE SEAL] ${params.sealId}  |  READ-ONLY WORKER EVIDENCE`,
  });
  return lines;
}

// ============================================================
// Pure-Node PNG Encoder (0 native dependencies, works on Win/Linux/Docker)
// ============================================================

// Compact 5x7 bitmap font for printable ASCII (32..126)
const FONT_5X7: Record<string, string[]> = {
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '"': ['01010', '01010', '00000', '00000', '00000', '00000', '00000'],
  '#': ['01010', '11111', '01010', '01010', '11111', '01010', '00000'],
  '$': ['00100', '01111', '10100', '01110', '00101', '11110', '00100'],
  '%': ['11001', '11010', '00100', '01000', '10110', '00110', '00000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  "'": ['00100', '00100', '00000', '00000', '00000', '00000', '00000'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '*': ['00000', '00100', '10101', '01110', '10101', '00100', '00000'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  ',': ['00000', '00000', '00000', '00000', '00100', '00100', '01000'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '/': ['00001', '00010', '00100', '01000', '10000', '00000', '00000'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ':': ['00000', '00100', '00100', '00000', '00100', '00100', '00000'],
  ';': ['00000', '00100', '00100', '00000', '00100', '00100', '01000'],
  '<': ['00010', '00100', '01000', '10000', '01000', '00100', '00010'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  '>': ['01000', '00100', '00010', '00001', '00010', '00100', '01000'],
  '?': ['01110', '10001', '00010', '00100', '00100', '00000', '00100'],
  '@': ['01110', '10001', '10111', '10101', '10110', '10000', '01110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '[': ['01110', '01000', '01000', '01000', '01000', '01000', '01110'],
  '\\': ['10000', '01000', '00100', '00010', '00001', '00000', '00000'],
  ']': ['01110', '00010', '00010', '00010', '00010', '00010', '01110'],
  '^': ['00100', '01010', '10001', '00000', '00000', '00000', '00000'],
  _: ['00000', '00000', '00000', '00000', '00000', '00000', '11111'],
  '`': ['01000', '00100', '00000', '00000', '00000', '00000', '00000'],
  a: ['00000', '00000', '01110', '00001', '01111', '10001', '01111'],
  b: ['10000', '10000', '11110', '10001', '10001', '10001', '11110'],
  c: ['00000', '00000', '01110', '10000', '10000', '10001', '01110'],
  d: ['00001', '00001', '01111', '10001', '10001', '10001', '01111'],
  e: ['00000', '00000', '01110', '10001', '11111', '10000', '01110'],
  f: ['00110', '01001', '01000', '11100', '01000', '01000', '01000'],
  g: ['00000', '01111', '10001', '10001', '01111', '00001', '01110'],
  h: ['10000', '10000', '11110', '10001', '10001', '10001', '10001'],
  i: ['00100', '00000', '01100', '00100', '00100', '00100', '01110'],
  j: ['00010', '00000', '00110', '00010', '00010', '10010', '01100'],
  k: ['10000', '10000', '10010', '10100', '11000', '10100', '10010'],
  l: ['01100', '00100', '00100', '00100', '00100', '00100', '01110'],
  m: ['00000', '00000', '11010', '10101', '10101', '10101', '10001'],
  n: ['00000', '00000', '11110', '10001', '10001', '10001', '10001'],
  o: ['00000', '00000', '01110', '10001', '10001', '10001', '01110'],
  p: ['00000', '11110', '10001', '10001', '11110', '10000', '10000'],
  q: ['00000', '01111', '10001', '10001', '01111', '00001', '00001'],
  r: ['00000', '00000', '10110', '11001', '10000', '10000', '10000'],
  s: ['00000', '00000', '01111', '10000', '01110', '00001', '11110'],
  t: ['01000', '01000', '11100', '01000', '01000', '01001', '00110'],
  u: ['00000', '00000', '10001', '10001', '10001', '10011', '01101'],
  v: ['00000', '00000', '10001', '10001', '10001', '01010', '00100'],
  w: ['00000', '00000', '10001', '10001', '10101', '10101', '01010'],
  x: ['00000', '00000', '10001', '01010', '00100', '01010', '10001'],
  y: ['00000', '10001', '10001', '10001', '01111', '00001', '01110'],
  z: ['00000', '00000', '11111', '00010', '00100', '01000', '11111'],
  '{': ['00010', '00100', '00100', '01000', '00100', '00100', '00010'],
  '|': ['00100', '00100', '00100', '00100', '00100', '00100', '00100'],
  '}': ['01000', '00100', '00100', '00010', '00100', '00100', '01000'],
  '~': ['00000', '00000', '01001', '10110', '00000', '00000', '00000'],
};

type RGB = [number, number, number];

const TONE_RGB: Record<ConsoleLineTone, RGB> = {
  meta: [148, 163, 184],
  divider: [51, 65, 85],
  cmd: [56, 189, 248],
  ok: [52, 211, 153],
  err: [251, 113, 133],
  dim: [100, 116, 139],
  stdin: [203, 213, 225],
  out: [248, 250, 252],
  out_warn: [253, 230, 138],
  seal: [45, 212, 191],
};

function toAscii(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, '?');
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

/**
 * Kết xuất ảnh PNG nguyên bản (RGB 8-bit) từ các dòng console của sandbox worker.
 * Không phụ thuộc thư viện native nên chạy ổn định trên mọi OS/Docker.
 */
export function renderConsolePng(lines: ConsoleLine[], headerTitle: string): Buffer {
  const scale = 2;
  const charW = 6 * scale; // 12px per char
  const charH = 9 * scale; // 18px line height
  const padX = 18;
  const topBarH = 42;
  const padY = 16;
  const maxCols = 94;
  const width = padX * 2 + maxCols * charW;
  const height = topBarH + padY * 2 + Math.max(1, lines.length) * charH + 8;

  const pixels = Buffer.alloc(width * height * 3);

  const fillRect = (x0: number, y0: number, w: number, h: number, [r, g, b]: RGB) => {
    const xEnd = Math.min(width, x0 + w);
    const yEnd = Math.min(height, y0 + h);
    for (let y = Math.max(0, y0); y < yEnd; y++) {
      for (let x = Math.max(0, x0); x < xEnd; x++) {
        const idx = (y * width + x) * 3;
        pixels[idx] = r;
        pixels[idx + 1] = g;
        pixels[idx + 2] = b;
      }
    }
  };

  const drawText = (text: string, x0: number, y0: number, color: RGB, s = scale) => {
    const ascii = toAscii(text).slice(0, maxCols);
    for (let ci = 0; ci < ascii.length; ci++) {
      const glyph = FONT_5X7[ascii[ci]] ?? FONT_5X7['?'];
      const gx = x0 + ci * (6 * s);
      for (let row = 0; row < 7; row++) {
        const bits = glyph[row];
        for (let col = 0; col < 5; col++) {
          if (bits[col] === '1') {
            fillRect(gx + col * s, y0 + row * s, s, s, color);
          }
        }
      }
    }
  };

  // Background (#0b1120)
  fillRect(0, 0, width, height, [11, 17, 32]);
  // Top bar (#1e293b)
  fillRect(0, 0, width, topBarH, [30, 41, 59]);
  // Window dots
  fillRect(16, 16, 10, 10, [239, 68, 68]);
  fillRect(34, 16, 10, 10, [245, 158, 11]);
  fillRect(52, 16, 10, 10, [16, 185, 129]);
  // Top title
  drawText(headerTitle, 76, 14, [226, 232, 240], 2);
  // Sealed badge on top right
  const badgeW = 248;
  fillRect(width - badgeW - 14, 9, badgeW, 24, [6, 78, 59]);
  drawText('SEALED - READ ONLY', width - badgeW - 4, 15, [110, 231, 183], 2);

  // Console body lines
  lines.forEach((line, idx) => {
    const y = topBarH + padY + idx * charH;
    drawText(line.text, padX, y, TONE_RGB[line.tone] ?? [226, 232, 240], scale);
  });

  // Encode raw scanlines with filter byte 0 per row
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB color type
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = deflateSync(raw, { level: 6 });

  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
