import AxeBuilder from '@axe-core/playwright';
import { Page, TestInfo } from '@playwright/test';

/**
 * Report-only accessibility scan. Violations belong to Thinkific's product, so this never fails a test:
 * it attaches the full axe result and adds an annotation with counts by impact. Not a compliance claim:
 * automated rules catch only part of the problems.
 */
export async function scanAccessibility(page: Page, testInfo: TestInfo, state: string, include?: string): Promise<void> {
  let builder = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  if (include) builder = builder.include(include);
  const result = await builder.analyze();
  const counts: Record<string, number> = {};
  for (const v of result.violations) counts[v.impact ?? 'unknown'] = (counts[v.impact ?? 'unknown'] ?? 0) + v.nodes.length;
  // The public report shows counts only. Rule ids and selectors are product detail, attached only on request.
  testInfo.annotations.push({ type: 'a11y', description: `${state}: ${result.violations.length} rules failed; nodes by impact ${JSON.stringify(counts)}` });
  if (process.env.A11Y_DETAILS === '1') {
    await testInfo.attach(`axe-${state}.json`, {
      contentType: 'application/json',
      body: JSON.stringify(result.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, helpUrl: v.helpUrl, nodes: v.nodes.map((n) => n.target) })), null, 2),
    });
  }
}
