/**
 * ============================================================
 *  GOOGLE MAPS LEAD SCRAPER  (Node.js + Playwright)
 * ============================================================
 *  Input : a niche + a list of cities (+ state, country)
 *  Output: one CSV per city -> name, address, phone, website,
 *          maps_link, flag
 *
 *  How it works
 *   1. Opens Chrome and searches "<niche> in <city>, <state>, <country>"
 *   2. Scrolls the results list to its true end (count-stability check)
 *   3. Opens EVERY listing in its own fresh tab to read phone + website
 *   4. Flags suspicious rows (repeated phone / name mismatch)
 *   5. Detects Google CAPTCHA/blocks, cools down, retries once
 *
 *  Setup : npm install playwright
 *          npx playwright install chromium
 *  Run   : node maps_scraper.js
 *
 *  Notes
 *   - Google Maps returns at most ~120 results per search.
 *   - Google changes its internal page structure from time to time;
 *     if rows come back blank, the selectors need a small update.
 *   - Automated access to Google Maps is against Google's Terms of
 *     Service. Use responsibly and at a low volume.
 * ============================================================
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

// ---------------- CONFIG (edit these) ----------------
// When started from the web interface (server.js) the settings arrive in the
// SCRAPER_CONFIG environment variable. When run directly with
// `node maps_scraper.js`, the defaults below are used.
const UI_CFG = process.env.SCRAPER_CONFIG ? JSON.parse(process.env.SCRAPER_CONFIG) : null;

const NICHE = UI_CFG ? UI_CFG.niche : 'medspas';
const CITIES = UI_CFG ? UI_CFG.cities : [
  { city: 'Houston', state: 'TX' },
  { city: 'Dallas', state: 'TX' },
  { city: 'Austin', state: 'TX' },
];
const COUNTRY = UI_CFG ? UI_CFG.country : 'US';
const OUTPUT_DIR = './leads';

// For a quick demo/test set this to e.g. 10. 0 = no limit (all listings).
const MAX_LISTINGS_PER_CITY = UI_CFG ? UI_CFG.max : 0;

// true  = open every listing for phone + website (slower, what you need)
// false = fast mode, names/addresses only
const SCRAPE_PHONE_AND_WEBSITE = UI_CFG ? UI_CFG.details : true;

// Machine-readable messages for the web interface (ignored in terminal use).
let currentCity = '';
const emit = (tag, obj) => { if (UI_CFG) console.log('@@' + tag + ' ' + JSON.stringify(obj)); };
// -----------------------------------------------------

const FEED_SELECTOR = 'div[role="feed"]';
const CARD_SELECTOR = `${FEED_SELECTOR} div.Nv2PK`;
const MAX_SCROLLS = 60;
const STABLE_CHECKS_TO_STOP = 3;
const BREATHER_EVERY = 25;

const rand = (min, max) => min + Math.random() * (max - min);
const mins = (n) => n * 60 * 1000;

// Detects Google's CAPTCHA / "unusual traffic" page.
async function isBlocked(page) {
  const url = page.url();
  if (url.includes('/sorry/') || url.includes('recaptcha')) return true;
  const text = (await page.locator('body').textContent().catch(() => '')) || '';
  return /unusual traffic|automated queries|verify you.re a human/i.test(text.slice(0, 3000));
}

// Scrolls the results list until the listing count stops growing.
async function autoScrollToEnd(page) {
  let lastCount = 0;
  let stableStreak = 0;

  for (let i = 0; i < MAX_SCROLLS; i++) {
    if (i % 8 === 0 && (await isBlocked(page))) {
      console.log('  !! Blocked while scrolling - cooling down, then retrying.');
      await page.waitForTimeout(rand(mins(4), mins(7)));
      await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await page.waitForSelector(FEED_SELECTOR, { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(rand(3000, 5000));
    }

    const count = await page.locator(CARD_SELECTOR).count();
    const endText = await page.locator(FEED_SELECTOR).getByText(/reached the end of the list/i).count();

    if (count === lastCount) stableStreak++;
    else { stableStreak = 0; lastCount = count; }

    const limitReached = MAX_LISTINGS_PER_CITY > 0 && count >= MAX_LISTINGS_PER_CITY;
    if (stableStreak >= STABLE_CHECKS_TO_STOP || endText > 0 || limitReached) {
      console.log(`  -> scrolling finished: ${count} listings loaded`);
      break;
    }

    await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (el) el.scrollTo(0, el.scrollHeight);
    }, FEED_SELECTOR);

    await page.waitForTimeout(rand(2500, 4500));
  }
}

// Reads basic info from one result card.
function readCard(card) {
  return card.evaluate((el) => ({
    name: el.querySelector('a.hfpxzc')?.getAttribute('aria-label')?.trim() || '',
    address: el.querySelector('.W4Efsd')?.textContent?.trim() || '',
    maps_link: el.querySelector('a.hfpxzc')?.getAttribute('href') || '',
  }));
}

// Fast mode: card info only.
async function scrapeListingsFast(page) {
  let count = await page.locator(CARD_SELECTOR).count();
  if (MAX_LISTINGS_PER_CITY > 0) count = Math.min(count, MAX_LISTINGS_PER_CITY);
  const rows = [];
  for (let i = 0; i < count; i++) {
    const r = await readCard(page.locator(CARD_SELECTOR).nth(i));
    rows.push(r);
    emit('ROW', { city: currentCity, ...r, phone: '', website: '', mismatch: false });
    emit('PROGRESS', { city: currentCity, i: i + 1, count });
  }
  return rows;
}

// Full mode: opens each listing in its own fresh tab.
async function scrapeListingsWithDetails(page, context) {
  let count = await page.locator(CARD_SELECTOR).count();
  if (MAX_LISTINGS_PER_CITY > 0) count = Math.min(count, MAX_LISTINGS_PER_CITY);

  const results = [];
  const detailPage = await context.newPage();

  for (let i = 0; i < count; i++) {
    const base = await readCard(page.locator(CARD_SELECTOR).nth(i));
    let { address } = base;
    let phone = '';
    let website = '';
    let mismatch = false;

    if (base.maps_link) {
      try {
        await detailPage.goto(base.maps_link, { waitUntil: 'domcontentloaded', timeout: 20000 });
        await detailPage.waitForSelector('h1', { timeout: 10000 }).catch(() => {});
        await detailPage.waitForTimeout(rand(1000, 1800));

        if (await isBlocked(detailPage)) {
          console.log('  !! Blocked on a listing - cooling down, then retrying once.');
          await detailPage.waitForTimeout(rand(mins(4), mins(7)));
          await detailPage.goto(base.maps_link, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
          await detailPage.waitForTimeout(rand(1000, 1800));
        }

        // Confirm this tab is really the business we expect.
        const heading = ((await detailPage.locator('h1').first().textContent().catch(() => '')) || '').trim();
        if (heading && base.name && !heading.toLowerCase().includes(base.name.toLowerCase().split(' ')[0])) {
          mismatch = true;
          console.log(`  ?? mismatch: expected "${base.name}", page shows "${heading}"`);
        }

        const addrBtn = detailPage.locator('button[data-item-id="address"]').first();
        if (await addrBtn.count()) {
          const label = (await addrBtn.getAttribute('aria-label')) || '';
          if (label) address = label.replace(/Address:\s*/i, '').trim();
        }

        const phoneBtn = detailPage.locator('button[data-item-id^="phone:tel:"]').first();
        if (await phoneBtn.count()) {
          const label = (await phoneBtn.getAttribute('aria-label')) || (await phoneBtn.textContent()) || '';
          phone = label.replace(/Phone:\s*/i, '').trim();
        }

        const siteLink = detailPage.locator('a[data-item-id="authority"]').first();
        if (await siteLink.count()) website = (await siteLink.getAttribute('href')) || '';
      } catch (e) {
        console.log(`  !! could not load "${base.name}": ${e.message}`);
      }
    }

    console.log(`  [${i + 1}/${count}] ${base.name} -> ${phone || 'no phone found'}`);
    results.push({ name: base.name, address, phone, website, maps_link: base.maps_link, mismatch });
    emit('ROW', { city: currentCity, name: base.name, address, phone, website, maps_link: base.maps_link, mismatch });
    emit('PROGRESS', { city: currentCity, i: i + 1, count });

    await detailPage.waitForTimeout(rand(600, 1200));
    if ((i + 1) % BREATHER_EVERY === 0 && i + 1 < count) {
      console.log('  -- short breather --');
      await detailPage.waitForTimeout(rand(mins(1), mins(2)));
    }
  }

  await detailPage.close();

  // Data-quality flags written straight into the CSV.
  const phoneCounts = {};
  for (const r of results) if (r.phone) phoneCounts[r.phone] = (phoneCounts[r.phone] || 0) + 1;
  for (const r of results) {
    const flags = [];
    if (r.phone && phoneCounts[r.phone] > 1) flags.push('phone repeats across rows');
    if (r.mismatch) flags.push('name mismatch');
    r.flag = flags.length ? 'CHECK: ' + flags.join(', ') : '';
  }
  return results;
}

