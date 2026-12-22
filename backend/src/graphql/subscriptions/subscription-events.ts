import type { CreditRetiredEvent, OrderFilledEvent, PriceUpdatedEvent } from '../types/subscription.type';

/** DI token for the PubSub instance that backs GraphQL subscriptions. */
export const GRAPHQL_PUB_SUB = 'GRAPHQL_PUB_SUB';

/** PubSub trigger names, one per subscription field. */
export const SUBSCRIPTION_TRIGGERS = {
  priceUpdated: 'priceUpdated',
  creditRetired: 'creditRetired',
  orderFilled: 'orderFilled',
} as const;

const str = (v: unknown): string | undefined =>
  v === undefined || v === null || v === '' ? undefined : String(v);

const int = (v: unknown): number | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : undefined;
};

const date = (v: unknown): Date => {
  const d = v ? new Date(String(v)) : new Date();
  return Number.isNaN(d.getTime()) ? new Date() : d;
};

/**
 * `oracle.price_updated` comes from the Soroban `price_upd` event, whose
 * decoded value may use snake_case or camelCase keys.
 */
export function toPriceUpdatedEvent(p: Record<string, unknown>): PriceUpdatedEvent {
  return {
    methodology: str(p.methodology),
    vintageYear: int(p.vintageYear ?? p.vintage_year),
    priceUsdc: str(p.priceUsdc ?? p.price_usdc ?? p.price),
    txHash: String(p.txHash ?? ''),
    ledger: int(p.ledger),
    contractId: str(p.contractId),
    updatedAt: date(p.timestamp),
  };
}

/** `retirement.confirmed`, dispatched by RetirementsService. */
export function toCreditRetiredEvent(p: Record<string, unknown>): CreditRetiredEvent {
  return {
    retirementId: String(p.retirementId),
    batchId: String(p.batchId),
    projectId: String(p.projectId),
    amount: Number(p.amount),
    retiredBy: String(p.retiredBy),
    beneficiary: str(p.beneficiary),
    vintageYear: int(p.vintageYear),
    txHash: String(p.txHash ?? ''),
    retiredAt: date(p.retiredAt),
  };
}

/** `credit.purchased`, dispatched by MarketplaceService.purchase. */
export function toOrderFilledEvent(p: Record<string, unknown>): OrderFilledEvent {
  return {
    listingId: String(p.listingId),
    batchId: String(p.batchId),
    projectId: String(p.projectId),
    buyer: String(p.buyer),
    seller: String(p.seller),
    amount: Number(p.amount),
    amountRemaining: int(p.amountRemaining),
    listingStatus: str(p.listingStatus),
    pricePerCredit: String(p.pricePerCredit),
    methodology: str(p.methodology),
    vintageYear: int(p.vintageYear),
    txHash: String(p.txHash ?? ''),
    filledAt: date(p.timestamp),
  };
}
