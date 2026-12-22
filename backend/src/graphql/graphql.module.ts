import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { join } from 'path';
import { ProjectsModule } from '../projects/projects.module';
import { CreditsModule } from '../credits/credits.module';
import { RetirementsModule } from '../retirements/retirements.module';
import { MarketplaceModule } from '../marketplace/marketplace.module';
import { ProjectsResolver } from './resolvers/projects.resolver';
import { CreditsResolver } from './resolvers/credits.resolver';
import { RetirementsResolver } from './resolvers/retirements.resolver';
import { ProvenanceResolver } from './resolvers/provenance.resolver';
import { MarketplaceResolver } from './resolvers/marketplace.resolver';
import { SubscriptionsResolver } from './resolvers/subscriptions.resolver';
import { GraphqlPubSubModule } from './subscriptions/graphql-pubsub.module';
import { SubscriptionAuthService, extractBearerToken } from './subscriptions/subscription-auth.service';
import { AuthModule } from '../auth/auth.module';
import { KeyRotationModule } from '../key-rotation/key-rotation.module';

@Module({
  imports: [
    GraphQLModule.forRoot<ApolloDriverConfig>({
      driver: ApolloDriver,
      // Code-first: schema is generated from decorators at boot time
      autoSchemaFile: join(process.cwd(), 'src/graphql/schema.gql'),
      sortSchema: true,
      // GraphQL playground available in non-production environments
      playground: process.env.NODE_ENV !== 'production',
      // Apollo Studio Explorer uses introspection against the deployed endpoint.
      introspection: true,
      // HTTP: pass the raw Express request through to resolvers (auth context).
      // WebSocket (graphql-ws): expose connectionParams so subscription
      // resolvers can authenticate the bearer token (#1704).
      context: ({ req, connectionParams, extra }: { req?: any; connectionParams?: Record<string, unknown>; extra?: any }) =>
        req ? { req } : { connectionParams: connectionParams ?? extra?.connectionParams },
      path: '/api/v1/graphql',
      subscriptions: {
        'graphql-ws': {
          path: '/api/v1/graphql',
          // Cheap pre-check: refuse sockets without a bearer token (closes
          // with 4403 Forbidden). Full verification — signature, expiry,
          // revocation, user status — runs per subscription.
          onConnect: (ctx: { connectionParams?: Record<string, unknown> }) =>
            extractBearerToken(ctx.connectionParams) !== null,
        },
      },
    }),
    GraphqlPubSubModule,
    AuthModule,
    KeyRotationModule,
    ProjectsModule,
    CreditsModule,
    RetirementsModule,
    MarketplaceModule,
  ],
  providers: [
    ProjectsResolver,
    CreditsResolver,
    RetirementsResolver,
    ProvenanceResolver,
    MarketplaceResolver,
    SubscriptionsResolver,
    SubscriptionAuthService,
  ],
})
export class GraphqlModule {}
