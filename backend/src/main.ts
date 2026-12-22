import './telemetry/register';
import { NestFactory } from '@nestjs/core';
import { INestApplication, Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { AppModule } from './app.module';
import { PrismaService } from './prisma.service';
import { AppLogger } from './logger/app-logger';
import { validateEnv } from './env.validation';
import * as express from 'express';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { StellarNetworkService } from './common/stellar-network.service';
import { contractCallsRegistry, poolMetricsRegistry, rateLimitMetricsRegistry } from './common/metrics.registry';
import { ValidationExceptionFilter } from './common/validation-exception.filter';
import { AllExceptionsFilter } from './common/all-exceptions.filter';
import { LoggerService } from './logger/logger.service';
import { DdosProtectionMiddleware } from './security/ddos-protection.middleware';
import { RequestLoggingMiddleware } from './security/request-logging.middleware';
import { createCorsConfig } from './common/cors.config';
import {
  createGracefulShutdownController,
  takeOverShutdownSignals,
} from './common/graceful-shutdown';

/**
 * Configures and serves the interactive Swagger UI and consolidated OpenAPI
 * document at /api/docs.
 *
 * OpenAPI 3.1 is generated from the controller decorators via @nestjs/swagger's
 * reflection, so it always reflects the currently-registered REST endpoints.
 *
 * Gating rules:
 *  - SWAGGER_UI_ENABLED=true  -> always enabled
 *  - SWAGGER_UI_ENABLED=false -> always disabled
 *  - NODE_ENV=production      -> disabled by default (secure by default)
 *  - otherwise (dev/staging)  -> enabled
 */
function setupSwagger(app: INestApplication): void {
  const nodeEnv = process.env.NODE_ENV ?? 'development';

  let enabled: boolean;
  if (process.env.SWAGGER_UI_ENABLED !== undefined) {
    enabled = process.env.SWAGGER_UI_ENABLED === 'true';
  } else {
    enabled = nodeEnv !== 'production';
  }

  if (!enabled) {
    return;
  }

  const config = new DocumentBuilder()
    .setTitle('CarbonLedger API')
    .setDescription(
      'Verified carbon credits. Permanent retirement. Full provenance.\n\n' +
        '## Authentication\n' +
        '- **JWT** (Bearer) — use `POST /api/v1/auth/verify` to obtain an access token.\n' +
        '- **API Key** (`X-Api-Key`) — for the public API gateway endpoints.\n\n' +
        '## Versioning\n' +
        'All routes are served under `/api/v1/`.\n\n' +
        '## CarbonError codes\n' +
        '| Code | Name |\n' +
        '|------|------|\n' +
        '| 1  | ProjectNotFound |\n' +
        '| 2  | ProjectNotVerified |\n' +
        '| 3  | ProjectSuspended |\n' +
        '| 4  | InsufficientCredits |\n' +
        '| 5  | AlreadyRetired |\n' +
        '| 6  | SerialNumberConflict |\n' +
        '| 7  | UnauthorizedVerifier |\n' +
        '| 8  | UnauthorizedOracle |\n' +
        '| 9  | InvalidVintageYear |\n' +
        '| 10 | ListingNotFound |\n' +
        '| 11 | InsufficientLiquidity |\n' +
        '| 12 | PriceNotSet |\n' +
        '| 13 | MonitoringDataStale |\n' +
        '| 14 | DoubleCountingDetected |\n' +
        '| 15 | RetirementIrreversible |\n' +
        '| 16 | ZeroAmountNotAllowed |\n' +
        '| 17 | ProjectAlreadyExists |\n' +
        '| 18 | InvalidSerialRange |',
    )
    .setVersion('1.0')
    .setContact('CarbonLedger', 'https://carbonledger.io', '')
    .addBearerAuth()
    .addApiKey({ type: 'apiKey', in: 'header', name: 'X-Api-Key', description: 'Public API gateway key' }, 'X-Api-Key')
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup('/api/docs', app, document, {
    customSiteTitle: 'CarbonLedger API Docs',
    swaggerOptions: { persistAuthorization: true },
    jsonDocumentUrl: '/api/docs/json',
    yamlDocumentUrl: '/api/docs/yaml',
  });
}

async function bootstrap() {
  validateEnv();

  // #1689: Winston-backed JSON logger. Every `new Logger(Context)` in the app
  // writes through it, so each line carries timestamp, level, service,
  // correlationId, context and message.
  const app = await NestFactory.create(AppModule, {
    logger: new AppLogger(),
  });

  // #1076: DDoS-protection headers middleware — security headers + CF passthrough.
  // Applied before any other middleware so all responses carry the headers.
  const ddosMiddleware = new DdosProtectionMiddleware();
  app.use((req: any, res: any, next: any) => ddosMiddleware.use(req, res, next));

  // #1020: Request logging middleware — logs all API requests in structured JSON format
  // Includes: timestamp, method, path, status code, duration, user ID (when authenticated), errors
  const requestLoggingMiddleware = new RequestLoggingMiddleware();
  app.use((req: any, res: any, next: any) => requestLoggingMiddleware.use(req, res, next));

  // #1684: Response compression — gzip responses larger than 1 kB.
  // The default filter skips already-compressed content types (images, archives, etc.).
  app.use(
    compression({
      threshold: 1024,
      filter: (req: any, res: any) => {
        const type = String(res.getHeader('Content-Type') ?? '');
        if (/^(image\/(jpeg|png|gif|webp|avif)|application\/(zip|gzip|pdf|octet-stream))/.test(type)) {
          return false;
        }
        return compression.filter(req, res);
      },
    }),
  );

  const bodyLimit = process.env.BODY_SIZE_LIMIT ?? '10kb';
  app.use(express.json({ limit: bodyLimit }));
  app.use(express.urlencoded({ extended: true, limit: bodyLimit }));

  // Required so the HTTP-only refresh-token cookie set by AuthController
  // can be read back from req.cookies on /auth/refresh and /auth/logout.
  app.use(cookieParser());

  // URI-based versioning: /api/v1/... and /api/v2/...
  // - v1 controllers use @Controller('resource') with VERSION_NEUTRAL (global prefix api/v1)
  // - v2 controllers use @Controller({ path: 'resource', version: '2' })
  // The global prefix is set to 'api' and versioning adds /v{n}/ automatically.
  app.setGlobalPrefix('api');
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',   // Controllers without @Version() default to v1
    prefix: 'v',
  });

  // Fix mass assignment (API3): strip unknown fields globally.
  // exceptionFactory passes structured errors so ValidationErrorFilter
  // can map them to the CarbonLedger error catalog format.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) => {
        const { BadRequestException } = require('@nestjs/common');
        return new BadRequestException({
          message: errors
            .map((e) => Object.values(e.constraints ?? {}).join(', '))
            .filter(Boolean),
          errors,
        });
      },
    }),
  );

  // Maps class-validator errors to a field-level response while preserving HTTP 400.
  app.useGlobalFilters(new ValidationErrorFilter());

  // Catch-all fallback (#966): standardizes every response NOT already handled by a
  // more specific filter above (ThrottlerExceptionFilter, StellarUnavailableExceptionFilter,
  // ValidationErrorFilter) into the CarbonLedger error envelope, and collapses
  // unexpected 5xx errors to a generic message so internals never leak to callers.
  // Must be registered LAST — global filters are tried in registration order and this
  // one's bare @Catch() matches every exception, so anything registered after it would
  // never run.
  app.useGlobalFilters(new AllExceptionsFilter(app.get(LoggerService)));

  // Fix API6: limit request body to 1 MB to prevent resource exhaustion
  app.use(require('express').json({ limit: '1mb' }));
  app.use(require('express').urlencoded({ limit: '1mb', extended: true }));

  // ── Keep-alive ─────────────────────────────────────────────────────────────
  // Ensure all responses use keep-alive to prevent ECONNRESET under load
  app.use((_req: any, res: any, next: any) => {
    res.setHeader('Connection', 'keep-alive');
    next();
  });

  // Graceful shutdown (issue #1695): count in-flight requests so SIGTERM can
  // drain them before the database is disconnected.
  const shutdown = createGracefulShutdownController(app);
  app.use(shutdown.middleware);

  // Enable Nest lifecycle hooks (beforeApplicationShutdown / shutdown) so that
  // Prisma, Redis and BullMQ teardown runs on app.close(). The default signal
  // listeners Nest installs here are replaced below: they close the database
  // before in-flight requests have finished.
  app.enableShutdownHooks();

  // ── Security headers (#1077) ───────────────────────────────────────────────
  // Applied to every response to harden the API against common attacks.
  // The frontend (Next.js) applies its own CSP; these headers protect the API.
  app.use((_req: any, res: any, next: any) => {
    // Prevent MIME-type sniffing attacks
    res.setHeader('X-Content-Type-Options', 'nosniff');

    // Prevent the API from being embedded in iframes
    res.setHeader('X-Frame-Options', 'DENY');

    // Control how much referrer information is sent
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    // Disable browser features the API never needs
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');

    // Restrict cross-origin resource sharing at the HTTP layer
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');

    // In production, enforce HTTPS for 2 years
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
    }

    // API-level CSP: restrictive since the API serves JSON, not HTML
    // Prevents browsers from interpreting API responses as runnable content
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'",
    );

    next();
  });

  // ── CORS (#1461) ───────────────────────────────────────────────────────────
  // Every environment uses an explicit CORS_ORIGINS allowlist. Production
  // rejects missing, invalid, and wildcard configuration during startup.
  app.enableCors(createCorsConfig());

  const stellarNetwork = app.get(StellarNetworkService);
  const httpAdapter = app.getHttpAdapter();
  httpAdapter.get("/health", (_req: any, res: any) => {
    res.status(200).json({ status: "ok", timestamp: new Date().toISOString() });
  });

  // Readiness — DB, Redis and Stellar connectivity must be reachable.
  // While draining (post-SIGTERM) this reports 503 so the load balancer /
  // kubelet stops routing new requests to this pod.
  httpAdapter.get('/health/ready', async (_req: any, res: any) => {
    if (shutdown.isShuttingDown()) {
      res.status(503).json({
        status: 'shutting_down',
        checks: {},
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const checks: Record<string, string> = {};
    let healthy = true;

    // DB check
    try {
      const prisma = app.get(PrismaService);
      await prisma.$queryRaw`SELECT 1`;
      checks.db = 'ok';
    } catch (err: any) {
      checks.db = `error: ${err.message}`;
      healthy = false;
    }

    // Redis check
    try {
      const Redis = require('ioredis');
      const redis = new Redis({
        host:        process.env.REDIS_HOST     || 'localhost',
        port:        parseInt(process.env.REDIS_PORT || '6379'),
        password:    process.env.REDIS_PASSWORD || undefined,
        connectTimeout: 2000,
        lazyConnect: true,
      });
      await redis.connect();
      await redis.ping();
      redis.disconnect();
      checks.redis = 'ok';
    } catch (err: any) {
      checks.redis = `error: ${err.message}`;
      healthy = false;
    }

    // Stellar Horizon / Soroban RPC check
    try {
      const stellarCheck = await stellarNetwork.checkConnectivity();
      if (!stellarCheck.healthy) {
        healthy = false;
        checks.stellar = `horizon: ${stellarCheck.horizon.details ?? 'ok'}, rpc: ${stellarCheck.rpc.details ?? 'ok'}`;
      } else {
        checks.stellar = 'ok';
      }
    } catch (err: any) {
      checks.stellar = `error: ${err.message}`;
      healthy = false;
    }

    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      checks,
      timestamp: new Date().toISOString(),
    });
  });

  // OpenAPI + Swagger UI — interactive API explorer at /api/docs.
  // Enabled by default in development and staging; disabled in production
  // unless explicitly enabled with SWAGGER_UI_ENABLED=true.
  setupSwagger(app);

  // Prometheus-compatible metrics endpoint.
  // Scraped by Grafana Agent / Prometheus at /metrics.
  // No authentication — metrics contain no sensitive data, only counters.
  httpAdapter.get('/metrics', (_req: any, res: any) => {
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(
      contractCallsRegistry.toPrometheusText() +
      poolMetricsRegistry.toPrometheusText() +
      rateLimitMetricsRegistry.toPrometheusText(),
    );
  });

  await app.listen(process.env.PORT ?? 3001);

  // SIGTERM/SIGINT: drain in-flight HTTP requests (up to 30 s), then close
  // the app, which disconnects Prisma/Redis and stops BullMQ workers.
  // Kubernetes terminationGracePeriodSeconds must exceed this window (35 s).
  takeOverShutdownSignals((signal) => shutdown.shutdownGracefully(signal));
}

const processLogger = new Logger('Process');

process.on('unhandledRejection', (reason) => {
  processLogger.error(
    'Unhandled promise rejection',
    reason instanceof Error ? reason.stack : undefined,
    { event: 'unhandledRejection', reason: reason instanceof Error ? reason.message : reason },
  );
});

bootstrap();
