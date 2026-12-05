import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { RequiredDeliverable } from './submission-uploader';
import { buildMockDeliverable } from './mock-deliverable';

const student = { fullName: 'Sinh viên test 01', studentId: 'MSSVTEST01' };

function deliverable(overrides: Partial<RequiredDeliverable>): RequiredDeliverable {
  return {
    id: 'd1',
    requiredFilename: 'Cau1.docx',
    deliverableType: 'document',
    ...overrides,
  };
}

function entryNames(zip: JSZip): string[] {
  return Object.values(zip.files)
    .filter((file) => !file.dir)
    .map((file) => file.name)
    .sort();
}

describe('buildMockDeliverable', () => {
  it('writes plain text for a non-archive deliverable', async () => {
    const buffer = await buildMockDeliverable(student, deliverable({}));
    const text = buffer.toString('utf8');
    expect(text).toContain('MSSVTEST01');
    expect(text).toContain('Cau1.docx');
  });

  it('writes a real zip holding exactly the entries the server rendered for this student', async () => {
    const buffer = await buildMockDeliverable(
      student,
      deliverable({
        requiredFilename: 'BaiThi.zip',
        deliverableType: 'code_project',
        entries: ['Main.java', 'BaoCao.docx'],
      }),
    );

    const zip = await JSZip.loadAsync(buffer);
    expect(entryNames(zip)).toEqual(['BaoCao.docx', 'Main.java']);
    expect(await zip.file('Main.java')?.async('string')).toContain('MSSVTEST01');
  });

  it('writes a single default entry when a zip deliverable declares no entries', async () => {
    const buffer = await buildMockDeliverable(
      student,
      deliverable({ requiredFilename: 'BaiNop.zip', deliverableType: 'code_project' }),
    );

    const zip = await JSZip.loadAsync(buffer);
    expect(entryNames(zip)).toEqual(['bai-lam.txt']);
  });

  it('treats an empty entries list the same as no entries', async () => {
    const buffer = await buildMockDeliverable(
      student,
      deliverable({ requiredFilename: 'BaiNop.zip', entries: [] }),
    );

    const zip = await JSZip.loadAsync(buffer);
    expect(entryNames(zip)).toEqual(['bai-lam.txt']);
  });

  it('pads a text deliverable to exactly minBytes', async () => {
    const buffer = await buildMockDeliverable(student, deliverable({}), { minBytes: 300_000 });
    expect(buffer.length).toBe(300_000);
    expect(buffer.toString('utf8')).toContain('MSSVTEST01');
  });

  it('never truncates a text deliverable when minBytes is smaller than its natural size', async () => {
    const natural = await buildMockDeliverable(student, deliverable({}));
    const buffer = await buildMockDeliverable(student, deliverable({}), { minBytes: 10 });
    expect(buffer.length).toBe(natural.length);
  });

  it('pads a zip to exactly minBytes and keeps the entries the server expects readable', async () => {
    const buffer = await buildMockDeliverable(
      student,
      deliverable({
        requiredFilename: 'BaiThi.zip',
        deliverableType: 'code_project',
        entries: ['Main.java', 'BaoCao.docx'],
      }),
      { minBytes: 1024 * 1024 },
    );

    expect(buffer.length).toBe(1024 * 1024);
    const zip = await JSZip.loadAsync(buffer);
    expect(entryNames(zip)).toEqual(['BaoCao.docx', 'Main.java']);
    expect(await zip.file('Main.java')?.async('string')).toContain('MSSVTEST01');
  });

  it('pads a zip to exactly minBytes even for a small target', async () => {
    const natural = await buildMockDeliverable(
      student,
      deliverable({ requiredFilename: 'BaiNop.zip', deliverableType: 'code_project' }),
    );
    const target = natural.length + 777;
    const buffer = await buildMockDeliverable(
      student,
      deliverable({ requiredFilename: 'BaiNop.zip', deliverableType: 'code_project' }),
      { minBytes: target },
    );
    expect(buffer.length).toBe(target);
    const zip = await JSZip.loadAsync(buffer);
    expect(entryNames(zip)).toEqual(['bai-lam.txt']);
  });

  it('leaves a zip untouched when minBytes is smaller than its natural size', async () => {
    const natural = await buildMockDeliverable(
      student,
      deliverable({ requiredFilename: 'BaiNop.zip', deliverableType: 'code_project' }),
    );
    const buffer = await buildMockDeliverable(
      student,
      deliverable({ requiredFilename: 'BaiNop.zip', deliverableType: 'code_project' }),
      { minBytes: 100 },
    );
    expect(buffer.length).toBe(natural.length);
  });

  it('keeps a .rar deliverable as text, since no agent-side library can write a real rar', async () => {
    const buffer = await buildMockDeliverable(
      student,
      deliverable({ requiredFilename: 'BaiThi.rar', entries: ['Main.java'] }),
    );
    expect(buffer.toString('utf8')).toContain('BaiThi.rar');
  });
});
