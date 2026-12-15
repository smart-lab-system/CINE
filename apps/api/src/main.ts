import 'reflect-metadata';
// Must run before `./app.module` is imported below. `app.module.ts`
// statically imports ExamSessionModule -> ExamSessionGateway, whose
// `@WebSocketGateway({ cors: { origin: process.env.WEB_ORIGIN ... } })`
// decorator argument is evaluated the instant that file is `require`d —
// i.e. as a side effect of the `AppModule` import below, well before
// `NestFactory.create()` runs any Nest lifecycle code (including
// `ConfigModule.forRoot()`). Without this, `process.env.WEB_ORIGIN` can
// still be undefined when the gateway reads it, while `main.ts`'s own
// HTTP CORS (further down, inside `bootstrap()`) reads it later and would
// see a value — the two could silently diverge. Same pattern already used
// in `./database/data-source.ts` for the same reason; ours must come
// first because CommonJS `require()` runs each import in this file's
// top-to-bottom order, and `AppModule`'s import chain reaches
// `data-source.ts` (and its own `dotenv/config`) only *after* it reaches
// `ExamSessionModule`/the gateway — too late to help here.
import 'dotenv/config';
import { existsSync } from 'node:fs';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { PostgresExceptionFilter } from './common/postgres-exception.filter';
import { resolveDockerBin } from './sandbox-worker/docker-cli';

/** Cursor/Nest trên Windows thường thiếu Docker trong PATH - gắn sớm trước mọi spawn. */
function ensureDockerOnPath(): void {
  if (process.platform !== 'win32') return;
  try {
    const bin = resolveDockerBin();
    process.env.DOCKER_BIN = bin;
    const dir = bin.replace(/[/\\][^/\\]+$/, '');
    if (dir && existsSync(dir)) {
      const pathEnv = process.env.PATH ?? process.env.Path ?? '';
      if (!pathEnv.toLowerCase().includes(dir.toLowerCase())) {
        process.env.PATH = `${dir};${pathEnv}`;
      }
    }
    // console: Nest Logger trước NestFactory đôi khi không hiện trong terminal watch.
    console.log(`[Bootstrap] Docker CLI → ${bin}`);
  } catch (e) {
    console.error('[Bootstrap] Docker CLI chưa sẵn sàng:', e instanceof Error ? e.message : e);
  }
}

ensureDockerOnPath();

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // Trust the first reverse-proxy hop (Railway / Nginx / Cloudflare) so `req.ip` reflects
  // the real client IP for `@nestjs/throttler` rate limiting.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);
  // Security headers (`X-Content-Type-Options`, `X-Frame-Options`, `HSTS`, `Referrer-Policy`, ...).
  // `crossOriginResourcePolicy: 'cross-origin'` allows the Vercel web app to render PNG captures
  // and files fetched from the Railway API origin.
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cookieParser());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  // Manually instantiated (`new`), so Nest's DI never runs property
  // injection on it — PostgresExceptionFilter's inherited
  // `httpAdapterHost` would stay undefined without this, and its fallback
  // path (`super.catch()`, for an unmapped Postgres error code) would
  // itself crash on a missing `applicationRef`. This is the same pattern
  // NestJS's own docs use for a manually-registered "catch everything"
  // filter.
  const { httpAdapter } = app.get(HttpAdapterHost);
  app.useGlobalFilters(new PostgresExceptionFilter(httpAdapter));
  // Nest's ApplicationConfig has no default WebSocket adapter (it's `null`
  // until set here) — without this, ExamSessionGateway ("/exam-live")
  // throws at connection time (WebSocketsController calls
  // `adapter.bindClientConnect` unconditionally). Verified against
  // node_modules/@nestjs/core for this NestJS 10.4.4 install.
  app.useWebSocketAdapter(new IoAdapter(app));

  if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_SWAGGER === 'true') {
    const config = new DocumentBuilder()
      .setTitle('CINE API')
      .setVersion('0.1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api-docs', app, document);
  }

  app.enableCors({
    origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
    credentials: true,
    // Cho web đọc tên file tải về (exam-bank export.docx, …). Không expose thì
    // fetch() chỉ thấy null và client fallback thành de-thi-<uuid>.
    exposedHeaders: ['Content-Disposition'],
  });

  const port = process.env.PORT ?? 4000;
  await app.listen(port);
}

// Without a .catch(), a startup failure (DB unreachable, port already in
// use — hit for real during the Task 9 demo run when a leftover dev
// server from an earlier session was still bound to 4000) becomes an
// unhandled promise rejection: Node dumps a raw internal stack trace and
// exits non-zero anyway, just without ever explaining what actually went
// wrong. This makes the same non-zero exit produce one readable line
// first.
bootstrap().catch((error) => {
  console.error('API failed to start:', error instanceof Error ? error.message : error);
  process.exit(1);
});
