import { AdminModule } from "./admin/admin.module";
import { PauseAnalyticsModule } from "./pause-analytics/pause-analytics.module";
import { PublicApiModule } from "./public-api/public-api.module";
import { StellarModule } from "./stellar/stellar.module";
import { BlockchainModule } from './blockchain/blockchain.module';
import { WebhookModule } from "./webhook/webhook.module";
import { GraphqlModule } from "./graphql/graphql.module";
import { Module, Controller, Get, MiddlewareConsumer, NestModule, RequestMethod } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_INTERCEPTOR, APP_GUARD, APP_FILTER } from "@nestjs/core";
import { BullModule } from "@nestjs/bullmq";
import { ThrottlerModule } from "@nestjs/throttler";
import { ThrottlerStorageRedisService } from "@nest-lab/throttler-storage-redis";
import { AuthModule } from "./auth/auth.module";
import { ProjectsModule } from "./projects/projects.module";
import { CreditsModule } from "./credits/credits.module";
import { RetirementsModule } from "./retirements/retirements.module";
import { MarketplaceModule } from "./marketplace/marketplace.module";
import { OracleModule } from "./oracle/oracle.module";
import { StatsModule } from "./stats/stats.module";
import { QueueModule } from "./queue/queue.module";
import { IndexerModule } from "./indexer/indexer.module";
import { UploadsModule } from "./uploads/uploads.module";
import { ImportsModule } from "./imports/imports.module";
import { AuditModule } from "./audit/audit.module";
import { AuditInterceptor } from "./audit/audit.interceptor";
import { PrismaService } from "./prisma.service";
import { PrismaModule } from "./prisma.module";
import { VerifiersModule } from "./verifiers/verifiers.module";
import { ThrottlerExceptionFilter, ResponseAlreadySentFilter } from "./common/throttler-exception.filter";
import { CustomThrottlerGuard } from "./common/custom-throttler.guard";
import { StellarNetworkService } from './common/stellar-network.service';
import { StellarUnavailableExceptionFilter } from './common/stellar-unavailable.filter';
import { LoggerModule } from "./logger/logger.module";
import { CorrelationIdMiddleware } from "./logger/correlation-id.middleware";
import { DeprecationMiddleware } from "./versioning/deprecation.middleware";
import { LoggingInterceptor } from "./logger/logging.interceptor";
import { VersioningModule } from './versioning/versioning.module';
// Role-based quota throttling (issue #540)
import { ThrottleModule, RoleLimitGuard } from "./throttle";
import { RedisSlidingWindowRateLimitGuard } from "./common/redis-sliding-window-rate-limit.guard";
import { PauseGuard } from "./common/pause.guard";
import { RateLimitMiddleware } from "./common/rate-limit.middleware";
// Idempotency support for critical POST endpoints (issue #539)
import { IdempotencyModule } from "./idempotency/idempotency.module";
import { IdempotencyMiddleware } from "./idempotency/idempotency.middleware";
import { RedisModule } from "./redis.module";
import { RetentionModule } from "./retention/retention.module";
import { ReconciliationModule } from "./reconciliation/reconciliation.module";
import { PortfolioModule } from "./portfolio/portfolio.module";
import { TwoFactorModule } from "./two-factor/two-factor.module";
import { ContractSyncModule } from "./contract-sync/contract-sync.module";
import { ContractStatusModule } from "./contract-status/contract-status.module";
import { CsrfMiddleware } from "./common/csrf.middleware";

import { Res, HttpStatus } from "@nestjs/common";
import { Response } from "express";
import { Horizon } from "@stellar/stellar-sdk";
import { Redis } from "ioredis";

