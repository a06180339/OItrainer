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
    for (const id of ['Codeforces-Div2', 'Atcoder-ABC']) {
      await p.evaluate(() => {
        game.week = 1;
        window._shownMockResults?.clear();
        renderAll();
      });
      await p.click('#action-mock');
      assert.doesNotMatch(await p.locator('#mock-difficulty').textContent(), /THUPC|PKUWC|THUWC/);
      assert.doesNotMatch(await p.locator('#mock-contest-type').textContent(), /THUPC|PKUWC|THUWC/);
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
      await p.evaluate(() => closeModal());
    }
    await p.reload();
    await p.evaluate(() => {
      window.tutorialManager.start = () => {};
    });
    await p.click('.profile-link');
    assert.equal(await p.locator('.academy svg').count(), 2);
    await p.click('.academy form button');
    assert(await p.evaluate(() => game.campus[1] && game.students[0].profile.rounds.length === 2));
    await p.click('#action-review');
    await p.click('[data-review="0"]');
    assert(await p.evaluate(() => !game.lastReview && game.week === 3));

    const scheduleOK = await p.evaluate(() => {
      return ['classic', 'calendar', 'endless'].every((mode) => {
        const contests = buildSeasonSchedule(mode);
        return (
          new Set(contests.map((c) => c.week)).size === contests.length &&
          ['THUPC', 'PKUWC', 'THUWC'].every(
            (name) => contests.filter((c) => c.open && c.name === name).length === 2,
          )
        );
      });
    });
    assert(scheduleOK);
    for (const name of ['PKUWC', 'WC', 'THUWC', 'THUPC', 'APIO']) {
      const cash = await p.evaluate((name) => {
        recentEvents.length = 0;
        const contest = competitions.find((c) => c.name === name);
        game.week = contest.week;
        game.careerCompetitions = ['NOIP', 'CSP-S2'].map((key) => ({
          name: key,
          week: competitions.find((c) => c.name === key).week,
          entries: game.students.map((s) => ({ name: s.name, score: 400 })),
        }));
        renderAll();
        return game.budget;
      }, name);
      await p.click('#comp-only-action');
      const source = ['WC', 'THUPC'].includes(name) ? 'CSP-S2' : 'NOIP';
      assert((await p.innerText('#modal-root')).includes(source + ' 推荐线'));
      if (name === 'THUPC') {
        await p.uncheck('.team-pick >> nth=0');
        assert(await p.isDisabled('#enter-open-contest'));
        await p.check('.team-pick >> nth=3');
      }
      await p.click('#enter-open-contest');
      await p.click('#contest-fast-forward-btn');
      await p.click('#contest-finish-btn');
      await p.waitForSelector('.result-table');
      const text = await p.innerText('#modal-root');
      assert.match(text, /本届奖牌线/);
      if (name === 'THUPC') assert.match(text, /三人团体总分/);
      if (['PKUWC', 'THUWC'].includes(name)) assert.match(text, /第 2 天/);
      const { record, budget, first, tracked } = await p.evaluate(() => {
        const record = game.careerCompetitions.at(-1);
        return {
          record,
          budget: game.budget,
          first: game.students[0].name,
          tracked: collectHonours(game).contests[record.name].has(1),
        };
      });
      assert.equal(record.name, name);
      assert(tracked && record.totalReward > 0);
      assert.equal(budget, cash + record.totalReward);
      if (name === 'THUPC') {
        assert.equal(record.entries.length, 3);
        assert(
          record.entries.every(
            (e) =>
              e.name !== first &&
              e.score === record.teamScore &&
              e.individualScore <= e.score &&
              e.medal === record.entries[0].medal,
          ),
        );
      }
      await p.evaluate(() => closeModal());
      if (name === 'THUPC') {
        await p.reload();
        await p.waitForSelector('#student-list .student-box');
        assert.equal(await p.locator('#comp-only-action').count(), 0);
        assert.equal(await p.evaluate(() => game.budget), budget);
        assert.deepEqual(
          await p.evaluate(() => game.careerCompetitions.at(-1)),
          JSON.parse(JSON.stringify(record)),
        );
      }
    }
    await p.evaluate(() => {
      game.week = competitions.find((c) => c.name === 'THUPC' && c.week > 52).week;
      game.lastIntakeYear = 1;
      renderAll();
    });
    await p.click('#comp-only-action');
    assert(await p.isDisabled('#enter-open-contest'));
    await p.click('#skip-open-contest');
    assert.equal(await p.locator('#comp-only-action').count(), 0);
    const checks = await p.evaluate(() => {
      checkRandomEvents = () => renderAll();
      const result = {};
      // Force T1 to stall after earning partial credit, even for a focused student.
      const { ContestSimulator, buildContestConfig } = CompetitionEngine;
      const student = new Student('测试队员', 1, 1, 60);
      student.talents = new Set(['稳扎稳打', '专注']);
      student.speedFactor = 1;
      for (const mock of [false, true]) {
        const contest = buildContestConfig({ name: 'NOIP', numProblems: 4, maxScore: 400, difficulty: 500, mock });
        const sim = new ContestSimulator(contest, [student], game);
        const state = sim.students[0];
        let repeated = false;
        sim.attemptSubtask = (_, problem, subtask) => {
          if (subtask.score <= problem.maxScore) repeated = true;
          return problem.id !== 0 || problem.attempts === 1;
        };
        sim.advanceTicks(9);
        const first = state.getProblem(0);
        result['rotation' + mock] = !repeated && first.maxScore > 0 && !first.solved &&
          state.getProblem(1).attempts > 0 && state.highlights.some(h => h.type === 'skip');
      }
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
      result.payroll =
        game.gradeCoaches[1].name.includes('校友') &&
        game.getWeeklyFinances().payroll === 320 &&
        game.budget === cash - 3600;
      const s = game.students.at(-1);
      game.careerCompetitions.push({
        week: 105,
        name: 'NOI',
        entries: [{ name: s.name, score: 600, medal: 'gold' }],
      });
      const before = game.budget;
      Academy.awards();
      Academy.awards();
      result.noExtraGrant = game.budget === before && s.profile.titles.includes('金牌选手');
      result.schools = Academy.ranking().length === 25;
      game.week = 157;
      const balance = game.budget;
      once = true;
      getRandom = () => (once ? ((once = false), 0.999) : random());
      confirmAnnualIntake(1, true);
      getRandom = random;
      result.failedOffer =
        game.budget === balance &&
        !game.students.at(-1).scholarship &&
        game.students.filter((s) => s.entryYear === 3).length === 1;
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
