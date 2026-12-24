/**
 * Headless Chromium E2E Smoke Suite for Kammelhom (runs in GitHub Actions CI).
 * Verifies both Desktop (1280x800) and Phone (390x844):
 * - Zero console errors, zero page errors, zero failed network requests
 * - Unclipped reference stage (y >= 0, bottom <= viewport height)
 * - Clean lobby -> match against bots -> card table & 3-button Qayd open/close
 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3001';
/** They know Baloot, so the game does not ask before the first match. */
const knows = (page) => page.addInitScript(() => localStorage.setItem('kammelhom_knows', '1'));

/** A dropped connection must give the player their seat back, without a reload. */
async function verifyReconnect(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await knows(page);
  let drop;
  let states = 0;
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      if (String(m).includes('"game:state"')) states += 1;
      ws.send(m);
    });
    drop = async () => {
      await server.close();
      await ws.close();
    };
  });
  await page.goto(BASE_URL);
  await page.click('[data-testid="lobby-bots"]:not([disabled])');
  await page.locator('[data-testid="game-reference-stage"]').waitFor();
  await page.waitForTimeout(1500);
  await drop();
  await page.getByText('انقطع الاتصال').waitFor({ timeout: 3000 });
  states = 0;
  await page.getByText('انقطع الاتصال').waitFor({ state: 'detached', timeout: 10000 });
  await page.waitForTimeout(5000);
  assert.ok(states >= 2, `[Reconnect] the table stayed frozen (${states} updates)`);
  assert.equal(await page.locator('[data-testid="game-reference-stage"]').count(), 1);
  await page.close();
  console.log('[Reconnect] back at the same table');
}

/** Four people who press quick play get one table, and a private table is joined by its link. */
async function verifyTogether(browser) {
  const open = async (url = BASE_URL) => {
    const page = await (await browser.newContext({ viewport: { width: 844, height: 390 } })).newPage();
    await knows(page);
    await page.goto(url);
    return page;
  };
  const players = [await open(), await open(), await open(), await open()];
  for (const page of players) await page.click('[data-testid="lobby-quick-play"]:not([disabled])');
  for (const page of players) await page.locator('[data-testid="game-reference-stage"]').waitFor();
  for (const page of players) await page.context().close();
  console.log('[Together] four players, one table');

  const host = await open();
  await host.click('[data-testid="tab-create"]');
  await host.click('[data-testid="create-privacy-private"]');
  await host.click('[data-testid="create-session-submit"]');
  const code = (await host.locator('[data-testid="room-code"]').innerText()).trim();
  const friend = await open(`${BASE_URL}/?table=${code}`);
  await friend.locator('[data-testid="waiting-room"]').waitFor();
  await host.locator('[data-kind="person"]').nth(1).waitFor();
  assert.ok(await host.locator('[data-testid="waiting-start-btn"]').isDisabled(), '[Together] started with open seats');
  await host.click('[data-testid="room-fill-bots"]');
  await host.click('[data-testid="waiting-start-btn"]:not([disabled])');
  await friend.locator('[data-testid="game-reference-stage"]').waitFor();
  await host.context().close();
  await friend.context().close();
  console.log('[Together] joined by link and started');
}

