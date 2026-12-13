// Serve the repo with python3 -m http.server 8765, then run node tests/academy.cjs with Playwright.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    p.setDefaultTimeout(4500);
    const errors = [];
    p.on('pageerror', (e) => {
      errors.push(e.message);
      console.log(e);
    });
    await p.route('https://**', (r) => r.abort());
    const url = 'http://127.0.0.1:8765/game.html?new=1&mode=endless&c=4';
    await p.goto(url);
    await p.waitForURL(/game.html$/);
    await p.evaluate(() => {
      window.tutorialManager.start = () => {};
      setRandomSeed(318);
      checkRandomEvents = () => renderAll();
    });
    await p.click('.recruit-results button');
    await p.click('#academy-open');
    for (const tab of [1, 2, 3, 4]) await p.click('[data-tab="' + tab + '"]');
    await p.click('[data-buy="1"]');
    await p.click('.academy form button');
    for (const id of ['THUPC', 'PKUWC', 'Codeforces-Div2', 'Atcoder-ABC', 'THUWC']) {
      await p.evaluate(() => {
        game.week = 1;
        window._shownMockResults?.clear();
        renderAll();
      });
      await p.click('#action-mock');
      await p.selectOption('#mock-purchase', '0');
      await p
        .locator('#mock-contest-type-grid .option-card')
        .nth(await p.evaluate((id) => ONLINE_CONTEST_TYPES.findIndex((t) => t.name === id), id))
        .click();
      await p.click('#mock-submit');
      await p.click('#contest-fast-forward-btn');
      await p.click('#contest-finish-btn');
      await p.waitForSelector('.result-table');
      const txt = await p.innerText('#modal-root');
      assert.doesNotMatch(txt, /NaN|undefined/);
      if (id === 'THUPC') {
        assert.match(txt, /三人团体总分/);
        assert.equal(await p.locator('.academy-result').count(), 3);
      }
      if (id.includes('WC')) assert.match(txt, /第 2 天/);
      await p.evaluate(() => closeModal());
    }
    await p.reload();
    await p.evaluate(() => {
      window.tutorialManager.start = () => {};
    });
    await p.click('.profile-link');
    assert.equal(await p.locator('.academy svg').count(), 2);
    await p.click('.academy form button');
    assert(await p.evaluate(() => game.campus[1] && game.students[0].profile.rounds.length === 5));
    await p.click('#action-review');
    await p.click('[data-review="0"]');
    assert(await p.evaluate(() => !game.lastReview && game.week === 3));

    const checks = await p.evaluate(() => {
      checkRandomEvents = () => renderAll();
      const result = {};
      const probs = ContestStrategies.preferences(game.students[0]);
      result.strategies =
        probs.length === 8 &&
        probs.every((x) => x.chance > 0) &&
        Math.abs(probs.reduce((v, x) => v + x.chance, 0) - 1) < 1e-8;
      game.budget = 100000;
      game.week = 105;
      game.lastIntakeYear = 1;
      const price = Number(Academy.scholarshipUI().match(/¥(\d+)/)[1]);
      const random = getRandom;
      let once = true;
      getRandom = () => (once ? ((once = false), 0) : random());
      confirmAnnualIntake(2, true);
      getRandom = random;
      result.scholarship = game.budget === 100000 - price && game.students.at(-2).scholarship === true;
      result.graduation = game.students.filter((s) => s.retiredWeek === 105).length === 4;
      result.alumni = Academy.coaches().includes('校友');
      const cash = game.budget;
      Academy.hire(2, 1);
      result.payroll = game.gradeCoaches[1].name.includes('校友') &&
        game.getWeeklyFinances().payroll === 320 && game.budget === cash - 3600;
      const s = game.students.at(-1);
      game.careerCompetitions.push({
        week: 105,
        name: 'NOI',
        entries: [{ name: s.name, score: 600, medal: 'gold' }],
      });
      const before = game.budget;
      Academy.awards();
      Academy.awards();
      result.grant = game.budget === before + 9000 && s.profile.titles.includes('金牌选手');
      result.schools = Academy.ranking().length === 25;
      game.week = 157;
      const balance = game.budget;
      once = true;
      getRandom = () => (once ? ((once = false), 0.999) : random());
      confirmAnnualIntake(1, true);
      getRandom = random;
      result.failedOffer = game.budget === balance && !game.students.at(-1).scholarship &&
        game.students.filter(s => s.entryYear === 3).length === 1;
      return result;
    });
    for (const [name, value] of Object.entries(checks)) assert(value, name);
    for (const [id, count, tier] of [
      ['solo', 1],
      ['ur', 5, 'UR'],
      ['n', 4, 'N'],
      ['poor', 4],
    ]) {
      await p.goto(url + '&school=' + id);
      await p.waitForURL(/game.html$/);
      const state = await p.evaluate(() => ({
        tiers: game.students.map((s) => s.recruitTier),
        budget: game.budget,
      }));
      assert.equal(state.tiers.length, count);
      if (tier) assert(state.tiers.every((x) => x === tier));
      if (id === 'poor') assert.equal(state.budget, 3000);
    }
    assert.deepEqual(errors, []);
    console.log('Academy checks passed');
  } finally {
    await browser.close();
  }
})();
