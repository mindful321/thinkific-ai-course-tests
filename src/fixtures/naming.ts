/** Every course the suite creates starts with this, so the janitor can find leftovers. */
export const COURSE_PREFIX = 'e2e-';

export interface RunContext {
  runId: string;
  shard: number;
  worker: number;
}

/** e2e-<runId>-<shard>-<worker>-<slug>: unique across parallel workers, shards and runs. */
export function courseName(slug: string, ctx: RunContext): string {
  const cleanSlug = slug
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30);
  if (!cleanSlug) throw new Error('Course slug must contain letters or digits.');
  return `${COURSE_PREFIX}${ctx.runId}-${ctx.shard}-${ctx.worker}-${cleanSlug}`;
}

/** Parses a course name back into its parts, or null if it isn't one of ours. */
export function parseCourseName(name: string): (RunContext & { slug: string }) | null {
  const m = /^e2e-([a-z0-9]+)-(\d+)-(\d+)-([a-z0-9-]+)$/.exec(name);
  if (!m) return null;
  return { runId: m[1], shard: Number(m[2]), worker: Number(m[3]), slug: m[4] };
}
