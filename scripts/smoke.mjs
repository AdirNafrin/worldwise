// Opens the public screens the way a visitor does, in two languages, light and
// dark, on a phone. Fails on a script error, an accessibility problem, a page
// wider than the screen, or a private page that opens without signing in.
// Needs playwright and axe-core, which the workflow installs for itself.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import { LANGUAGE_KEY, PRIVATE_PATH, PUBLIC_PATHS } from './smoke.config.mjs';

// Stand-ins: no real service is contacted, and every outside request is blocked.
Object.assign(process.env, { VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_ANON_KEY: 'not-a-key', VITE_TMDB_TOKEN: 'not-a-token' });
const outDir = 'node_modules/.smoke';
await build({ logLevel: 'error', build: { outDir, emptyOutDir: true } });
const server = await preview({ logLevel: 'error', build: { outDir }, preview: { port: 4390, strictPort: true } });
const origin = 'http://localhost:4390';
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const browser = await chromium.launch();
const problems = [];

for (const lang of ['he', 'en']) {
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme, serviceWorkers: 'block' });
    await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [LANGUAGE_KEY, lang]);
    await context.route((url) => url.origin !== origin, (route) => route.abort());
    const page = await context.newPage();
    for (const path of PUBLIC_PATHS) {
      const where = `${path} ${lang} ${colorScheme}`;
      const onError = (e) => problems.push(`${where}: ${e.message}`);
      page.on('pageerror', onError);
      await page.goto(origin + path);
      await page.locator('h1').first().waitFor({ timeout: 10000 }).catch(() => problems.push(`${where}: no heading, the screen did not open`));
      await page.evaluate(axe);
      const { violations } = await page.evaluate(() => globalThis.axe.run());
      for (const v of violations) problems.push(`${where}: ${v.id}, ${v.nodes[0].html.slice(0, 120)}`);
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push(`${where}: wider than the screen`);
      if ((await page.locator('html').getAttribute('lang')) !== lang) problems.push(`${where}: wrong language`);
      page.off('pageerror', onError);
    }
    if (PRIVATE_PATH) {
      await page.goto(origin + PRIVATE_PATH);
      await page.waitForURL('**/login', { timeout: 10000 }).catch(() => problems.push(`${PRIVATE_PATH} opened without signing in`));
    }
    await context.close();
  }
}
await browser.close();
await server.close();
console.log(problems.length ? problems.join('\n') : `ok: ${PUBLIC_PATHS.length} screens, two languages, light and dark`);
process.exit(problems.length ? 1 : 0);
