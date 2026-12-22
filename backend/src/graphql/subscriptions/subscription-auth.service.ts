import { Injectable, UnauthorizedException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { PrismaService } from '../../prisma.service';
import { SecretsRefreshService } from '../../key-rotation/secrets-refresh.service';
import { TokenBlacklistService } from '../../auth/token-blacklist.service';

export interface SubscriptionUser {
  publicKey: string;
  role: string;
  /** Access-token expiry, epoch seconds. Events stop after this moment. */
  exp: number;
}

/** Shape of the GraphQL context for operations arriving over graphql-ws. */
export interface SubscriptionContext {
  connectionParams?: Record<string, unknown>;
  subscriptionUser?: SubscriptionUser;
}

/** Read the bearer token from graphql-ws `connectionParams`. */
export function extractBearerToken(params?: Record<string, unknown>): string | null {
  const raw = params?.authorization ?? params?.Authorization;
  if (typeof raw !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(raw.trim());
  return match ? match[1] : null;
}

/**
 * Authenticates GraphQL subscriptions with the same rules as REST/GraphQL
 * HTTP requests: a valid, unexpired `type: access` JWT signed by a current
 * (or in-overlap previous) secret, not revoked via logout, belonging to an
 * active user. The role comes from the database, not the token.
 */
@Injectable()
export class SubscriptionAuthService {
  constructor(
    private readonly secretsRefresh: SecretsRefreshService,
    private readonly tokenBlacklist: TokenBlacklistService,
    private readonly prisma: PrismaService,
  ) {}

  async authenticate(ctx: SubscriptionContext): Promise<SubscriptionUser> {
    if (ctx.subscriptionUser && !isExpired(ctx.subscriptionUser)) return ctx.subscriptionUser;

    const token = extractBearerToken(ctx.connectionParams);
    if (!token) throw new UnauthorizedException('Authentication required');

    const payload = this.verify(token);
    if (payload.type !== 'access') throw new UnauthorizedException('Invalid token type');
    if (payload.jti && (await this.tokenBlacklist.isRevoked(payload.jti))) {
      throw new UnauthorizedException('Token has been revoked');
    }

    const user = await this.prisma.user.findFirst({ where: { publicKey: payload.sub, deletedAt: null } });
    if (!user) throw new UnauthorizedException('User not found');

    ctx.subscriptionUser = { publicKey: user.publicKey, role: user.role, exp: payload.exp };
    return ctx.subscriptionUser;
  }

  private verify(token: string): { sub: string; type?: string; jti?: string; exp: number } {
    const issuer = process.env.JWT_ISSUER || 'carbonledger';
    for (const secret of this.secretsRefresh.getJwtVerificationSecrets()) {
      try {
        return jwt.verify(token, secret, { issuer }) as any;
      } catch (err: any) {
        if (err?.name === 'TokenExpiredError') throw new UnauthorizedException('Token expired');
        // otherwise try the next candidate secret (rotation overlap window)
      }
    }
    throw new UnauthorizedException('Invalid or expired token');
  }
}

export function isExpired(user: SubscriptionUser, now = Date.now()): boolean {
  return now >= user.exp * 1000;
}
