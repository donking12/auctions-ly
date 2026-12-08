/**
 * Admin API helpers for the AUCTIONS.LY enquiry inbox.
 *
 * Two ways in, both deny-by-default:
 *   1. Cloudflare Access — put /admin and /api/admin behind an Access policy. Access injects
 *      the authenticated user's email header, and requests that fail the policy never arrive.
 *      Optionally restrict further with ADMIN_EMAILS (comma separated).
 *   2. ADMIN_TOKEN — a long random secret, sent as `Authorization: Bearer <token>`.
 *      Useful for testing and for calling the API from scripts.
 *
 * If neither is configured, every request is refused.
 */

export interface AdminEnv {
  DB?: D1Like;
  ADMIN_TOKEN?: string;
  ADMIN_EMAILS?: string;
}

export interface D1Like {
  prepare(query: string): {
    bind(...values: unknown[]): { all(): Promise<{ results: unknown[] }>; run(): Promise<unknown> };
    all(): Promise<{ results: unknown[] }>;
  };
}

export const ADMIN_STATUSES = ['new', 'in-review', 'approved', 'rejected', 'archived'] as const;

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export function authorised(request: Request, env: AdminEnv): { ok: boolean; who?: string } {
  const accessEmail = request.headers.get('cf-access-authenticated-user-email');
  if (accessEmail) {
    const allowed = (env.ADMIN_EMAILS ?? '')
      .split(',')
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean);
    if (allowed.length === 0) return { ok: true, who: accessEmail };
    return allowed.includes(accessEmail.toLowerCase())
      ? { ok: true, who: accessEmail }
      : { ok: false };
  }

  const header = request.headers.get('authorization') ?? '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
  if (env.ADMIN_TOKEN && token && token === env.ADMIN_TOKEN) return { ok: true, who: 'token' };
  return { ok: false };
}

export function requireDb(env: AdminEnv) {
  if (!env.DB) {
    return json(
      {
        ok: false,
        error:
          'No enquiry database is connected. Create a D1 database, apply schema.sql and bind it as DB.',
      },
      503,
    );
  }
  return null;
}

export function normaliseStatus(value: unknown): string | null {
  const status = String(value ?? '').trim().toLowerCase();
  return (ADMIN_STATUSES as readonly string[]).includes(status) ? status : null;
}
