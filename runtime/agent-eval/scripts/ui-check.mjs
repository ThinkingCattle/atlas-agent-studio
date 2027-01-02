import { createRequire } from 'node:module';
import fs from 'node:fs';

const require = createRequire('D:/GitSpace/Atlas/agent-eval/frontend/package.json');
const { chromium } = require('playwright');

const OUT = 'D:/GitSpace/Atlas/runtime/agent-eval/screenshots';
fs.mkdirSync(OUT, { recursive: true });

const executablePath = fs.existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe')
  ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  : 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
page.on('pageerror', (err) => consoleErrors.push('pageerror: ' + err.message));

await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(1500);
console.log('URL after load:', page.url());
console.log('TITLE:', await page.title());
const bodyText = (await page.locator('body').innerText()).slice(0, 500).replace(/\s+/g, ' ');
console.log('BODY:', bodyText);
await page.screenshot({ path: `${OUT}/01-login.png`, fullPage: false });
console.log('screenshot 01 saved');

// try to log in via the UI
const userInput = page.locator('input').first();
if (await userInput.count()) {
  await userInput.fill('admin');
  const pass = page.locator('input[type="password"]');
  if (await pass.count()) await pass.fill('admin123');
  const btn = page.getByRole('button', { name: /登录|登 录|Login/i });
  if (await btn.count()) {
    await btn.first().click();
    await page.waitForTimeout(5000);
    console.log('URL after login:', page.url());
    const after = (await page.locator('body').innerText()).slice(0, 700).replace(/\s+/g, ' ');
    console.log('BODY after login:', after);
    await page.screenshot({ path: `${OUT}/02-after-login.png`, fullPage: false });
    console.log('screenshot 02 saved');
  } else {
    console.log('login button not found');
  }
} else {
  console.log('no input found');
}
console.log('console errors:', JSON.stringify(consoleErrors.slice(0, 10)));
await browser.close();
