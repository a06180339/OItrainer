// Persistent school and individual records. Use a separate stream for rival schools.
const Academy = (() => {
  const active = () => game.students.filter((s) => s.active !== false);
  const event = (name, description) => pushEvent({ name, description, week: game.week });
  const strength = (s) => Math.round(s.getComprehensiveAbility());
  const curves = ['少年天才', '大器晚成', '厚积薄发', '努力型', '比赛型'];
  const goals = [
    ['CSP-S2', 'first', 3, 3000],
    ['NOIP', 'first', 2, 4000],
    ['省选', 'passed', 2, 5500],
    ['NOI', 'gold', 1, 9000],
    ['IOI', 'gold', 1, 15000],
  ];
  const buildings = [
    ['心理咨询室', '每周额外减压 0.6', 5800],
    ['图书馆', '自习收益 +12%', 4900],
    ['评测集群', '模拟赛收益 +10%', 7200],
    ['荣誉墙', '招生额外计 5 点奖牌分', 8900],
    ['教研中心', '有教练的年级训练收益再乘 1.05', 9500],
    ['食堂', '每周有 20% 概率缩短一周病假', 4500],
    ['集训楼', '外出集训收益 +10%', 8200],
    ['体育馆', '娱乐后额外减压 3', 4800],
  ];
  const built = (i) => !!game.campus?.[i];
  function init(s) {
    if (s.profile) return;
    const seed = Array.from(s.name).reduce((n, c) => Math.imul(n, 33) ^ c.codePointAt(0), 12345);
    const rng = new SeededRandom(seed >>> 0);
    s.profile = {
      initial: strength(s),
      curve: Math.floor(rng.next() * curves.length),
      weeks: 0,
      titles: [],
      ratings: {},
      rounds: [],
    };
  }
  function growth(s) {
    const p = s.profile;
    if (!p) return 1;
    const senior = game.studentGrade(s) > 1;
    return (
      [senior ? 0.91 : 1.1, senior ? 1.24 : 0.96, p.weeks >= 10 ? 1.16 : 1, 1.07, 1][p.curve] *
      (p.titles.includes('勤学不辍') ? 1.05 : 1)
    );
  }
  function awaken(s, title) {
    if (s.profile.titles.includes(title)) return;
    s.profile.titles.push(title);
    event('天赋觉醒', `${s.name} · ${title}`);
  }
  function trained(s) {
    init(s);
    if (++s.profile.weeks === 5) event('潜力揭晓', `${s.name} 的成长类型为「${curves[s.profile.curve]}」。`);
    if (s.profile.weeks === 15) awaken(s, '勤学不辍');
  }
  function performance(s) {
    const p = s.profile;
    return (p?.curve === 4 ? 1.06 : 1) * (p?.titles.includes('金牌选手') ? 1.04 : 1);
  }
  function standings(site, value) {
    const thresholds =
      site === 'CF'
        ? [0, 1200, 1400, 1600, 1900, 2100, 2300, 2400, 2600, 3000]
        : [0, 400, 800, 1200, 1600, 2000, 2400, 2800];
    const labels =
      site === 'CF'
        ? [
            'Newbie',
            'Pupil',
            'Specialist',
            'Expert',
            'Candidate Master',
            'Master',
            'International Master',
            'Grandmaster',
            'International Grandmaster',
            'Legendary Grandmaster',
          ]
        : ['灰', '茶', '绿', '水', '蓝', '黄', '橙', '红'];
    return labels[thresholds.findLastIndex((n) => value >= n)];
  }
  // Estimate performance against a simulated field, never against class size.
  function rate(s, config, ratio) {
    const type = config.originalDef.onlineContestType;
    const site = type?.startsWith('Codeforces-') ? 'CF' : type?.startsWith('Atcoder-') ? 'AtCoder' : null;
    if (!site) return '';
    const history = (s.profile.ratings[site] ??= []);
    const prev = history.at(-1)?.value ?? (site === 'CF' ? 1000 : 400);
    const difficulty = config.problems.reduce((sum, p) => sum + p.difficulty, 0) / config.problems.length;
    const target =
      ratio === 0
        ? 0
        : Math.min(
            3800,
            difficulty * DIFFICULTY_NORMALIZE_DIVISOR * 4.8 +
              (ratio - 0.45) * 2150 +
              (site === 'CF' ? 300 : 0),
          );
    const delta = Math.round(clamp((target - prev) * (history.length < 5 ? 0.22 : 0.12), -145, 215));
    const value = prev + delta;
    history.push({ week: game.week, value, delta });
    const result = `${site} ${value} (${delta >= 0 ? '+' : ''}${delta}) · ${standings(site, value)}`;
    event(config.name, `${s.name} · ${result}`);
    return result;
  }
  function finish(states, config) {
    const participants = states.filter(
      (t) => !t.student.isInternational && game.students.includes(t.student),
    );
    if (!participants.length) return;
    const total = config.problems.reduce((v, p) => v + p.maxScore, 0);
    const team = config.originalDef.onlineContestType === 'THUPC';
    if (team) {
      const score = config.problems.reduce(
        (sum, p) => sum + Math.max(...participants.map((t) => t.getProblem(p.id).maxScore)),
        0,
      );
      config.teamSummary = `三人团体总分 ${score} / ${total}`;
      event('THUPC', participants.map((t) => t.student.name).join('、') + ' · ' + config.teamSummary);
    }
    const review = { name: config.name, week: game.week, rows: [] };
    for (const state of participants) {
      const s = state.student;
      init(s);
      const p = s.profile;
      const rating = rate(s, config, state.totalScore / total);
      const strategy = config.originalDef.writtenQuestions
        ? '笔试'
        : ContestStrategies.strategies[state.strategy];
      if (config.mock) {
        p.streak = state.totalScore === total ? (p.streak || 0) + 1 : 0;
        if (p.streak >= 3) awaken(s, 'AK 机器');
        p.rounds.push([game.week, config.name, state.totalScore, total, config.teamSummary]);
      }
      p.last = {
        strategy,
        rating,
        lines: state.highlights
          .slice()
          .sort((a, b) => a.day - b.day || a.time - b.time)
          .map((h) => `D${h.day} · ${h.time} 分　${h.message}`),
      };
      const topics = [
        ...new Set(
          config.problems
            .filter((q) => state.getProblem(q.id).maxScore < q.maxScore)
            .flatMap((q) => q.tags || []),
        ),
      ];
      if (topics.length) review.rows.push({ name: s.name, topics });
    }
    game.lastReview = review;
  }
  function summary(s) {
    const last = s.profile?.last;
    return last ? `<small class="academy-result">${last.strategy} ${last.rating}</small>` : '';
  }
  function progress(year) {
    return goals.map(([name, tier, target, reward]) => {
      const record = game.careerCompetitions.find(
        (r) => r.name === name && !r.awardsPending && game.schoolYear(r.week) === year,
      );
      const count =
        record?.entries.filter(
          (e) =>
            e.eligible !== false &&
            !e.notParticipated &&
            (tier === 'passed' ? e.passed : e.medal === tier || getCareerPrize(record, e) === tier),
        ).length || 0;
      return { name, tier, target, reward, count, key: year + '-' + name };
    });
  }
  function awards() {
    const record = game.careerCompetitions.at(-1);
    if (!record || record.awardsPending) return;
    if (record.name === 'NOI' || record.name === 'IOI') rankSchools(record);
    const year = game.schoolYear(record.week);
    game.grants ??= {};
    for (const goal of progress(year)) {
      if (goal.count < goal.target || game.grants[goal.key]) continue;
      game.grants[goal.key] = true;
      game.budget += goal.reward;
      event('校长拨款', `${goal.name} 年度目标达成，获得 ¥${goal.reward}。`);
    }
    if (record.name === 'NOI') {
      for (const s of active())
        if (record.entries.some((e) => e.name === s.name && e.medal === 'gold')) awaken(s, '金牌选手');
    }
    checkChallenge();
  }
  function initialize() {
    game.students.forEach(init);
    if (game.rivals) return;
    const rng = new SeededRandom((game.province_id || 1) * 301 + game.week);
    game.rivals =
      '星海 长江 清源 南山 江城 北辰 青藤 松湖 东岭 文华 致远 明德 知行 云川 青云 景山 明湖 启明 远洋 弘毅 海棠 望舒 松江 白鹭'
        .split(' ')
        .map((name, i) => ({
          name: name + '中学',
          coach: 1 + (i % 4),
          campus: 1 + Math.floor(rng.next() * 4),
          gold: 0,
          ioi: 0,
          roster: Array.from({ length: 8 }, (_, j) => [
            j < 4 ? 0 : 1,
            Math.round(13 + rng.next() * 19 + (j < 4 ? 0 : 14)),
          ]),
        }));
    game.rivalSeed = Math.floor(rng.next() * 1e8);
  }
  function advance() {
    const rng = new SeededRandom(game.rivalSeed + game.week);
    const yearEnd = game.week % game.yearWeeks === 0;
    if (game.schoolChallenge === 'school') checkChallenge();
    for (const school of game.rivals) {
      for (const member of school.roster)
        member[1] += ((8 + school.coach * 2 + school.campus) * (0.55 + rng.next())) / game.yearWeeks;
      if (yearEnd) {
        school.roster = school.roster.filter((m) => ++m[0] < 2);
        school.coach = clampInt(school.coach + Math.floor(rng.next() * 3) - 1, 1, 5);
        school.campus = clampInt(school.campus + Math.floor(rng.next() * 3) - 1, 1, 5);
        for (let i = 0; i < 4; i++) school.roster.push([0, Math.round(11 + rng.next() * 18 + school.campus)]);
      }
    }
    for (const s of active()) {
      if (built(0)) s.pressure = Math.max(0, s.pressure - 0.6);
      if (built(5) && s.sick_weeks > 0 && rng.next() < 0.2) s.sick_weeks--;
    }
  }
  function scholarship() {
    if (!game.endless || !game.awaitingAnnualIntake || game.schoolChallenge === 'n') return null;
    const rng = new SeededRandom(game.rivalSeed + game.schoolYear() * 7919);
    const rival = game.rivals[Math.floor(rng.next() * game.rivals.length)];
    const tier = rng.next() < 0.3 ? 'SSR' : 'SR';
    const chance = clampInt(
      50 + game.reputation * 0.25 + game.facilities.dorm * 2 - rival.coach * 4 - (tier === 'SSR' ? 12 : 0),
      20,
      92,
    );
    return { rival, tier, chance, cost: tier === 'SSR' ? 8000 : 3800 };
  }
  function scholarshipUI() {
    const offer = scholarship();
    if (!offer) return '';
    const { tier, chance, cost, rival } = offer;
    return `<section class="offer"><label><input id="scholarship" type="checkbox" ${game.budget < cost * COST_MULTIPLIER ? 'disabled' : ''}>
      争取 ${tier} 特招生 · 奖学金 ¥${cost * COST_MULTIPLIER}</label>
      <p class="small">与${rival.name}竞争 · 签约率 ${chance}%（受声誉和宿舍影响）。成功占用一个名额，失败不扣款，照常抽卡。</p></section>`;
  }
  function sign() {
    const offer = scholarship();
    if (!offer || game.budget < offer.cost * COST_MULTIPLIER) return null;
    const { rival, tier, chance, cost } = offer;
    if (getRandom() * 100 >= chance) {
      rival.roster.at(-1)[1] += tier === 'SSR' ? 8 : 4;
      event('招生竞争', `${tier} 特招生选择了${rival.name}，名额转为普通抽卡。`);
      return null;
    }
    game.recordExpense(cost, '招生奖学金');
    return RECRUIT_TIERS.filter((t) => t.name === tier).map((t) => ({ ...t, chance: 100 }));
  }
  function rankSchools(record) {
    if (record.rivalsSettled) return;
    record.rivalsSettled = true;
    const rng = new SeededRandom(game.rivalSeed + record.week);
    const noi = record.name === 'NOI';
    for (const school of game.rivals) {
      const scores = school.roster.map((m) => m[1] + rng.next() * 20).sort((a, b) => b - a);
      const gold = noi ? scores.filter((v) => v > 72).length : Number(scores[0] > 82 && rng.next() < 0.25);
      school[noi ? 'gold' : 'ioi'] += gold;
      if (noi) school.lastGold = gold;
    }
  }
  function ranking() {
    const medals = collectHonours(game).contests;
    const sum = (name) => [...medals[name].values()].reduce((v, x) => v + x.gold, 0);
    const ours = {
      name: '本校',
      power: power(active().map(strength)),
      gold: sum('NOI'),
      ioi: sum('IOI'),
      lastGold: [...medals.NOI.values()].at(-1)?.gold || 0,
    };
    function power(values) {
      return Math.round(
        values
          .sort((a, b) => b - a)
          .slice(0, 4)
          .reduce((x, y) => x + y, 0) / 4,
      );
    }
    return [ours, ...game.rivals.map((r) => ({ ...r, power: power(r.roster.map((m) => m[1])) }))].sort(
      (a, b) => b.power - a.power,
    );
  }

  const challenges = {
    solo: '一人之力 · IOI 金牌',
    poor: '寒门崛起 · ¥3,000 起步拿 NOI 金牌',
    n: '全 N 卡 · NOI 金牌',
    ur: '黄金一代 · 5 UR 争取 4 人参加 IOI',
    perfect: '满分梦想 · IOI 满分',
    dynasty: '王朝 · 连续十届 NOI 金牌',
    school: '五年内进入全国前十',
    hard: '强省突围 · 省选难度 +15% 并晋级 NOI',
  };
  function checkChallenge() {
    const id = game.schoolChallenge;
    if (!id || game.challengeWon) return;
    const records = game.careerCompetitions.filter((r) => !r.awardsPending);
    const gold = (r, name) => r.name === name && r.entries.some((e) => e.medal === 'gold');
    const years = new Set(records.filter((r) => gold(r, 'NOI')).map((r) => game.schoolYear(r.week)));
    const win =
      id === 'dynasty'
        ? [...years].some((y) => Array.from({ length: 10 }, (_, i) => y - i).every((v) => years.has(v)))
        : id === 'school'
          ? game.schoolYear() < 5 &&
            ranking()
              .slice(0, 10)
              .some((r) => r.name === '本校')
          : records.some((r) =>
              id === 'solo'
                ? gold(r, 'IOI')
                : id === 'ur'
                  ? r.name === 'IOI' && r.entries.length === 4
                  : id === 'perfect'
                    ? r.name === 'IOI' && r.entries.some((e) => e.score === r.maxScore)
                    : id === 'hard'
                      ? r.name === 'NOI' && r.entries.length > 0
                      : gold(r, 'NOI'),
            );
    if (win) {
      game.challengeWon = game.week;
      event('挑战达成', challenges[id]);
    }
  }
  function review() {
    const r = game.lastReview;
    if (!r?.rows.length) return;
    const modes = [
      ['自主补题', 0, 1.8],
      ['教练讲评', 900, 2.7],
      ['邀请出题人', 2400, 3.8],
    ];
    showModal(`<h3>补题 · ${r.name}</h3><p>用一周巩固未满分题涉及的知识点。每场限一次。</p>
      ${r.rows.map((row) => `<p>${row.name} · ${row.topics.join(' / ')}</p>`).join('')}
      ${modes.map(([name, price, gain], i) => `<button class="btn" data-review="${i}" ${price * COST_MULTIPLIER > game.budget ? 'disabled' : ''}>${name} · ¥${price * COST_MULTIPLIER} · 基础 +${gain}</button>`).join(' ')}
      <button class="btn btn-ghost" onclick="closeModal()">取消</button>`);
    document.querySelectorAll('[data-review]').forEach(
      (btn) =>
        (btn.onclick = () => {
          const [name, price, gain] = modes[btn.dataset.review];
          if (
            game.lastReview !== r ||
            game.budget < price * COST_MULTIPLIER ||
            hasPendingRequiredEvents() ||
            game.awaitingAnnualIntake
          )
            return;
          game.recordExpense(price, name);
          for (const s of active()) {
            const row = r.rows.find((x) => x.name === s.name);
            if (!row) continue;
            trained(s);
            for (const t of row.topics)
              s.addKnowledge(t, gain * game.seasonGrowth * game.trainingMultiplier(s));
          }
          delete game.lastReview;
          closeModal();
          safeWeeklyUpdate(1);
        }),
    );
  }
  function market() {
    const offers = [
      { name: '校队助教', cost: 2000, salary: 180, mult: 1.08 },
      { name: '算法讲师', cost: 7800, salary: 560, mult: 1.16 },
      { name: '金牌教练', cost: 19600, salary: 1180, mult: 1.25 },
    ];
    const alumnus = game.students.filter((s) => s.retiredWeek).sort((a, b) => strength(b) - strength(a))[0];
    if (alumnus)
      offers.push({
        name: alumnus.name + ' · 校友',
        cost: 3600,
        salary: 320,
        mult: 1 + Math.min(20, Math.round(strength(alumnus) / 4)) / 100,
      });
    return offers.filter(
      (o, i) =>
        i !== 1 + (game.schoolYear() % 2) && !Object.values(game.gradeCoaches).some((c) => c.name === o.name),
    );
  }
  function hire(i, grade) {
    const o = market()[i];
    if (
      !o ||
      game.awaitingAnnualIntake ||
      game.gradeCoaches[grade] ||
      !active().some((s) => game.studentGrade(s) === grade) ||
      game.budget < o.cost * COST_MULTIPLIER
    )
      return;
    game.recordExpense(o.cost, o.name);
    game.gradeCoaches[grade] = o;
    saveGame(true);
    renderAll();
    closeModal();
    gradeCoachesUI();
  }
  function coaches() {
    return `<details><summary>教练市场 · 每学年轮换</summary>${market()
      .map(
        (
          o,
          i,
        ) => `<p>${o.name} · 收益 +${Math.round(100 * (o.mult - 1))}% · 签约 ¥${o.cost * COST_MULTIPLIER} · 周薪 ¥${o.salary * COST_MULTIPLIER}</p>
      ${[1, 2, 3]
        .filter((g) => !game.gradeCoaches[g] && active().some((s) => game.studentGrade(s) === g))
        .map(
          (g) =>
            `<button class="btn" onclick="Academy.hire(${i},${g})" ${game.budget < o.cost * COST_MULTIPLIER ? 'disabled' : ''}>聘至高${g}</button>`,
        )
        .join(' ')}`,
      )
      .join('')}</details>`;
  }
  function chart(site, h) {
    if (!h?.length) return `<section><b>${site}</b><p>尚未参加定级赛</p></section>`;
    const value = h.at(-1).value;
    const peak = Math.max(...h.map((x) => x.value));
    const low = Math.min(...h.map((x) => x.value));
    const pts = h.map(({ value }, i) => [
      10 + (260 * i) / Math.max(1, h.length - 1),
      65 - (50 * (value - low)) / Math.max(1, peak - low),
    ]);
    return `<section><b>${site}　${value}</b> · ${standings(site, value)}<p>峰值 ${peak}　共 ${h.length} 场</p>
      <svg viewBox="0 0 280 80" role="img" aria-label="${site} 历次 Rating"><path d="M10 15H270M10 40H270M10 65H270" stroke="#d7e4ea" stroke-dasharray="3 4"/><polyline points="${pts.join(' ')}" fill="none" stroke="currentColor" stroke-width="2"/>
      ${pts.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="3" fill="currentColor"><title>第 ${h[i].week} 周 · ${h[i].value}</title></circle>`).join('')}</svg>
      <details><summary>查看变化</summary>${h.map((r) => `第 ${r.week} 周 · ${r.value} (${r.delta >= 0 ? '+' : ''}${r.delta})`).join('<br>')}</details></section>`;
  }
  function dossier(s) {
    if (!s) return '暂无队员';
    const p = s.profile;
    const contests = game.careerCompetitions.flatMap((r) =>
      r.entries
        .filter((e) => e.name === s.name && e.eligible !== false && !e.notParticipated)
        .map((e) => [
          r.week,
          r.name,
          e.score,
          r.maxScore,
          MEDAL_LABELS[e.medal] || PRIZE_LABELS[getCareerPrize(r, e)] || '',
        ]),
    );
    const logs = [...contests, ...p.rounds].sort((a, b) => b[0] - a[0]);
    return `<h3>${s.name}　${s.recruitTier || ''} · 第 ${(s.entryYear || 0) + 1} 届 ${s.retiredWeek ? ' · 已退役' : ''}</h3>
      <p>综合能力 ${p.initial} → ${strength(s)}　${p.weeks >= 5 || s.retiredWeek ? curves[p.curve] : '潜力未揭晓 · 训练 ' + p.weeks + '/5'}　${p.titles.join(' · ')}</p>
      <div class="academy-grid">${chart('CF', p.ratings.CF)}${chart('AtCoder', p.ratings.AtCoder)}</div>
      <p class="muted">通过「模拟赛 → 网赛与邀请赛」参加 Rated 场次。分数根据题目难度、得分率与原 Rating 估算，独立于真实账号。</p>
      <h4>下一场编程赛 · 策略概率</h4>
      <div class="academy-chips">${ContestStrategies.preferences(s)
        .map((x) => `<span>${x.label} ${(x.chance * 100).toFixed(1)}%</span>`)
        .join('')}</div>
      ${p.last ? `<details><summary>最近一场 · ${p.last.strategy}　${p.last.rating}</summary>${p.last.lines.join('<br>')}</details>` : ''}
      <details><summary>参赛记录 · ${logs.length} 场</summary>${logs.map(([w, n, v, max, tag]) => `<p>第 ${w} 周　${n}　${v}/${max}　${tag || ''}</p>`).join('')}</details>
      <details><summary>成长与觉醒规则</summary>少年天才前期成长快，大器晚成高二爆发，厚积薄发在第 10 次训练后加速，努力型训练 +7%，比赛型发挥 +6%。训练 15 次觉醒勤学不辍（训练 +5%），模拟赛连续三场满分觉醒 AK 机器（解题速度 +5%），NOI 金牌觉醒金牌选手（发挥 +4%）。</details>`;
  }
  function history() {
    const stars = game.students
      .map((s) => {
        const wins = game.careerCompetitions.flatMap((r) =>
          r.entries.filter((e) => e.name === s.name && e.medal === 'gold').map(() => r.name),
        );
        return { s, wins };
      })
      .filter((x) => x.wins.length)
      .sort((a, b) => b.wins.length - a.wins.length);
    return `<h3>名人堂 · 金牌选手</h3>${stars.map(({ s, wins }) => `<p>${s.name} · ${s.recruitTier || ''}　${wins.join(' / ')}</p>`).join('') || '等待首枚金牌'}
      <h3>校史纪录</h3>${['NOI', 'IOI']
        .map((name) => {
          const events = game.careerCompetitions.filter((r) => r.name === name && !r.awardsPending);
          const first = events.find((r) => r.entries.some((e) => e.medal === 'gold'));
          return `<p>${name}　首金 ${first ? '第 ' + first.week + ' 周' : '—'}　单届最多 ${Math.max(0, ...events.map((r) => r.entries.filter((e) => e.medal === 'gold').length))} 金</p>`;
        })
        .join('')}
      <h3>退役名册</h3>${
        game.students
          .filter((s) => s.retiredWeek)
          .map(
            (s) =>
              `<button class="btn btn-ghost" data-person="${game.students.indexOf(s)}">${s.name} · 第 ${s.retiredWeek} 周退役</button>`,
          )
          .join(' ') || '暂无退役选手'
      }`;
  }
  function open(tab = 0, index = game.students.indexOf(active()[0])) {
    const d = document.createElement('dialog');
    d.className = 'academy';
    const draw = () => {
      const tabs = ['学生档案', '全国学校榜', '校史馆', '年度目标', '校园建设'];
      d.innerHTML = `<form method="dialog"><button class="btn btn-ghost">关闭</button></form>
        <h2>校队中心</h2><nav>${tabs.map((t, i) => `<button data-tab="${i}" class="btn ${i === tab ? '' : 'btn-ghost'}">${t}</button>`).join('')}</nav><article></article>`;
      const body = d.querySelector('article');
      if (tab === 0) {
        body.innerHTML = `<select aria-label="选择学生">${game.students.map((s, i) => `<option value="${i}" ${index === i ? 'selected' : ''}>${s.name} ${s.active === false ? '· 离队' : ''}</option>`).join('')}</select>${dossier(game.students[index] || game.students[0])}`;
        body.querySelector('select').onchange = (e) => {
          index = +e.target.value;
          draw();
        };
      } else if (tab === 1) {
        body.innerHTML = `<details><summary>全国选手实力榜 · 前 20</summary>${[
          ...active().map((s) => [s.name, '本校', strength(s)]),
          ...game.rivals.flatMap((r) =>
            r.roster.map(([g, v], i) => [`高${g + 1} · ${(i % 4) + 1} 号`, r.name, Math.round(v)]),
          ),
        ]
          .sort((a, b) => b[2] - a[2])
          .slice(0, 20)
          .map(([n, school, v], i) => `<p>${i + 1}　${school}　${n}　${v}</p>`)
          .join(
            '',
          )}</details><p>按最强四人平均能力排名，空位计零。24 所模拟学校每周训练，每年换届。对手奖牌独立估算，不占本校晋级名额。</p>
          ${ranking()
            .map(
              (
                r,
                i,
              ) => `<details ${r.name === '本校' ? 'class="ours"' : ''}><summary>${i + 1}　${r.name} · 实力 ${r.power}　上届 NOI ${r.lastGold} 金　累计 NOI ${r.gold} 金 / IOI ${r.ioi} 金</summary>
          ${
            r.roster
              ? `教练 Lv.${r.coach} · 设施 Lv.${r.campus}<p>${r.roster.map(([g, v]) => `高${g + 1} · ${Math.round(v)}`).join('　')}</p>`
              : active()
                  .map((s) => s.name + ' ' + strength(s))
                  .join('　')
          }</details>`,
            )
            .join('')}`;
      } else if (tab === 2) body.innerHTML = history();
      else if (tab === 3) {
        body.innerHTML = `<h3>第 ${game.schoolYear() + 1} 学年 · 达标自动拨款</h3>${game.schoolChallenge ? `<p>${challenges[game.schoolChallenge]} · ${game.challengeWon ? '已完成' : '进行中'}</p>` : ''}
        ${progress(game.schoolYear())
          .map(
            (g) =>
              `<section>${g.name} ${{ first: '一等奖', passed: '晋级', gold: '金牌' }[g.tier]}　${g.count}/${g.target} 人　¥${g.reward}　${game.grants?.[g.key] ? '已到账' : ''}</section>`,
          )
          .join('')}`;
      } else {
        body.innerHTML = `<h3>校园建设 · 可用 ¥${Math.floor(game.budget)}</h3><div class="academy-grid">${buildings.map(([n, e, c], i) => `<section><b>${n}</b><p>${e}</p><button class="btn" data-buy="${i}" ${built(i) || game.awaitingAnnualIntake || game.budget < c * COST_MULTIPLIER ? 'disabled' : ''}>${built(i) ? '已建成' : '建设 ¥' + c * COST_MULTIPLIER}</button></section>`).join('')}</div>`;
      }
      d.scrollTop = 0;
    };
    d.onclick = (e) => {
      const { tab: t, person, buy } = e.target.dataset;
      if (t != null) tab = +t;
      else if (person != null) {
        tab = 0;
        index = +person;
      } else if (buy != null) {
        const [name, , cost] = buildings[buy];
        if (built(buy) || game.awaitingAnnualIntake || game.budget < cost * COST_MULTIPLIER) return;
        game.recordExpense(cost, name);
        (game.campus ??= {})[buy] = true;
        saveGame(true);
        renderAll();
      } else return;
      draw();
    };
    d.onkeydown = (e) => e.stopPropagation();
    d.onclose = () => d.remove();
    document.body.append(d);
    draw();
    d.showModal();
  }
  return {
    scholarshipUI,
    sign,
    initialize,
    init,
    advance,
    growth,
    performance,
    trained,
    finish,
    summary,
    awards,
    open,
    review,
    coaches,
    hire,
    built,
    challenges,
    ranking,
  };
})();