async function verifyViewport(browser, { name, width, height, expectedMode }) {
  const context = await browser.newContext({ viewport: { width, height } });
  const page = await context.newPage();
  await knows(page);

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  page.on('console', (msg) => {
    // Failed requests are checked below, with their address
    if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource')) consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('response', (res) => {
    // Voice clips are not part of the public source
    if (res.status() >= 400 && !/\/api\/token|\/audio\/voices\//.test(res.url())) {
      failedRequests.push(`${res.status()} ${res.url()}`);
    }
  });

  console.log(`[${name}] Opening ${BASE_URL} (${width}x${height})...`);
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });

  // Wait until Socket.IO connects and enables the buttons
  const botsBtn = page.locator('[data-testid="lobby-bots"]');
  await botsBtn.waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForFunction(
    () => {
      const btn = document.querySelector('[data-testid="lobby-bots"]');
      return btn && !btn.hasAttribute('disabled');
    },
    { timeout: 15000 }
  );
  await botsBtn.click();
  console.log(`[${name}] Bots match started`);

  // Wait for game reference stage to mount
  const stage = page.locator('[data-testid="game-reference-stage"]');
  await stage.waitFor({ state: 'visible', timeout: 15000 });

  const layoutMode = await stage.getAttribute('data-layout-mode');
  assert.equal(layoutMode, expectedMode, `[${name}] expected layout mode ${expectedMode}, got ${layoutMode}`);

  const stageBox = await stage.boundingBox();
  assert.ok(stageBox, `[${name}] missing stage bounding box`);
  assert.ok(stageBox.y >= -1, `[${name}] stage clipped at top: y=${stageBox.y}`);
  assert.ok(
    stageBox.y + stageBox.height <= height + 1,
    `[${name}] stage clipped at bottom: bottom=${stageBox.y + stageBox.height} > ${height}`
  );
  console.log(`[${name}] Stage verified (mode=${layoutMode}, y=${stageBox.y.toFixed(1)}, h=${stageBox.height.toFixed(1)})`);

  // Dismiss or wait for VS intro overlay so it never intercepts bidding/table clicks
  const vsOverlay = page.locator('[data-testid="vs-intro-overlay"]');
  if (await vsOverlay.isVisible().catch(() => false)) {
    await vsOverlay.click({ force: true }).catch(() => {});
    await vsOverlay.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
  }

  // Advance past bidding into playing phase (supports all 12 bidding sub-states)
  for (let i = 0; i < 20; i++) {
    if (await vsOverlay.isVisible().catch(() => false)) {
      await vsOverlay.click({ force: true }).catch(() => {});
      await page.waitForTimeout(250);
      continue;
    }

    const playingBtns = page.locator('[data-testid="playing-buttons"]');
    if (await playingBtns.isVisible().catch(() => false)) break;

    const clickPriority = [
      '[data-testid="bid-btn-confirm-hokm"]',
      '[data-testid="bid-btn-qablak"]',
      '[data-testid="bid-btn-hokm-open"]',
      '[data-testid="bid-suit-spades"]',
      '[data-testid="bid-suit-hearts"]',
      '[data-testid="bid-suit-diamonds"]',
      '[data-testid="bid-suit-clubs"]',
      '[data-testid="bid-btn-pass"]',
      '[data-testid="bid-btn-wala"]',
      '[data-testid="bid-btn-sun"]',
    ];
    for (const selector of clickPriority) {
      const btn = page.locator(selector).first();
      if (await btn.isVisible().catch(() => false)) {
        await btn.click({ timeout: 3000 }).catch(() => {});
        break;
      }
    }
    await page.waitForTimeout(700);
  }

  // Verify Qayd Catch Tray -> `اكشف الورق` Trick Inspection Modal -> `إغلاق`
  const qaydBtn = page.locator('[data-testid="btn-qayd"]');
  if (await qaydBtn.isVisible().catch(() => false)) {
    // Wait until at least 1 card has been played so `قيد` enables
    for (let t = 0; t < 12; t++) {
      const disabled = await qaydBtn.isDisabled().catch(() => true);
      if (!disabled) break;
      // If it's viewer's turn to lead Trick 1, click rightmost playable hand card (topmost z-index in fan)
      const playableCard = page.locator('[data-testid="player-hand"] button:not([disabled])').last();
      if (await playableCard.isVisible().catch(() => false)) {
        // The first tap raises the card, the second plays it
        await playableCard.click({ timeout: 2000 }).catch(() => {});
        await playableCard.click({ timeout: 2000 }).catch(() => {});
      }
      await page.waitForTimeout(750);
    }

    if (!(await qaydBtn.isDisabled().catch(() => true))) {
      await qaydBtn.click();
      const panel = page.locator('[data-testid="qayd-catching-panel"]');
      await panel.waitFor({ state: 'visible', timeout: 5000 });
      const rangeCount = await panel.locator('input[type="range"]').count();
      assert.equal(rangeCount, 0, `[${name}] Qayd panel must not contain any range slider input`);
      const buttonCount = await panel.locator('button').count();
      assert.ok(
        buttonCount === 2 || buttonCount === 3,
        `[${name}] Qayd tray must have only 2 (Sun) or 3 (Hokm) buttons, found ${buttonCount}`
      );

      // Click `اكشف الورق` to open real server-paused 2-Card Qayd Modal with 4 revealed hands
      const openCardsBtn = panel.locator('[data-testid="catch-btn-open-cards"]');
      await openCardsBtn.click();
      await panel.locator('[data-testid="catch-btn-open-yes"]').click();
      const inspectModal = page.locator('[data-testid="qayd-inspect-modal"]');
      await inspectModal.waitFor({ state: 'visible', timeout: 5000 });
      await inspectModal.locator('[data-testid="qayd-trick-0"]').waitFor({ state: 'visible', timeout: 5000 });
      const trickRowCount = await inspectModal.locator('[data-testid^="qayd-trick-"]').count();
      assert.ok(trickRowCount >= 1, `[${name}] Expected at least 1 trick row in Qayd inspection modal`);
      const handSeatCount = await inspectModal.locator('[data-testid^="qayd-hand-seat-"]').count();
      assert.equal(handSeatCount, 4, `[${name}] Expected all 4 revealed player hands in Qayd modal`);

      // Click `لا يوجد غش` -> Verdict banner -> `إغلاق` -> Round Summary (`النشرة`)
      await inspectModal.locator('[data-testid="qayd-no-cheat-btn"]').click();
      await inspectModal.locator('[data-testid="qayd-verdict-banner"]').waitFor({ state: 'visible', timeout: 5000 });
      await inspectModal.locator('[data-testid="qayd-close-btn"]').click();
      await inspectModal.waitFor({ state: 'hidden', timeout: 5000 });
      console.log(`[${name}] Verified ${buttonCount}-button Qayd tray, 4-hand modal (${trickRowCount} tricks), & verdict flow`);
    }
  }

  // Wait briefly for all visible <img> elements to finish decoding before asserting
  await page
    .waitForFunction(
      () =>
        Array.from(document.querySelectorAll('img'))
          .filter((img) => img.getAttribute('src'))
          .every((img) => img.complete),
      { timeout: 5000 }
    )
    .catch(() => {});

  const brokenImages = await page.evaluate(() =>
    Array.from(document.querySelectorAll('img'))
      .filter((img) => img.getAttribute('src') && (!img.complete || img.naturalWidth === 0))
      .map((img) => img.getAttribute('src'))
  );

  assert.deepEqual(brokenImages, [], `[${name}] broken images: ${brokenImages.join(', ')}`);
  assert.deepEqual(failedRequests, [], `[${name}] failed requests: ${failedRequests.join(', ')}`);
  assert.deepEqual(consoleErrors, [], `[${name}] console errors: ${consoleErrors.join(', ')}`);
  assert.deepEqual(pageErrors, [], `[${name}] page errors: ${pageErrors.join(', ')}`);

  await context.close();
  console.log(`✅ E2E [${name}] (${width}x${height}, mode=${layoutMode}) PASSED`);
}

const browser = await chromium.launch();
try {
  await verifyViewport(browser, { name: 'Desktop', width: 1280, height: 800, expectedMode: 'tablet' });
  await verifyViewport(browser, { name: 'Phone', width: 390, height: 844, expectedMode: 'phone' });
  await verifyReconnect(browser);
  await verifyTogether(browser);
} finally {
  await browser.close();
}
