import { validate } from 'class-validator';
import { RequestAnswerSourceUploadDto } from './answer-source.dto';

async function messagesFor(extension: string): Promise<string[]> {
  const dto = Object.assign(new RequestAnswerSourceUploadDto(), { extension });
  return (await validate(dto)).flatMap((error) => Object.values(error.constraints ?? {}));
}

describe('RequestAnswerSourceUploadDto - đuôi mã đáp án', () => {
  it.each(['cpp', 'py', 'java'])('nhận %s', async (extension) => {
    expect(await messagesFor(extension)).toEqual([]);
  });

  it('từ chối đuôi ngoài danh sách và nói rõ ba đuôi được nhận', async () => {
    const messages = await messagesFor('class');
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('"java"');
  });
});
