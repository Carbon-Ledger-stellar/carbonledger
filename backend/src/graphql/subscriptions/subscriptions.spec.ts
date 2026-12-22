import { UnauthorizedException } from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { PubSub } from 'graphql-subscriptions';
import { SubscriptionEventBridge } from './subscription-event-bridge.service';
import { SUBSCRIPTION_TRIGGERS, toPriceUpdatedEvent } from './subscription-events';
import { SubscriptionAuthService, extractBearerToken } from './subscription-auth.service';
import { SubscriptionsResolver, filteredIterator } from '../resolvers/subscriptions.resolver';

const SECRET = 'test-secret';
const sign = (claims: Record<string, unknown>, expiresIn: number = 900) =>
  jwt.sign({ sub: 'GUSER', type: 'access', jti: 'j1', ...claims }, SECRET, { issuer: 'carbonledger', expiresIn });

function makeAuth(overrides: { revoked?: boolean; user?: any } = {}) {
  const secrets = { getJwtVerificationSecrets: () => [SECRET] } as any;
  const blacklist = { isRevoked: jest.fn().mockResolvedValue(!!overrides.revoked) } as any;
  const prisma = {
    user: {
      findFirst: jest.fn().mockResolvedValue(
        'user' in overrides ? overrides.user : { publicKey: 'GUSER', role: 'corporation' },
      ),
    },
  } as any;
  return new SubscriptionAuthService(secrets, blacklist, prisma);
}

const ctxWith = (token?: string) => ({ connectionParams: token ? { authorization: `Bearer ${token}` } : {} });

describe('extractBearerToken', () => {
  it('reads authorization / Authorization connection params', () => {
    expect(extractBearerToken({ authorization: 'Bearer abc' })).toBe('abc');
    expect(extractBearerToken({ Authorization: 'bearer xyz' })).toBe('xyz');
    expect(extractBearerToken({ authorization: 'abc' })).toBeNull();
    expect(extractBearerToken(undefined)).toBeNull();
  });
});

describe('SubscriptionAuthService', () => {
  it('accepts a valid access token and takes the role from the database', async () => {
    const user = await makeAuth().authenticate(ctxWith(sign({ role: 'admin' })));
    expect(user).toMatchObject({ publicKey: 'GUSER', role: 'corporation' });
  });

  it.each([
    ['missing token', undefined],
    ['refresh-type token', sign({ type: 'refresh' })],
    ['wrong secret', jwt.sign({ sub: 'GUSER', type: 'access' }, 'other', { issuer: 'carbonledger' })],
    ['expired token', sign({}, -10)],
  ])('rejects %s', async (_label, token) => {
    await expect(makeAuth().authenticate(ctxWith(token as string | undefined))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects revoked tokens and deleted users', async () => {
    await expect(makeAuth({ revoked: true }).authenticate(ctxWith(sign({})))).rejects.toThrow('revoked');
    await expect(makeAuth({ user: null }).authenticate(ctxWith(sign({})))).rejects.toThrow('User not found');
  });
});

describe('subscriptions end to end (bridge → resolver)', () => {
  const pubSub = new PubSub();
  const bridge = new SubscriptionEventBridge(pubSub);
  const resolver = new SubscriptionsResolver(pubSub, makeAuth());

  it('delivers only events matching the filter arguments', async () => {
    const it = (await resolver.creditRetired(ctxWith(sign({})) as any, 'proj_1')) as AsyncIterableIterator<any>;
    const next = it.next();
    await bridge.publish('retirement.confirmed', {
      retirementId: 'r0', batchId: 'b', projectId: 'proj_other', amount: 1, retiredBy: 'G', txHash: 't0',
      retiredAt: '2026-01-01T00:00:00Z',
    });
    await bridge.publish('retirement.confirmed', {
      retirementId: 'r1', batchId: 'b', projectId: 'proj_1', amount: 5, retiredBy: 'G', txHash: 't1',
      retiredAt: '2026-01-01T00:00:00Z',
    });
    const { value } = await next;
    expect(value.creditRetired).toMatchObject({ retirementId: 'r1', projectId: 'proj_1', amount: 5 });
    await it.return!();
  });

  it('routes credit.purchased to orderFilled and ignores unrelated events', async () => {
    const it = (await resolver.orderFilled(ctxWith(sign({})) as any)) as AsyncIterableIterator<any>;
    const next = it.next();
    await bridge.publish('certificate.ready', { foo: 1 });
    await bridge.publish('credit.purchased', {
      listingId: 'l1', batchId: 'b', projectId: 'p', buyer: 'GB', seller: 'GS', amount: 3,
      amountRemaining: 7, listingStatus: 'PartiallyFilled', pricePerCredit: '12.5', txHash: 'tx',
    });
    const { value } = await next;
    expect(value.orderFilled).toMatchObject({ listingId: 'l1', amount: 3, amountRemaining: 7 });
    await it.return!();
  });

  it('rejects unauthenticated subscribers', async () => {
    await expect(resolver.priceUpdated(ctxWith() as any)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('filteredIterator', () => {
  it('completes the stream once the access token has expired', async () => {
    const pubSub = new PubSub();
    const it = filteredIterator(pubSub.asyncIterator<any>('t'), { publicKey: 'G', role: 'r', exp: 0 }, () => true);
    const next = it.next();
    await pubSub.publish('t', { x: 1 });
    await expect(next).resolves.toEqual({ value: undefined, done: true });
  });
});

describe('toPriceUpdatedEvent', () => {
  it('normalises snake_case on-chain payloads', () => {
    expect(toPriceUpdatedEvent({ methodology: 'VCS', vintage_year: '2024', price: 1250, txHash: 'h', ledger: 9 }))
      .toMatchObject({ methodology: 'VCS', vintageYear: 2024, priceUsdc: '1250', txHash: 'h', ledger: 9 });
  });

  it('uses the priceUpdated trigger', () => {
    expect(SUBSCRIPTION_TRIGGERS.priceUpdated).toBe('priceUpdated');
  });
});
