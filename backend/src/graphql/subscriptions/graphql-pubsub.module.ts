import { Global, Module } from '@nestjs/common';
import { PubSub } from 'graphql-subscriptions';
import { GRAPHQL_PUB_SUB } from './subscription-events';
import { SubscriptionEventBridge } from './subscription-event-bridge.service';

/**
 * Global so WebhookService (in any module) can reach the bridge without
 * importing the GraphQL module.
 *
 * The PubSub is in-process: each backend replica only delivers events that
 * happened on that replica. For multi-replica deployments swap the provider
 * for a Redis-backed PubSubEngine (e.g. graphql-redis-subscriptions) — the
 * resolvers only depend on the GRAPHQL_PUB_SUB token.
 */
@Global()
@Module({
  providers: [
    { provide: GRAPHQL_PUB_SUB, useValue: new PubSub() },
    SubscriptionEventBridge,
  ],
  exports: [GRAPHQL_PUB_SUB, SubscriptionEventBridge],
})
export class GraphqlPubSubModule {}
