/**
 * Renders the team portraits from the same Rocketbox bodies the office and the landing page use, facing the camera
 * with the landing page's smile and eye contact (apps/web/src/landing/face.ts), and writes the 4-cell sprite
 * apps/web/public/site/assets/team-portraits.webp (1024 x 256, in team order: Mira, Noah, Ava, Leo).
 *
 * Run, from the repo root:
 *   (cd apps/web && npx vite --port 5199 --strictPort) &   # serves tools/portrait/
 *   node scripts/assets/render-portraits.cjs
 * Needs Playwright with Chromium. WebGL runs on SwiftShader, so no GPU is required.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const BASE = process.env.PORTRAIT_URL ?? 'http://127.0.0.1:5199/tools/portrait/index.html';
const TEAM = ['mira', 'noah', 'ava', 'leo'];
const OUT = path.resolve(__dirname, '../../apps/web/public/site/assets/team-portraits.webp');

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const shots = [];
  for (const id of TEAM) {
    const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
    await page.goto(`${BASE}?id=${id}&smile=1&d=0.86&ty=-0.005`);
    await page.waitForFunction(() => window.done, null, { timeout: 120000 });
    shots.push((await page.locator('#c').screenshot({ omitBackground: true })).toString('base64'));
    await page.close();
  }
  // compose the sprite in a page: four 256-px cells, transparent background, WebP
  const page = await browser.newPage();
  const data = await page.evaluate(async (pngs) => {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d');
    for (let i = 0; i < pngs.length; i++) { const im = new Image(); im.src = `data:image/png;base64,${pngs[i]}`; await im.decode(); g.drawImage(im, 256 * i, 0, 256, 256); }
    return c.toDataURL('image/webp', 0.88).split(',')[1];
  }, shots);
  fs.writeFileSync(OUT, Buffer.from(data, 'base64'));
  console.log(`wrote ${path.relative(process.cwd(), OUT)}`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