@Controller("health")
class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("pause")
  async checkPause(@Res() res: Response) {
    try {
      const configs = await this.prisma.adminConfig.findMany({
        where: { key: { startsWith: "pause:" } },
      });
      return res.status(HttpStatus.OK).json({
        status: "ok",
        feature: "pause",
        operational: true,
        database: "up",
        contracts: {
          carbon_credit: "operational",
          carbon_marketplace: "operational",
        },
        configs,
        timestamp: new Date().toISOString(),
      });
    } catch (error: any) {
      return res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        status: "degraded",
        feature: "pause",
        operational: false,
        error: error?.message || "Error querying pause state",
        timestamp: new Date().toISOString(),
      });
    }
  }


  @Get()
  async check(@Res() res: Response) {
    const checks = {
      postgres: "down",
      redis: "down",
      stellar: "down",
    };
    let allUp = true;

    // Check Postgres
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      checks.postgres = "up";
    } catch (e) {
      allUp = false;
    }

    // Check Redis
    try {
      const redis = new Redis(process.env.REDIS_URL ?? `redis://${process.env.REDIS_HOST ?? "localhost"}:${process.env.REDIS_PORT ?? "6379"}`);
      await redis.ping();
      redis.disconnect();
      checks.redis = "up";
    } catch (e) {
      allUp = false;
    }

    // Check Stellar
    try {
      const horizonUrl = process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org";
      const server = new Horizon.Server(horizonUrl);
      await server.root();
      checks.stellar = "up";
    } catch (e) {
      allUp = false;
    }

    const payload = {
      status: allUp ? "ok" : "error",
      stellar_network: process.env.STELLAR_NETWORK || "testnet",
      timestamp: new Date().toISOString(),
      checks,
    };

    if (allUp) {
      return res.status(HttpStatus.OK).json(payload);
    } else {
      return res.status(HttpStatus.SERVICE_UNAVAILABLE).json(payload);
    }
  }

  @Get("pool")
  pool() {
    return this.prisma.getPoolMetrics();
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    // Built-in NestJS throttler (IP-based, Redis-backed) — handles burst/DDoS at infra level
    ThrottlerModule.forRoot({
      throttlers: [
        { name: "default",       ttl: 60_000, limit: 60   },
        { name: "auth",          ttl: 60_000, limit: 5    },
        { name: "retire",        ttl: 60_000, limit: 10   },
        { name: "public",        ttl: 60_000, limit: 100  },
        { name: "authenticated", ttl: 60_000, limit: 1000 },
      ],
      storage: new ThrottlerStorageRedisService(
        process.env.REDIS_URL ?? `redis://${process.env.REDIS_HOST ?? "localhost"}:${process.env.REDIS_PORT ?? "6379"}`,
      ),
    }),
    // Role-based quota throttling: project=100 mint/day, corp=1000 purchase/day,
    // public=100 read/hr. Adaptive throttling reduces limits when CPU >80% for 5+ min.
    ThrottleModule,
    BullModule.forRoot({
      connection: process.env.REDIS_SENTINELS
        ? {
            sentinels: process.env.REDIS_SENTINELS.split(",").map((s) => {
              const [host, port] = s.split(":");
              return { host, port: parseInt(port || "26379") };
            }),
            name: process.env.REDIS_SENTINEL_NAME || "mymaster",
            password: process.env.REDIS_PASSWORD || undefined,
          }
        : {
            host: process.env.REDIS_HOST || "localhost",
            port: parseInt(process.env.REDIS_PORT || "6379"),
            password: process.env.REDIS_PASSWORD || undefined,
          },
    }),
    LoggerModule,
    PrismaModule,
    AuthModule,
    ProjectsModule,
    CreditsModule,
    BlockchainModule,
    RetirementsModule,
    MarketplaceModule,
    OracleModule,
    StatsModule,
    QueueModule,
    UploadsModule,
    ImportsModule,
    AuditModule,
    VerifiersModule,
    AdminModule,
    PauseAnalyticsModule,
    PublicApiModule,
    GraphqlModule,
    WebhookModule,
    RedisModule,
    IdempotencyModule,
    RetentionModule,
    ReconciliationModule,
    PortfolioModule,
    TwoFactorModule,
    ContractSyncModule,
    ContractStatusModule,
    VersioningModule,
  ],
  controllers: [HealthController],
  providers: [
    StellarNetworkService,
    {
      provide: APP_FILTER,
      useClass: ThrottlerExceptionFilter,
    },
    {
      provide: APP_FILTER,
      useClass: StellarUnavailableExceptionFilter,
    },
    {
      provide: APP_FILTER,
      useClass: ResponseAlreadySentFilter,
    },
    // IP-level throttler guard (NestJS built-in, Redis-backed)
    {
      provide: APP_GUARD,
      useClass: CustomThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RedisSlidingWindowRateLimitGuard,
    },
    // Role-based quota guard: enforces per-role daily/hourly limits
    {
      provide: APP_GUARD,
      useClass: RoleLimitGuard,
    },
    // Emergency pause guard: rejects mutating requests when contract is paused (#1224)
    {
      provide: APP_GUARD,
      useClass: PauseGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: CorrelationIdMiddleware,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: AuditInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(CorrelationIdMiddleware).forRoutes('*');
    consumer.apply(RateLimitMiddleware).forRoutes('*');
    // CSRF protection: double-submit cookie pattern.
    // Exempt: GET/HEAD/OPTIONS (safe methods), requests with Authorization header (JWT API clients).
    consumer.apply(CsrfMiddleware).forRoutes('*');

    // Adds RFC 8594 Deprecation + Sunset headers to all v1 responses.
    // v2 routes only receive X-API-Version: 2 (no deprecation headers).
    consumer.apply(DeprecationMiddleware).forRoutes('*');

    // Apply idempotency enforcement to the three critical mutating endpoints.
    // The Idempotency-Key header is optional; omitting it simply bypasses the check.
    consumer
      .apply(IdempotencyMiddleware)
      .forRoutes(
        { path: 'credits/mint',           method: RequestMethod.POST },
        { path: 'marketplace/purchase',   method: RequestMethod.POST },
        { path: 'purchases',              method: RequestMethod.POST },
        { path: 'retirements',            method: RequestMethod.POST },
        { path: 'retirements/bulk',        method: RequestMethod.POST },
      );
  }
}
