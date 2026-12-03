import { IsIn, IsString, MaxLength } from 'class-validator';

/**
 * Đuôi file mã đáp án — ba ngôn ngữ mà `sandboxLanguage` nhận (cpp, python, java). Java chỉ chạy qua bộ chạy gọi hàm khi
 * gói test có harness `java_function` (spec C, 5.6); đuôi này chỉ cho phép lưu mã, không đổi đường chạy.
 */
export const ANSWER_SOURCE_EXTENSIONS = ['cpp', 'py', 'java'] as const;

export type AnswerSourceExtension = (typeof ANSWER_SOURCE_EXTENSIONS)[number];

export class RequestAnswerSourceUploadDto {
  @IsIn(ANSWER_SOURCE_EXTENSIONS, { message: 'extension phải là "cpp", "py" hoặc "java"' })
  extension!: AnswerSourceExtension;
}

/**
 * Khoá tạm mà `upload-url` đã trả. Service kiểm KHUÔN và tiền tố của phiên; DTO chỉ chặn kích thước vô lý để một chuỗi
 * khổng lồ không đi sâu vào regex hay lời gọi kho.
 */
export class ConfirmAnswerSourceDto {
  @IsString()
  @MaxLength(512)
  storageKey!: string;
}
