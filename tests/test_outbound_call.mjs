import puppeteer from 'puppeteer-core';

async function testOutboundCall() {
  console.log('--- STARTING KEYPAD DIAL OUTBOUND CALL QA TEST ---');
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
    const text = msg.text();
    if (
      text.includes('Twilio Call') ||
      text.includes('WSTransport') ||
      text.includes('ringing') ||
      text.includes('accept') ||
      text.includes('hangup') ||
      text.includes('error') ||
      text.includes('Connected')
    ) {
      console.log(`[CALL LOG]:`, text);
    }
  });

  await page.goto('https://twilio-softphone-agy.pages.dev', { waitUntil: 'networkidle2' });

  // Unlock with passcode if configured
  const input = await page.$('input[type="password"]');
  const passcode = process.env.APP_PASSCODE;
  if (input && passcode) {
    await input.type(passcode);
    const button = await page.$('button[type="submit"]');
    await button.click();
  }

  // Wait for Device to register
  await page.waitForFunction(
    () => document.body.innerText.includes('Twilio Ready'),
    { timeout: 10000 }
  );
  console.log('✓ Device is Twilio Ready!');

  // Click keypad buttons to dial +15005550006
  // Digits: 1, 5, 0, 0, 5, 5, 5, 0, 0, 0, 6
  const digits = ['1', '5', '0', '0', '5', '5', '5', '0', '0', '0', '6'];
  for (const d of digits) {
    await page.evaluate((digit) => {
      const keys = Array.from(document.querySelectorAll('.keypad-btn'));
      const key = keys.find((k) => k.querySelector('.key-digit')?.innerText === digit);
      if (key) key.click();
    }, d);
  }

  console.log('✓ Clicked keypad buttons: 15005550006');

  // Click Call button
  await page.evaluate(() => {
    const callBtn = document.querySelector('.call-btn-dial');
    if (callBtn) callBtn.click();
  });

  console.log('✓ Clicked Call button! Monitoring call status for 15 seconds...');
  await new Promise((r) => setTimeout(r, 15000));

  await browser.close();
}

testOutboundCall().catch(console.error);
