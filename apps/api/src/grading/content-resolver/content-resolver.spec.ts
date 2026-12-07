import * as yazl from 'yazl';
import { ContentResolverRegistry } from './content-resolver.registry';
import { CodeProjectResolver } from './code-project-resolver';
import { DocumentResolver } from './document-resolver';
import { GradingInputTooLargeError } from '../extract-text';
import { MAX_GRADING_INPUT_BYTES } from '../grading.types';

function makeZip(files: Record<string, string | Buffer>): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  for (const [name, content] of Object.entries(files)) {
    zip.addBuffer(Buffer.isBuffer(content) ? content : Buffer.from(content), name);
  }
  zip.end();
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    zip.outputStream.on('data', (c: Buffer) => chunks.push(c));
    zip.outputStream.on('end', () => resolve(Buffer.concat(chunks)));
    zip.outputStream.on('error', reject);
  });
}

describe('ContentResolverRegistry', () => {
  const registry = new ContentResolverRegistry([
    new DocumentResolver(),
    new CodeProjectResolver(),
  ]);

  it('chọn resolver theo loại ĐÃ KHAI, không đoán', () => {
    expect(registry.for('document')).toBeInstanceOf(DocumentResolver);
    expect(registry.for('code_project')).toBeInstanceOf(CodeProjectResolver);
  });

  it('T-B1: loại chưa có resolver thì NỔ, không im lặng rơi về document', () => {
    expect(() => registry.for('image')).toThrow(/chưa có resolver/i);
  });

  it('thông điệp lỗi nêu rõ LOẠI nào chưa hỗ trợ', () => {
    expect(() => registry.for('image')).toThrow(/image/);
  });
});

describe('DocumentResolver', () => {
  const resolver = new DocumentResolver();

  it('file quá lớn → GradingInputTooLargeError', async () => {
    const tooBig = Buffer.alloc(MAX_GRADING_INPUT_BYTES + 1);
    await expect(resolver.resolve(tooBig, 'Cau1.docx')).rejects.toBeInstanceOf(
      GradingInputTooLargeError,
    );
  });

  it('txt → text', async () => {
    const out = await resolver.resolve(Buffer.from('nội dung bài làm', 'utf8'), 'Cau1.txt');
    expect(out.text).toBe('nội dung bài làm');
  });

  it('pdf → rỗng (không đoán)', async () => {
    const out = await resolver.resolve(Buffer.from('%PDF-1.4 ...'), 'Cau1.pdf');
    expect(out.text).toBe('');
  });

  it('zip khai document nhưng có .java → vẫn trích mã nguồn (không đổi form tạo phiên)', async () => {
    const zip = await makeZip({
      'sol/Main.java': 'class Main { static int f() { return 1; } }\n',
      'notes.txt': 'ignore',
    });
    const out = await resolver.resolve(zip, '{SOMAY}_{MSSV}_{HOTEN}.zip');
    expect(out.text).toContain('class Main');
    expect(out.text).toContain('sol/Main.java');
    expect(out.text).not.toContain('ignore');
  });

  it('zip document không có file nguồn → rỗng', async () => {
    const zip = await makeZip({ 'report.txt': 'chỉ văn bản' });
    const out = await resolver.resolve(zip, 'BaiThi.zip');
    expect(out.text).toBe('');
  });
});

describe('CodeProjectResolver', () => {
  const resolver = new CodeProjectResolver();

  it('file .java → text khác rỗng', async () => {
    const src = 'class A { static int x = 1; }\n';
    const out = await resolver.resolve(Buffer.from(src, 'utf8'), '{MSSV}_bai.java');
    expect(out.text).toBe(src);
  });

  it('file quá lớn → GradingInputTooLargeError', async () => {
    const tooBig = Buffer.alloc(MAX_GRADING_INPUT_BYTES + 1);
    await expect(resolver.resolve(tooBig, 'Main.java')).rejects.toBeInstanceOf(
      GradingInputTooLargeError,
    );
  });
});
