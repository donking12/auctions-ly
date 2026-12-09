import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'blog'> | CollectionEntry<'blogAr'>;

/**
 * An article is live when it is not a draft and its publication date has arrived.
 * Dated-ahead articles are simply not generated until their day comes.
 */
export function isLive(post: Post, now: number = Date.now()): boolean {
  return !post.data.draft && post.data.pubDate.valueOf() <= now;
}

/** All live English articles, newest first. */
export async function getLivePosts(): Promise<CollectionEntry<'blog'>[]> {
  const posts = await getCollection('blog');
  return posts
    .filter((post) => isLive(post))
    .sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

/** All live Arabic articles, newest first. */
export async function getLivePostsAr(): Promise<CollectionEntry<'blogAr'>[]> {
  const posts = await getCollection('blogAr');
  return posts
    .filter((post) => isLive(post))
    .sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

export function formatDate(date: Date, locale = 'en-GB'): string {
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
}

export function absoluteUrl(path: string, site: string): string {
  return new URL(path, site).href;
}
