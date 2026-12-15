import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { HttpThrottlerGuard } from './common/http-throttler.guard';
import { HealthModule } from './health/health.module';
import { AuthModule } from './auth/auth.module';
import { AccountsModule } from './accounts/accounts.module';
import { ExamSessionModule } from './exam-session/exam-session.module';
import { SubmissionModule } from './submission/submission.module';
import { GradingModule } from './grading/grading.module';
import { ExamAuthoringModule } from './exam-authoring/exam-authoring.module';
import { ExamBankModule } from './exam-bank/exam-bank.module';
import { CourseModule } from './course/course.module';
import { MasterDataModule } from './master-data/master-data.module';
import { GradeExportModule } from './grade-export/grade-export.module';
import { IdeExtensionsModule } from './ide-extensions/ide-extensions.module';
import { PlaygroundModule } from './playground/playground.module';
import { buildRedisConnection } from './shared/redis-connection';
import { dataSourceOptions } from './database/data-source';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRoot(dataSourceOptions),
    /**
     * Redis cho hàng đợi chấm điểm. CLAUDE.md: Redis dùng cho trạng thái
     * sống và hàng đợi, KHÔNG dùng làm nơi lưu dữ liệu bền — nên không
     * có sự thật nào chỉ tồn tại ở đây. Tiến độ chấm đọc từ
     * `grading_result` trong Postgres, chính vì lý do đó.
     *
     * Thông số kết nối do `buildRedisConnection` dựng từ env — xem
     * shared/redis-connection.ts. Nó throw khi cấu hình thiếu/sai, và throw
     * trong useFactory làm Nest dừng bootstrap: cấu hình hỏng phải nổ lúc
     * khởi động, không phải lúc giảng viên bấm chấm và nhận 500.
     */
    BullModule.forRootAsync({
      useFactory: () => ({
        /**
         * Ưu tiên REDIS_URL (một URI từ Aiven/Upstash/…), rơi về
         * REDIS_HOST/PORT/… cho Redis trong docker-compose. Quy tắc và các
         * cạm bẫy (username rỗng, rediss vs redis, db != 0) nằm trong
         * shared/redis-connection.ts cùng test của nó — ở đây chỉ gọi.
         *
         * Cấu hình sai phải nổ LÚC KHỞI ĐỘNG, không phải lúc giảng viên bấm
         * chấm và nhận 500: buildRedisConnection throw, và throw trong
         * useFactory làm Nest dừng bootstrap.
         */
        connection: buildRedisConnection(process.env),
        /**
         * Không gian khoá RIÊNG cho test. `'bull'` là mặc định của BullMQ,
         * nên ngoài test không có gì đổi.
         *
         * Vì sao cần (2026-09-15, mất một buổi để tìm ra): một hàng đợi
         * BullMQ là tài nguyên TOÀN CỤC theo Redis, không thuộc về tiến
         * trình nào. `pnpm --filter api dev` đang chạy trong một terminal
         * khác cũng đăng ký một worker trên đúng hàng đợi `grading` ấy, và
         * nó GIÀNH job của bộ e2e — rồi chấm bằng provider của CHÍNH NÓ,
         * chạy từ `dist/` cũ, với `NODE_ENV` không phải `test`.
         *
         * Triệu chứng hôm đó: 5 test đỏ với `modelUsed: null`, và
         * `failedReason` trong Redis là một lỗi HTTP 400 của Anthropic —
         * trong khi provider mà chính tiến trình test bind vào là
         * `keyword-match@1`, đã kiểm bằng probe. Hai sự thật mâu thuẫn cho
         * tới khi đọc `stacktrace` của job và thấy đường dẫn `dist\src\`.
         *
         * Guard `NODE_ENV === 'test'` ở `grading.module.ts` chặn tiến trình
         * TEST gọi API tính tiền. Prefix này chặn tiến trình KHÁC nhìn thấy
         * job của test — cần cả hai, vì cái thứ nhất không với tới được một
         * tiến trình mà bộ test không điều khiển.
         */
        /**
         * `BULL_PREFIX` tách local/tunnel khỏi worker production khi dùng
         * chung Redis cloud. Không set = `bull` (prod). Test vẫn `bull-test`.
         * Nếu local và prod cùng prefix `bull`, worker prod có thể giành job
         * playground rồi fail `spawn docker ENOENT` (server không có Docker).
         */
        prefix:
          process.env.NODE_ENV === 'test'
            ? 'bull-test'
            : (process.env.BULL_PREFIX?.trim() || 'bull'),
      }),
    }),
    // Powers ExamSessionScheduler (the finalize sweep). Registered once,
    // app-wide, as @nestjs/schedule requires. Its intervals are cleared
    // on module destroy, so `app.close()` in the e2e specs leaves no
    // timer behind.
    ScheduleModule.forRoot(),
    // Global HTTP rate limiting: 120 req/min per IP by default; sensitive auth/sandbox routes
    // override with tighter `@Throttle(...)` limits. Disabled in `NODE_ENV=test` unless
    // `ENABLE_THROTTLER_IN_TEST=1` so existing e2e suites remain deterministic.
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
      skipIf: () => process.env.NODE_ENV === 'test' && process.env.ENABLE_THROTTLER_IN_TEST !== '1',
    }),
    HealthModule,
    AuthModule,
    AccountsModule,
    ExamSessionModule,
    SubmissionModule,
    GradingModule,
    ExamAuthoringModule,
    ExamBankModule,
    CourseModule,
    MasterDataModule,
    GradeExportModule,
    IdeExtensionsModule,
    PlaygroundModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: HttpThrottlerGuard }],
})
export class AppModule {}
