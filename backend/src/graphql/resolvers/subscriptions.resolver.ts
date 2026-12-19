import { Inject } from '@nestjs/common';
import { Args, Context, Int, Resolver, Subscription } from '@nestjs/graphql';
import { PubSub } from 'graphql-subscriptions';
import { Public } from '../../auth/decorators';
import {
  CreditRetiredEvent,
  OrderFilledEvent,
  PriceUpdatedEvent,
} from '../types/subscription.type';
import { GRAPHQL_PUB_SUB, SUBSCRIPTION_TRIGGERS } from '../subscriptions/subscription-events';
import {
  isExpired,
  SubscriptionAuthService,
  type SubscriptionContext,
  type SubscriptionUser,
} from '../subscriptions/subscription-auth.service';

/** An omitted (or null) filter argument matches every event. */
const matches = <T>(filter: T | null | undefined, value: T | undefined) =>
  filter == null || filter === value;

/**
 * Wrap a PubSub iterator so only events matching `keep` are delivered, and
 * the stream completes once the subscriber's access token has expired (the
 * client then reconnects with a fresh token).
 */
export function filteredIterator<T>(
  source: AsyncIterator<T>,
  user: SubscriptionUser,
  keep: (event: T) => boolean,
): AsyncIterableIterator<T> {
  const done = async (): Promise<IteratorResult<T>> => {
    await source.return?.();
    return { value: undefined, done: true };
  };
  return {
    async next() {
      for (;;) {
        const result = await source.next();
        if (result.done) return result;
        if (isExpired(user)) return done();
        if (keep(result.value)) return result;
      }
    },
    return: done,
    throw: (err?: unknown) => (source.throw ? source.throw(err) : Promise.reject(err)),
    [Symbol.asyncIterator]() {
      return this;
    },
  };
}

/**
 * Real-time GraphQL subscriptions over graphql-ws (`/api/v1/graphql`).
 *
 * `@Public()` only opts out of the HTTP RolesGuard, which cannot see a
 * WebSocket request; every subscription authenticates the connection's
 * bearer token itself via SubscriptionAuthService.
 */
@Resolver()
export class SubscriptionsResolver {
  constructor(
    @Inject(GRAPHQL_PUB_SUB) private readonly pubSub: PubSub,
    private readonly auth: SubscriptionAuthService,
  ) {}

  @Public()
  @Subscription(() => PriceUpdatedEvent, {
    description: 'Oracle price confirmed on-chain. Optionally filter by methodology and/or vintage year.',
  })
  async priceUpdated(
    @Context() ctx: SubscriptionContext,
    @Args('methodology', { nullable: true }) methodology?: string,
    @Args('vintageYear', { nullable: true, type: () => Int }) vintageYear?: number,
  ) {
    const user = await this.auth.authenticate(ctx);
    return filteredIterator<{ priceUpdated: PriceUpdatedEvent }>(
      this.pubSub.asyncIterator(SUBSCRIPTION_TRIGGERS.priceUpdated),
      user,
      ({ priceUpdated: e }) =>
        matches(methodology, e.methodology) &&
        matches(vintageYear, e.vintageYear),
    );
  }

  @Public()
  @Subscription(() => CreditRetiredEvent, {
    description: 'Credit retirement recorded. Optionally filter by project, batch, or retiring account.',
  })
  async creditRetired(
    @Context() ctx: SubscriptionContext,
    @Args('projectId', { nullable: true }) projectId?: string,
    @Args('batchId', { nullable: true }) batchId?: string,
    @Args('retiredBy', { nullable: true }) retiredBy?: string,
  ) {
    const user = await this.auth.authenticate(ctx);
    return filteredIterator<{ creditRetired: CreditRetiredEvent }>(
      this.pubSub.asyncIterator(SUBSCRIPTION_TRIGGERS.creditRetired),
      user,
      ({ creditRetired: e }) =>
        matches(projectId, e.projectId) &&
        matches(batchId, e.batchId) &&
        matches(retiredBy, e.retiredBy),
    );
  }

  @Public()
  @Subscription(() => OrderFilledEvent, {
    description: 'Marketplace listing filled (fully or partially). Optionally filter by listing, project, or seller.',
  })
  async orderFilled(
    @Context() ctx: SubscriptionContext,
    @Args('listingId', { nullable: true }) listingId?: string,
    @Args('projectId', { nullable: true }) projectId?: string,
    @Args('seller', { nullable: true }) seller?: string,
  ) {
    const user = await this.auth.authenticate(ctx);
    return filteredIterator<{ orderFilled: OrderFilledEvent }>(
      this.pubSub.asyncIterator(SUBSCRIPTION_TRIGGERS.orderFilled),
      user,
      ({ orderFilled: e }) =>
        matches(listingId, e.listingId) &&
        matches(projectId, e.projectId) &&
        matches(seller, e.seller),
    );
  }
}
