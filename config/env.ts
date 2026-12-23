import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.resolve(__dirname, '..', '.env'), quiet: true });

/** Reads a variable, trimmed. Secrets have no defaults: missing means missing. */
function read(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function readUrl(name: string): string | undefined {
  const value = read(name);
  if (!value) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid URL.`);
  }
  if (url.protocol !== 'https:') throw new Error(`${name} must use https.`);
  return url.origin;
}

export const env = {
  baseUrl: readUrl('THINKIFIC_BASE_URL'),
  email: read('THINKIFIC_EMAIL'),
  password: read('THINKIFIC_PASSWORD'),
  isCI: !!read('CI'),
  /** Set to 1 to skip the globalSetup login even when credentials are present. */
  skipAuth: read('SKIP_AUTH') === '1',
} as const;

export const LIVE_VARS = ['THINKIFIC_BASE_URL', 'THINKIFIC_EMAIL', 'THINKIFIC_PASSWORD'] as const;

/** Names (never values) of the live-lane variables that are missing. */
export function missingLiveVars(): string[] {
  return LIVE_VARS.filter((name) => !read(name));
}

export const hasLiveCredentials = (): boolean => missingLiveVars().length === 0;

/** Saved login session, written by globalSetup. Gitignored; never uploaded. */
export const AUTH_STATE = path.resolve(__dirname, '..', 'playwright', '.auth', 'state.json');
