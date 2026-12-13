const PRIZE_LABELS = {first: '一等奖', second: '二等奖', third: '三等奖'};
const MEDAL_LABELS = {gold: '金牌', silver: '银牌', bronze: '铜牌'};
const PRIZE_TIERS = Object.keys(PRIZE_LABELS);

const HONOUR_CONTESTS = {
  'CSP-S2': {label: 'CSP-S 第二轮', labels: PRIZE_LABELS},
  NOIP: {label: 'NOIP', labels: PRIZE_LABELS},
  PKUWC: {label: 'PKUWC', labels: MEDAL_LABELS},
  THUWC: {label: 'THUWC', labels: MEDAL_LABELS},
  THUPC: {label: 'THUPC', labels: MEDAL_LABELS},
  WC: {label: 'WC', labels: MEDAL_LABELS},
  APIO: {label: 'APIO', labels: MEDAL_LABELS},
  NOI: {label: 'NOI', labels: MEDAL_LABELS},
  IOI: {label: 'IOI', labels: MEDAL_LABELS}
};

// OIerDb 各赛区获奖名单的最低分比例中位数（CSP 2024–2026，NOIP 2024–2025）。
const PRIZE_LINE_RATIOS = {'CSP-S2': [0.472, 0.214], NOIP: [0.60, 0.40]};

function getContestPrizeLines(name, first) {
  const ratios = PRIZE_LINE_RATIOS[name];
  if (!ratios || !Number.isFinite(first) || first < 1) return null;
  const [second, third] = ratios.map(ratio => Math.max(1, Math.round(first * ratio)));
  return {first, second, third};
}

function getPrizeTier(score, lines) {
  if (!lines || !Number.isFinite(score)) return null;
  return PRIZE_TIERS.find(tier => score >= lines[tier]) ?? null;
}

function getCareerPrize(record, entry) {
  if (entry.eligible === false) return null;
  return Object.hasOwn(entry, 'prize') ? entry.prize
    : getPrizeTier(entry.score, record.prizeLines ?? getContestPrizeLines(record.name, record.passLine));
}

const HONOUR_ACHIEVEMENTS = [
  {id: 'firstPrize', title: '初露锋芒', description: '首次在 CSP-S 第二轮或 NOIP 获奖', target: 1},
  {id: 'firstMedal', title: '奖牌入柜', description: '首次获得一枚竞赛奖牌', target: 1},
  {id: 'noipFirst', title: 'NOIP 一等奖', description: '获得一个 NOIP 一等奖', target: 1},
  {id: 'tenHonours', title: '满载而归', description: '累计获得 10 项奖牌或等级奖', target: 10},
  {id: 'consecutive', title: '薪火相传', description: '连续两个学年获得奖牌或等级奖', target: 2},
  {id: 'noiGold', title: '全国金牌', description: '获得一枚 NOI 金牌', target: 1},
  {id: 'ioiMedal', title: '走向世界', description: '获得一枚 IOI 奖牌', target: 1}
];

function collectHonours(state) {
  const records = (state.careerCompetitions ?? [])
    .filter(record => Object.hasOwn(HONOUR_CONTESTS, record.name) && record.week >= 1 && !record.awardsPending)
    .sort((a, b) => a.week - b.week);
  const {yearWeeks} = getSeasonMode(state.seasonMode);
  const yearOf = week => Math.floor((week - 1) / yearWeeks) + 1;
  const contests = Object.fromEntries(Object.keys(HONOUR_CONTESTS).map(name => [name, new Map()]));
  const progress = {};
  const unlocked = {};
  const recordProgress = (id, value, week) => {
    progress[id] = Math.max(progress[id] ?? 0, value);
    if (value >= HONOUR_ACHIEVEMENTS.find(item => item.id === id).target) unlocked[id] ??= week;
  };

  let lastAwardYear = 0;
  let yearStreak = 0;
  let total = 0;
  for (const record of records) {
    const contest = HONOUR_CONTESTS[record.name];
    const year = yearOf(record.week);
    const annual = contests[record.name];
    const counts = annual.get(year) ?? Object.fromEntries(Object.keys(contest.labels).map(tier => [tier, 0]));
    annual.set(year, counts);
    for (const entry of record.entries ?? []) {
      if (entry.eligible === false || entry.notParticipated) continue;
      const isPrize = contest.labels === PRIZE_LABELS;
      const tier = isPrize ? getCareerPrize(record, entry) : entry.medal;
      if (!Object.hasOwn(counts, tier)) continue;
      counts[tier]++;
      recordProgress('tenHonours', ++total, record.week);
      recordProgress(isPrize ? 'firstPrize' : 'firstMedal', 1, record.week);
      if (record.name === 'NOIP' && tier === 'first') recordProgress('noipFirst', 1, record.week);
      if (record.name === 'NOI' && tier === 'gold') recordProgress('noiGold', 1, record.week);
      if (record.name === 'IOI') recordProgress('ioiMedal', 1, record.week);
      if (year !== lastAwardYear) {
        yearStreak = year === lastAwardYear + 1 ? yearStreak + 1 : 1;
        lastAwardYear = year;
        recordProgress('consecutive', yearStreak, record.week);
      }
    }
  }

  return {contests, progress, unlocked, yearOf, lastYear: yearOf(Math.max(state.week ?? 1, records.at(-1)?.week ?? 1))};
}

