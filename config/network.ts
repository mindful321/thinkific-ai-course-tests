/**
 * Third-party analytics and chat hosts seen in discovery (docs/DISCOVERY.md). The app works without
 * them, so tests abort them: less noise, fewer flaky loads, and nothing about test runs sent to trackers.
 */
export const BLOCKED_HOSTS =
  /(^|\.)(userpilot\.io|googletagmanager\.com|mxpnl\.com|mixpanel\.com|fullstory\.com|newrelic\.com|onmaven\.app)$/;

export const isBlockedHost = (url: URL): boolean => BLOCKED_HOSTS.test(url.hostname);
