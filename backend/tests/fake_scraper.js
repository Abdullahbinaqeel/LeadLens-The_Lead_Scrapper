// Test stand-in for maps_scraper.js. It speaks the same '@@TAG {json}' protocol and never opens a browser.
// The businesses are invented. FAKE_PORT is where the local test websites listen (see site.py).
const cfg = JSON.parse(process.env.SCRAPER_CONFIG);
const fs = require('fs');
const path = require('path');
const { port, delay = 0 } = JSON.parse(fs.readFileSync(path.join(__dirname, '.fake.json'), 'utf8'));
const emit = (tag, obj) => console.log('@@' + tag + ' ' + JSON.stringify(obj));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const site = (n) => `http://127.0.0.${n}:${port}/`;
const city = cfg.cities[0].city;

// name, address, phone, website, lat, lng, mismatch
const rows = [
  ['Bayou Strength Club', '1200 Example St, Houston, TX 77002', '(713) 555-0101', site(2), 29.7561, -95.3631],
  ['Heights Barbell Room', '88 Sample Ave, Houston, TX 77008', '(713) 555-0102', '', 29.7982, -95.3987],
  ['Montrose Movement Studio', '45 Placeholder Rd, Houston, TX 77006', '(713) 555-0103', site(3), 29.7449, -95.3908],
  ['Third Ward Boxing', '9 Specimen St, Houston, TX 77004', '', '', 29.7276, -95.3603],
  ['Galleria Fitness Lab', '500 Example Blvd, Houston, TX 77056', '(713) 555-0105', site(4), 29.7397, -95.4636],
  ['Rice Village Yoga', '21 Sample Ln, Houston, TX 77005', '(713) 555-0106', site(5), 29.7166, -95.4148],
  ['Eastside Iron', '4.8(120)Gym \u00b7 7 Test St', '(713) 555-0107', '', 29.7389, -95.3104],
  ['Memorial Pilates', '700 Placeholder Dr, Houston, TX 77007', '(713) 555-0108', site(6), 29.7665, -95.4402],
  ['Midtown CrossTrain', '31 Specimen Ave, Houston, TX 77002', '(713) 555-0108', site(7), 29.7402, -95.3777],
  ['Bayou Strength Club North', '2 Example Pkwy, Houston, TX 77018', '(713) 555-0110', site(2), 29.8302, -95.4171],
  ['Spring Branch Gym', '64 Sample Rd, Houston, TX 77055', '(713) 555-0111', site(8), 29.7996, -95.4903],
  ['Medical Center Wellness', '3 Test Blvd, Houston, TX 77030', '(713) 555-0112', site(9), 29.7079, -95.3985, true],
  ['Bellaire Swim and Gym', '19 Placeholder St, Houston, TX 77401', '(713) 555-0113', site(10), 29.7058, -95.4588],
  ['=HYPERLINK("http://x.test")', '5 Specimen Rd, Houston, TX 77003', '(713) 555-0114', '', 29.7512, -95.3402],
  ['Oak Forest Training', '77 Example Ct, Houston, TX 77092', '(713) 555-0115', 'ftp://old.example', 29.8259, -95.4596],
].slice(0, cfg.max);

(async () => {
  if (cfg.niche.startsWith('crash')) throw new Error('simulated crash');
  emit('PHASE', { city, phase: 'search' });
  await sleep(delay);
  if (cfg.niche.startsWith('nothing')) { console.log('  !! results list never appeared'); return; }
  emit('PHASE', { city, phase: 'scroll' });
  await sleep(delay);
  emit('PHASE', { city, phase: 'details' });
  if (cfg.niche.startsWith('hang')) await sleep(600000);
  for (const [i, [name, address, phone, website, lat, lng, mismatch = false]] of rows.entries()) {
    await sleep(delay);
    const maps_link = `https://www.google.com/maps/place/x/data=!4m7!3m6!1s0x${i}a:0x${i}b!8m2!3d${lat}!4d${lng}!16s`;
    emit('ROW', { city, name, address, phone, website, maps_link, mismatch });
    emit('PROGRESS', { city, i: i + 1, count: rows.length });
  }
})();
