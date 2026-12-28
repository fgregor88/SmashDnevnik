// Nariše ikone iz ene SVG predloge. Potrebuje Playwright: node tools/icons.mjs
import { chromium } from 'playwright';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="100%" height="100%"><mask id="m"><circle cx="90" cy="90" r="66" fill="#fff"/><path d="M60 0h17v180H60zM0 105h180v11H0z"/></mask><rect width="180" height="180" fill="#33363f"/><path d="M0 0h128L56 180H0z" fill="#d3122a"/><rect width="180" height="180" fill="#fff" mask="url(#m)"/></svg>`;
const browser = await chromium.launch();
for (const [name, size] of [['apple-touch-icon', 180], ['icon-192', 192], ['icon-512', 512]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<body style="margin:0;height:100vh">${svg}</body>`);
  await page.screenshot({ path: `public/icons/${name}.png` });
}
await browser.close();
