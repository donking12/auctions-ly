import {
  authorised,
  json,
  normaliseStatus,
  requireDb,
  type AdminEnv,
} from './_auth';

interface Context {
  request: Request;
  env: AdminEnv;
}

/** GET /api/admin/leads?kind=offer&status=new&limit=100 — the enquiry inbox. */
export const onRequestGet = async ({ request, env }: Context) => {
  const auth = authorised(request, env);
  if (!auth.ok) return json({ ok: false, error: 'Not authorised.' }, 401);

  const missing = requireDb(env);
  if (missing) return missing;

  const url = new URL(request.url);
  const kind = url.searchParams.get('kind');
  const status = url.searchParams.get('status');
  const search = (url.searchParams.get('q') ?? '').trim();
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 100), 1), 500);

  const where: string[] = [];
  const values: unknown[] = [];
  if (kind && ['offer', 'request', 'contact'].includes(kind)) {
    where.push(`kind = ?${values.length + 1}`);
    values.push(kind);
  }
  if (status && normaliseStatus(status)) {
    where.push(`status = ?${values.length + 1}`);
    values.push(status);
  }
  if (search) {
    where.push(
      `(name LIKE ?${values.length + 1} OR email LIKE ?${values.length + 2} OR subject LIKE ?${values.length + 3} OR reference LIKE ?${values.length + 4} OR payload LIKE ?${values.length + 5})`,
    );
    const like = `%${search}%`;
    values.push(like, like, like, like, like);
  }

  const sql = `SELECT id, kind, name, email, phone, country, subject, reference, payload, status, notes, created_at
               FROM leads ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
               ORDER BY created_at DESC LIMIT ${limit}`;

  try {
    const statement = values.length ? env.DB!.prepare(sql).bind(...values) : env.DB!.prepare(sql);
    const { results } = await statement.all();

    const countsStatement = env.DB!.prepare(
      'SELECT kind, status, COUNT(*) AS total FROM leads GROUP BY kind, status',
    );
    const counts = await countsStatement.all();

    return json({ ok: true, who: auth.who, leads: results ?? [], counts: counts.results ?? [] });
  } catch (error) {
    return json({ ok: false, error: `Query failed: ${(error as Error).message}` }, 500);
  }
};

/** PATCH /api/admin/leads — body { id, status?, notes? } */
export const onRequestPatch = async ({ request, env }: Context) => {
  const auth = authorised(request, env);
  if (!auth.ok) return json({ ok: false, error: 'Not authorised.' }, 401);

  const missing = requireDb(env);
  if (missing) return missing;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: 'Could not read the request body.' }, 400);
  }

  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: 'A valid id is required.' }, 400);

  const status = body.status === undefined ? null : normaliseStatus(body.status);
  if (body.status !== undefined && !status) {
    return json({ ok: false, error: 'Unknown status value.' }, 400);
  }
  const notes = typeof body.notes === 'string' ? body.notes.slice(0, 4000) : null;

  const sets: string[] = [];
  const values: unknown[] = [];
  if (status) {
    sets.push(`status = ?${values.length + 1}`);
    values.push(status);
  }
  if (notes !== null) {
    sets.push(`notes = ?${values.length + 1}`);
    values.push(notes);
  }
  if (sets.length === 0) return json({ ok: false, error: 'Nothing to update.' }, 400);

  values.push(id);
  try {
    await env.DB!.prepare(`UPDATE leads SET ${sets.join(', ')} WHERE id = ?${values.length}`)
      .bind(...values)
      .run();
    return json({ ok: true, id, status, notes });
  } catch (error) {
    return json({ ok: false, error: `Update failed: ${(error as Error).message}` }, 500);
  }
};

export const onRequest = () => json({ ok: false, error: 'Use GET or PATCH.' }, 405);
