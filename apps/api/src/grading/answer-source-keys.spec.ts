import { pendingKeyPattern, sourceKeyPattern } from './answer-source-keys';

const SESSION = '3f2b8c1e-6a4d-4b7e-9c2a-1d5e8f0a7b6c';
const OTHER_SESSION = '7a9e0d2c-1b3f-4e5a-8d6c-2f4b6a8e0c1d';
const UUID = '0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d';
const SHA = 'a'.repeat(64);

describe('khoá mã đáp án tạm (pending) của đúng phiên', () => {
  it.each(['cpp', 'py', 'java'])('nhận đuôi .%s và trả đuôi ở nhóm 1', (ext) => {
    expect(pendingKeyPattern(SESSION).exec(`grading-reference/${SESSION}/pending-${UUID}.${ext}`)?.[1]).toBe(ext);
  });

  it('từ chối đuôi ngoài danh sách', () => {
    for (const ext of ['class', 'exe']) {
      expect(pendingKeyPattern(SESSION).exec(`grading-reference/${SESSION}/pending-${UUID}.${ext}`)).toBeNull();
    }
  });

  it('từ chối khoá của phiên khác và uuid không đúng khuôn', () => {
    expect(pendingKeyPattern(SESSION).exec(`grading-reference/${OTHER_SESSION}/pending-${UUID}.java`)).toBeNull();
    expect(pendingKeyPattern(SESSION).exec(`grading-reference/${SESSION}/pending-khong-phai-uuid.java`)).toBeNull();
  });
});

describe('khoá mã nguồn theo băm (source) của đúng phiên', () => {
  it.each(['cpp', 'py', 'java'])('nhận đuôi .%s, trả băm ở nhóm 1 và đuôi ở nhóm 2', (ext) => {
    const m = sourceKeyPattern(SESSION).exec(`grading-reference/${SESSION}/source-${SHA}.${ext}`);
    expect(m?.[1]).toBe(SHA);
    expect(m?.[2]).toBe(ext);
  });

  it('từ chối băm không đủ 64 ký tự và đuôi ngoài danh sách', () => {
    expect(sourceKeyPattern(SESSION).exec(`grading-reference/${SESSION}/source-${'a'.repeat(63)}.java`)).toBeNull();
    expect(sourceKeyPattern(SESSION).exec(`grading-reference/${SESSION}/source-${SHA}.class`)).toBeNull();
  });
});
