import { getCollection, type CollectionEntry } from 'astro:content';

export type Post = CollectionEntry<'blog'>;

/**
 * An article is live when it is not a draft and its publication date has arrived.
 * The content bot dates articles ahead of time (yesterday / today / tomorrow), so this
 * filter is what turns `pubDate` into real scheduled publishing: a future-dated article
 * simply is not generated into the build until its day comes.
 */
export function isLive(post: Post, now: number = Date.now()): boolean {
  return !post.data.draft && post.data.pubDate.valueOf() <= now;
}

/** All live articles, newest first. */
export async function getLivePosts(): Promise<Post[]> {
  const posts = await getCollection('blog');
  return posts
    .filter((post) => isLive(post))
    .sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());
}

export function formatDate(date: Date): string {
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function absoluteUrl(path: string, site: string): string {
  return new URL(path, site).href;
}