function settleHonourAchievements(state) {
  const {unlocked} = collectHonours(state);
  const newlyUnlocked = HONOUR_ACHIEVEMENTS.filter(({id}) =>
    Object.hasOwn(unlocked, id) && !Object.hasOwn(state.achievements ?? {}, id));
  state.achievements = unlocked;
  if (newlyUnlocked.length && typeof window.pushEvent === 'function') {
    window.pushEvent({
      name: '成就解锁',
      description: newlyUnlocked.map(({title}) => title).join('、'),
      week: state.week
    });
  }
}

function openHonours(state) {
  const {contests, progress, unlocked, yearOf, lastYear} = collectHonours(state);
  const dialog = document.createElement('dialog');
  dialog.className = 'honours-dialog';
  dialog.setAttribute('aria-labelledby', 'honours-title');
  dialog.innerHTML = `
    <div class="flex-between">
      <h2 id="honours-title">荣誉档案</h2>
      <form method="dialog"><button class="btn btn-ghost" autofocus>关闭</button></form>
    </div>
    <div class="flex-between honours-toolbar">
      <h3>历年奖项</h3>
      <label>比赛 <select id="honours-contest"></select></label>
    </div>
    <p class="small muted" id="honours-note" aria-live="polite"></p>
    <div id="honours-chart" class="honours-chart"></div>
    <details id="honours-data">
      <summary>查看逐年数据</summary>
      <div class="honours-table"></div>
    </details>
    <h3>成就 <span class="small muted">${Object.keys(unlocked).length} / ${HONOUR_ACHIEVEMENTS.length}</span></h3>
    <ul class="honours-achievements">${HONOUR_ACHIEVEMENTS.map(({id, title, description, target}) => {
      const completed = Object.hasOwn(unlocked, id);
      return `<li class="${completed ? 'honours-unlocked' : ''}">
        <strong>${title}</strong>
        <span class="small muted">${description}</span>
        <span class="small">${completed ? `已解锁 · 第 ${yearOf(unlocked[id])} 学年`
          : `未解锁 · ${progress[id] ?? 0} / ${target}`}</span>
      </li>`;
    }).join('')}</ul>`;
  document.body.append(dialog);

  const selector = dialog.querySelector('#honours-contest');
  for (const [name, contest] of Object.entries(HONOUR_CONTESTS)) {
    selector.add(new Option(contest.label, name));
  }
  selector.value = Object.keys(contests).find(name => contests[name].size > 0) ?? selector.value;
  const chartElement = dialog.querySelector('#honours-chart');
  const note = dialog.querySelector('#honours-note');
  const data = dialog.querySelector('#honours-data');

  let chart;
  const renderContest = () => {
    const annual = contests[selector.value];
    const labels = HONOUR_CONTESTS[selector.value].labels;
    chartElement.hidden = data.hidden = !annual.size;
    if (!annual.size) {
      note.textContent = '本存档还没有这项比赛的成绩。';
      return;
    }
    note.textContent = '按学年统计。折线空缺表示该学年暂无成绩。';
    const years = Array.from({length: lastYear}, (_, i) => i + 1);
    const formattedYears = years.map(year => `第 ${year} 学年`);
    const tiers = Object.keys(labels);
    const table = data.querySelector('.honours-table');
    table.innerHTML = `<table><thead><tr><th>学年</th>${tiers.map(tier => `<th>${labels[tier]}</th>`).join('')}</tr></thead>
      <tbody>${years.map((year, i) => `<tr><th>${formattedYears[i]}</th>${tiers.map(tier =>
        `<td>${annual.get(year)?.[tier] ?? '—'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

    if (!window.echarts) {
      chartElement.hidden = true;
      data.open = true;
      return;
    }
    chart ??= echarts.init(chartElement, 'dark');
    const scrollable = years.length > 12;
    chart.setOption({
      backgroundColor: '#22252b',
      color: ['#efa947', '#c4cbd3', '#ba805b'],
      grid: {left: 42, right: 24, top: 45, bottom: scrollable ? 70 : 36},
      legend: {top: 10},
      tooltip: {trigger: 'axis', confine: true},
      xAxis: {type: 'category', data: formattedYears},
      yAxis: {type: 'value', minInterval: 1, min: 0, max: ({max}) => Math.max(1, max)},
      dataZoom: scrollable ? [{type: 'slider', startValue: years.length - 12, endValue: years.length - 1}] : [],
      series: tiers.map(tier => ({
        name: labels[tier],
        type: 'line',
        symbol: 'circle',
        symbolSize: 7,
        lineStyle: {width: 2},
        data: years.map(year => annual.get(year)?.[tier] ?? null)
      }))
    }, true);
    chart.resize();
  };
  const observer = new ResizeObserver(() => {
    if (!chartElement.hidden) chart?.resize();
  });
  observer.observe(chartElement);
  selector.addEventListener('change', renderContest);
  dialog.addEventListener('close', () => {
    observer.disconnect();
    chart?.dispose();
    dialog.remove();
  }, {once: true});
  dialog.showModal();
  renderContest();
}
