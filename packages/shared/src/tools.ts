import * as z from 'zod/mini';

/**
 * `/tools`: lookups read from the country packs (docs/13-tools-hub.md). No
 * student data goes in or comes out.
 */

/** The pack a lookup was read from, so the screen can say how far to trust it. */
const ToolPackSchema = z.object({
  name: z.string(),
  version: z.string(),
  status: z.enum(['draft', 'released']),
  nextReview: z.string(),
  /** True once the review date has passed: the screen must not call it current. */
  reviewOverdue: z.boolean(),
});

const ToolSourceSchema = z.object({
  id: z.string(),
  title: z.string(),
  type: z.enum(['primary', 'secondary', 'practice']),
  urls: z.array(z.string()),
  retrievedOn: z.string(),
});

/** A money figure. Null where the pack has no value that is safe to show. */
const ToolFeeSchema = z.nullable(
  z.object({
    amountMinor: z.number(),
    currency: z.string(),
    effectiveFrom: z.nullable(z.string()),
    retrievedOn: z.string(),
  }),
);

export const ToolReferenceSchema = z.object({
  noc: z.object({
    pack: ToolPackSchema,
    documents: z.array(
      z.object({
        documentType: z.string(),
        name: z.string(),
        /** Set only for a document that some students need: says which. */
        onlyWhen: z.nullable(z.string()),
      }),
    ),
    fee: ToolFeeSchema,
    sources: z.array(ToolSourceSchema),
  }),
  visaCharge: z.object({
    pack: ToolPackSchema,
    fee: ToolFeeSchema,
    adultFee: z.optional(ToolFeeSchema),
    childFee: z.optional(ToolFeeSchema),
    onshoreFee: z.optional(ToolFeeSchema),
    sources: z.array(ToolSourceSchema),
  }),
  visaRules: z.optional(
    z.object({
      pack: ToolPackSchema,
      rules: z.array(
        z.object({
          code: z.string(),
          text: z.string(),
          effectiveFrom: z.nullable(z.string()),
          sources: z.array(ToolSourceSchema),
        }),
      ),
      funds: z.optional(
        z.object({
          student: ToolFeeSchema,
          partner: ToolFeeSchema,
          child: ToolFeeSchema,
          sources: z.array(ToolSourceSchema),
        }),
      ),
    }),
  ),
  englishScores: z.optional(
    z.object({
      pack: ToolPackSchema,
      guidance: z.optional(z.array(z.string())),
      scores: z.array(
        z.object({
          code: z.string(),
          name: z.string(),
          testFrom: z.nullable(z.string()),
          testThrough: z.nullable(z.string()),
          standard: z.string(),
          elicos10OrPathway: z.nullable(z.string()),
          elicos20: z.nullable(z.string()),
        }),
      ),
      sources: z.array(ToolSourceSchema),
    }),
  ),
});

export type ToolReference = z.infer<typeof ToolReferenceSchema>;
export type ToolPack = ToolReference['noc']['pack'];
export type ToolSource = ToolReference['noc']['sources'][number];
export type ToolFee = ToolReference['noc']['fee'];
