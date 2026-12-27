// Nariše ikone iz ene SVG predloge. Potrebuje Playwright: node tools/icons.mjs
import { chromium } from 'playwright';
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="100%" height="100%"><rect width="180" height="180" fill="#33363f"/><path d="M0 0h128L56 180H0z" fill="#d3122a"/><path d="M116 0h20L64 180H44z" fill="#fff"/><path d="M62 52h30l-9 26h27l-49 60 11-38H46z" transform="translate(9 -4)" fill="#ffcf1a"/></svg>`;
const browser = await chromium.launch();
for (const [name, size] of [['apple-touch-icon', 180], ['icon-192', 192], ['icon-512', 512]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<body style="margin:0;height:100vh">${svg}</body>`);
  await page.screenshot({ path: `public/icons/${name}.png` });
}
await browser.close();
