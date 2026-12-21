import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';

/** Maximum allowed clock skew between the sender and this server. */
export const STELLAR_WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

/**
 * Verifies inbound Stellar event webhooks.
 *
 * Requests must carry:
 *   X-Stellar-Signature: hex-encoded HMAC-SHA256 of `${timestamp}.${rawBody}`
 *   X-Stellar-Timestamp: unix seconds, rejected when outside a ±5 minute window
 *
 * The timestamp is part of the signed payload, so a captured request cannot be
 * replayed after the tolerance window without invalidating the signature.
 */
@Injectable()
export class StellarWebhookGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const secret = process.env.WEBHOOK_SECRET;
    if (!secret) {
      throw new UnauthorizedException('Webhook secret not configured');
    }

    const req = context.switchToHttp().getRequest();
    const signature = this.readHeader(req, 'x-stellar-signature');
    const timestamp = this.readHeader(req, 'x-stellar-timestamp');

    if (!signature || !timestamp) {
      throw new UnauthorizedException('Missing webhook signature headers');
    }

    const ts = Number(timestamp);
    if (!Number.isFinite(ts)) {
      throw new UnauthorizedException('Invalid webhook timestamp');
    }

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSeconds - ts) > STELLAR_WEBHOOK_TOLERANCE_SECONDS) {
      throw new UnauthorizedException('Webhook timestamp outside tolerance window');
    }

    const rawBody: string = req.rawBody
      ? Buffer.from(req.rawBody).toString('utf8')
      : JSON.stringify(req.body ?? {});

    const expected = createHmac('sha256', secret)
      .update(`${timestamp}.${rawBody}`)
      .digest('hex');

    if (!this.safeEqual(expected, signature)) {
      throw new UnauthorizedException('Invalid webhook signature');
    }

    return true;
  }

  private readHeader(req: any, name: string): string {
    const value = req.headers?.[name];
    return Array.isArray(value) ? value[0] : (value ?? '');
  }

  private safeEqual(expected: string, received: string): boolean {
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(received, 'utf8');
    if (a.length !== b.length) {
      return false;
    }
    return timingSafeEqual(a, b);
  }
}
