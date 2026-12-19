import { Field, Float, Int, ObjectType } from '@nestjs/graphql';

/** Payload of the `priceUpdated` subscription (on-chain oracle price confirmed). */
@ObjectType({ description: 'A carbon credit price confirmed on-chain by the price oracle.' })
export class PriceUpdatedEvent {
  @Field({ nullable: true, description: 'Methodology the price applies to, e.g. "VCS".' })
  methodology?: string;

  @Field(() => Int, { nullable: true })
  vintageYear?: number;

  @Field({ nullable: true, description: 'Price per credit in USDC, as a decimal string.' })
  priceUsdc?: string;

  @Field()
  txHash: string;

  @Field(() => Int, { nullable: true })
  ledger?: number;

  @Field({ nullable: true })
  contractId?: string;

  @Field()
  updatedAt: Date;
}

/** Payload of the `creditRetired` subscription. */
@ObjectType({ description: 'A credit retirement that has been recorded.' })
export class CreditRetiredEvent {
  @Field()
  retirementId: string;

  @Field()
  batchId: string;

  @Field()
  projectId: string;

  @Field(() => Float)
  amount: number;

  @Field()
  retiredBy: string;

  @Field({ nullable: true })
  beneficiary?: string;

  @Field(() => Int, { nullable: true })
  vintageYear?: number;

  @Field()
  txHash: string;

  @Field()
  retiredAt: Date;
}

/** Payload of the `orderFilled` subscription. */
@ObjectType({ description: 'A marketplace listing that was fully or partially filled.' })
export class OrderFilledEvent {
  @Field()
  listingId: string;

  @Field()
  batchId: string;

  @Field()
  projectId: string;

  @Field()
  buyer: string;

  @Field()
  seller: string;

  @Field(() => Int, { description: 'Credits bought in this fill.' })
  amount: number;

  @Field(() => Int, { nullable: true, description: 'Credits left on the listing after this fill.' })
  amountRemaining?: number;

  @Field({ nullable: true, description: '"PartiallyFilled" or "Sold".' })
  listingStatus?: string;

  @Field()
  pricePerCredit: string;

  @Field({ nullable: true })
  methodology?: string;

  @Field(() => Int, { nullable: true })
  vintageYear?: number;

  @Field()
  txHash: string;

  @Field()
  filledAt: Date;
}