function toCSV(rows) {
  const headers = SCRAPE_PHONE_AND_WEBSITE
    ? ['name', 'address', 'phone', 'website', 'maps_link', 'flag']
    : ['name', 'address', 'maps_link'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.join(',')];
  for (const r of rows) lines.push(headers.map((h) => esc(r[h])).join(','));
  return '\uFEFF' + lines.join('\n'); // BOM so Excel reads it correctly
}

(async () => {
  const started = Date.now();
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  // Visible browser on purpose: headless Chrome gets flagged more often.
  // Uses the Google Chrome already installed on the PC (no download needed);
  // falls back to Playwright's bundled Chromium if Chrome isn't found.
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: false, slowMo: 30 });
  } catch (e) {
    console.log('System Chrome not found, trying bundled Chromium...');
    browser = await chromium.launch({ headless: false, slowMo: 30 });
  }
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
  const page = await context.newPage();
  const summary = [];

  for (const { city, state } of CITIES) {
    const query = `${NICHE} in ${city}, ${state}, ${COUNTRY}`;
    const url = `https://www.google.com/maps/search/${encodeURIComponent(query)}`;
    console.log(`\n=== ${query} ===`);
    currentCity = city;
    emit('PHASE', { city, phase: 'search' });

    await page.goto(url);
    await page.waitForSelector(FEED_SELECTOR, { timeout: 30000 }).catch(() => {
      console.log('  !! results list never appeared');
    });

    if (await isBlocked(page)) {
      console.log('  !! Blocked on initial search - cooling down, then retrying.');
      await page.waitForTimeout(rand(mins(4), mins(7)));
      await page.goto(url);
      await page.waitForSelector(FEED_SELECTOR, { timeout: 30000 }).catch(() => {});
    }

    await page.waitForTimeout(rand(4000, 6000));
    emit('PHASE', { city, phase: 'scroll' });
    await autoScrollToEnd(page);
    emit('PHASE', { city, phase: 'details' });

    const listings = SCRAPE_PHONE_AND_WEBSITE
      ? await scrapeListingsWithDetails(page, context)
      : await scrapeListingsFast(page);

    const file = path.join(OUTPUT_DIR, `${NICHE}_${city}_${state}.csv`.replace(/\s+/g, '_'));
    fs.writeFileSync(file, toCSV(listings));

    const withPhone = listings.filter((r) => r.phone).length;
    const flagged = listings.filter((r) => r.flag).length;
    summary.push({ city, total: listings.length, withPhone, flagged, file });
    emit('FILE', { city, file, total: listings.length, withPhone, flagged });
    console.log(`  saved ${listings.length} rows -> ${file}`);

    await page.waitForTimeout(rand(5000, 9000));
  }

  await browser.close();

  console.log('\n================ RUN SUMMARY ================');
  for (const s of summary) {
    console.log(`${s.city}: ${s.total} listings | ${s.withPhone} with phone | ${s.flagged} flagged`);
  }
  console.log(`Total time: ${((Date.now() - started) / 60000).toFixed(1)} min`);
  console.log('=============================================');
})();
