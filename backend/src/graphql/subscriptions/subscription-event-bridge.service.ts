import { Inject, Injectable, Logger } from '@nestjs/common';
import { PubSub } from 'graphql-subscriptions';
import {
  GRAPHQL_PUB_SUB,
  SUBSCRIPTION_TRIGGERS,
  toCreditRetiredEvent,
  toOrderFilledEvent,
  toPriceUpdatedEvent,
} from './subscription-events';

/** Outbound webhook event → [subscription trigger, payload mapper]. */
const ROUTES: Record<string, [string, (p: Record<string, unknown>) => unknown]> = {
  'oracle.price_updated': [SUBSCRIPTION_TRIGGERS.priceUpdated, toPriceUpdatedEvent],
  'retirement.confirmed': [SUBSCRIPTION_TRIGGERS.creditRetired, toCreditRetiredEvent],
  'credit.purchased': [SUBSCRIPTION_TRIGGERS.orderFilled, toOrderFilledEvent],
};

/**
 * Forwards domain events to the GraphQL PubSub. WebhookService.dispatch calls
 * {@link publish} for every outbound webhook event, so `priceUpdated`,
 * `creditRetired` and `orderFilled` subscribers receive exactly the
 * occurrences webhook subscribers do.
 */
@Injectable()
export class SubscriptionEventBridge {
  private readonly logger = new Logger(SubscriptionEventBridge.name);

  constructor(@Inject(GRAPHQL_PUB_SUB) private readonly pubSub: PubSub) {}

  /** Publish `eventType` to its subscription, if it has one. Never throws. */
  async publish(eventType: string, payload: Record<string, unknown>): Promise<void> {
    const route = ROUTES[eventType];
    if (!route) return;
    const [trigger, map] = route;
    try {
      await this.pubSub.publish(trigger, { [trigger]: map(payload) });
    } catch (err) {
      // Subscriptions are best-effort; never let them break the emitting flow.
      this.logger.warn(`Failed to publish ${trigger}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
