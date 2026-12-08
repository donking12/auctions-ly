import { handleLead, badRequest, type Env } from './_shared';

/**
 * Feedback — the lightweight third channel.
 *
 * A visitor who spots a broken link, a typo, a confusing page or anything they simply did not
 * like can leave one short note without an account and without giving an email address. Notes
 * travel the same route as enquiries (Telegram notification / email / database) and are never
 * published anywhere on the site.
 */
export const onRequestPost = async (context: { request: Request; env: Env }) =>
  handleLead(context.request, context.env, 'feedback');

export const onRequestGet = () => badRequest('Use POST to send feedback.', 405);
