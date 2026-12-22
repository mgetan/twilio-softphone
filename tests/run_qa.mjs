import puppeteer from 'puppeteer-core';

async function runAutonomousQA() {
  console.log('--- STARTING AUTONOMOUS BROWSER QA ---');
  const browser = await puppeteer.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
    ],
  });

  const page = await browser.newPage();

  page.on('console', (msg) => {
    console.log(`[BROWSER CONSOLE] [${msg.type()}]:`, msg.text());
  });

  page.on('pageerror', (err) => {
    console.error('[BROWSER UNCAUGHT EXCEPTION]:', err);
  });

  page.on('response', (res) => {
    if (res.url().includes('/api/')) {
      console.log(`[API RESPONSE ${res.status()}]:`, res.url());
    }
  });

  console.log('Navigating to https://twilio-softphone-agy.pages.dev ...');
  await page.goto('https://twilio-softphone-agy.pages.dev', { waitUntil: 'networkidle2' });

  // Check if passcode modal appears
  const input = await page.$('input[type="password"]');
  const passcode = process.env.APP_PASSCODE;
  if (input && passcode) {
    console.log('Passcode lock screen detected. Entering passcode from process.env.APP_PASSCODE...');
    await input.type(passcode);
    const button = await page.$('button[type="submit"]');
    await button.click();
    console.log('Submitted passcode!');
  } else if (input && !passcode) {
    console.log('Passcode modal present. Provide APP_PASSCODE env variable to unlock.');
  }

  // Wait 7 seconds for Twilio WebSocket handshake and device registration
  console.log('Waiting for device registration...');
  await new Promise((r) => setTimeout(r, 7000));

  // Inspect the page DOM state
  const statusInfo = await page.evaluate(() => {
    const headerText = document.querySelector('header')?.innerText || '';
    const mainText = document.querySelector('main')?.innerText || '';
    const bodyText = document.body.innerText;
    return {
      header: headerText,
      main: mainText.slice(0, 300),
      bodySummary: bodyText.slice(0, 400),
    };
  });

  console.log('\n--- FINAL QA DIAGNOSTIC RESULTS ---');
  console.log('HEADER STATUS TEXT:\n', statusInfo.header);
  console.log('\nMAIN VIEW:\n', statusInfo.main);

  await browser.close();
}

runAutonomousQA().catch(console.error);

