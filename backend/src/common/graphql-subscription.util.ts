import type { ExecutionContext } from '@nestjs/common';

/**
 * True when the guard is running for a GraphQL *subscription* operation.
 *
 * Nest applies every global guard to subscription resolvers, but there is no
 * HTTP request there: `switchToHttp().getRequest()` returns the GraphQL root
 * value (undefined). The HTTP rate-limit guards use this to step aside for
 * subscriptions, which authenticate in the resolver itself (see
 * `graphql/subscriptions/subscription-auth.service.ts`).
 *
 * Kept free of `@nestjs/graphql` imports so the common guards don't depend on
 * the GraphQL module: the GraphQL resolver args are `[root, args, ctx, info]`.
 */
export function isGraphqlSubscription(context: ExecutionContext): boolean {
  // Partial ExecutionContext stubs (unit tests) may lack these methods.
  if (typeof context.getType !== 'function' || context.getType<string>() !== 'graphql') return false;
  const info = context.getArgByIndex?.(3) as { operation?: { operation?: string } } | undefined;
  return info?.operation?.operation === 'subscription';
}
