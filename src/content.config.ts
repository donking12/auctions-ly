import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

/**
 * Lots — one markdown file per lot.
 * Everything a lot page needs lives in the frontmatter so pages stay
 * comparable, filterable and structured-data ready.
 */
const lotSchema = z.object({
    title: z.string(),
    description: z.string().max(300),
    // sale | auction | both
    listingType: z.enum(['sale', 'auction', 'both']),
    // available | under-offer | sold
    status: z.enum(['available', 'under-offer', 'sold']).default('available'),
    refCode: z.string(),
    country: z.string(),
    region: z.string(),
    location: z.string(),
    /** Asking price in whole USD. Null means "price on request". */
    priceUsd: z.number().nullable().default(null),
    /** For single items: price per unit in USD. */
    pricePerUnitUsd: z.number().nullable().default(null),
    /** Quantity label, e.g. "50+ boxes / 500+ crayons". */
    quantityLabel: z.string().default(''),
    /** Condition / era summary, e.g. "Vintage (1950s), Germany". */
    condition: z.string().default('Ask for details'),
    features: z.array(z.string()).default([]),
    heroTone: z.enum(['lagoon', 'reef', 'deep', 'dusk', 'mist', 'sand']).default('sand'),
    /** Owner-supplied photography. Files live in public/images/lots/<slug>/. */
    heroImage: z.string().optional(),
    heroAlt: z.string().optional(),
    images: z
      .array(
        z.object({
          src: z.string(),
          alt: z.string(),
          caption: z.string().optional(),
          credit: z.string().optional(),
        }),
      )
      .default([]),
    featured: z.boolean().default(false),
    /** true = illustrative content, not a real offer. Rendered with a clear badge. */
    sample: z.boolean().default(false),
    order: z.number().default(100),
});

const lots = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/lots' }),
  schema: lotSchema,
});

const lotsAr = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/ar/lots' }),
  schema: lotSchema,
});

/**
 * Journal — the organic-traffic engine. One markdown file per article.
 */
const blogSchema = z.object({
    title: z.string(),
    description: z.string().max(300),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    category: z.string(),
    keywords: z.array(z.string()).default([]),
    readingTime: z.number().default(8),
    featured: z.boolean().default(false),
    draft: z.boolean().default(false),
    articleType: z.enum(['short', 'long']).default('short'),
    answer: z.string().optional(),
    heroImage: z.string().optional(),
    heroAlt: z.string().optional(),
    images: z
      .array(
        z.object({
          src: z.string(),
          alt: z.string(),
          caption: z.string().optional(),
          credit: z.string().optional(),
          creditUrl: z.string().optional(),
          width: z.number().optional(),
          height: z.number().optional(),
        }),
      )
      .default([]),
    internalLinks: z.array(z.string()).default([]),
    generatedBy: z.string().optional(),
    generatedAt: z.string().optional(),
});

const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: blogSchema,
});

const blogAr = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/ar/blog' }),
  schema: blogSchema,
});

export const collections = { lots, lotsAr, blog, blogAr };
