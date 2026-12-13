/* models.js - Student / Facilities / GameState / competitions 构建 */
// 依赖：constants.js, utils.js

class Student {
  constructor(name,thinking,coding,mental){
    this.name=name; 
    // 基础属性（永久值）
    this._base_thinking=thinking; 
    this._base_coding=coding; 
    this._base_mental=mental;
    
    // 临时增益系统：存储比赛/模拟赛中的临时修改
    this._temp_modifiers = {
      thinking: 0,
      coding: 0,
      mental: 0,
      knowledge_ds: 0,
      knowledge_graph: 0,
      knowledge_string: 0,
      knowledge_math: 0,
      knowledge_dp: 0,
      constmental: 0  // 比赛中的临时心理值修正
    };
    
    // 兼容性：提供 getter/setter 让外部代码无感知
    Object.defineProperty(this, 'thinking', {
      get: () => this._base_thinking + (this._temp_modifiers.thinking || 0),
      set: (val) => { this._base_thinking = val; },
      enumerable: true
    });
    Object.defineProperty(this, 'coding', {
      get: () => this._base_coding + (this._temp_modifiers.coding || 0),
      set: (val) => { this._base_coding = val; },
      enumerable: true
    });
    Object.defineProperty(this, 'mental', {
      get: () => this._base_mental + (this._temp_modifiers.mental || 0),
      set: (val) => { this._base_mental = val; },
      enumerable: true
    });
    
    // talents: 特质/技能列表（Set of strings）
    // 预留接口：TalentManager 可以注册具体特质的触发逻辑，游戏事件/比赛等可调用 student.triggerTalents(eventName, ctx)
    this.talents = new Set();
  this.knowledge_ds = KNOWLEDGE_ABLILTY_START;
  this.knowledge_graph = KNOWLEDGE_ABLILTY_START;
  this.knowledge_string = KNOWLEDGE_ABLILTY_START;
  this.knowledge_math = KNOWLEDGE_ABLILTY_START;
  this.knowledge_dp = KNOWLEDGE_ABLILTY_START;
    this.pressure=20; this.comfort=50;
    // 事件产生的临时修正值（会在每周自动衰减）
    this.comfort_modifier = 0;
    this.pressure_modifier = 0;
    this.burnout_weeks=0; this.depression_count=0; this.high_pressure_weeks=0;
    this.active=true; this.sick_weeks=0;
    if(name) this.initializeFactors();
  }

  initializeFactors(random = getRandom){
    this.trainingFactor ??= Math.round(88 + random() * 24) / 100;
    this.speedFactor ??= Math.round(90 + random() * 20) / 100;
    this.performanceFactor ??= Math.round(92 + random() * 16) / 100;
  }
  
  // 临时增益管理方法
  applyTempModifier(attribute, value) {
    if(this._temp_modifiers && typeof this._temp_modifiers[attribute] !== 'undefined'){
      this._temp_modifiers[attribute] = value;
    }
  }
  
  clearTempModifiers() {
    if(this._temp_modifiers){
      for(const key in this._temp_modifiers){
        this._temp_modifiers[key] = 0;
      }
    }
    // 同时清理旧的备份系统
    this._talent_backup = {};
    this._talent_state = {};
  }
  
  getTempModifier(attribute) {
    return this._temp_modifiers ? (this._temp_modifiers[attribute] || 0) : 0;
  }
  getAbilityAvg(){ return (this.thinking + this.coding + this.mental)/3.0; }
  getKnowledgeTotal(){ return (this.knowledge_ds + this.knowledge_graph + this.knowledge_string + this.knowledge_math + this.knowledge_dp)/5.0; }
  getComprehensiveAbility(){
    // 更明确地把思维/编码/心理分开加权：思维和编码对解题能力贡献更大，心理为稳定性维度
    const thinking = Number(this.thinking || 0);
    const coding = Number(this.coding || 0);
    const mental = Number(this.mental || 0);
    // weights: thinking 55% of ability part, coding 35%, mental 10%
    const abilityPart = thinking * 0.55 + coding * 0.35 + mental * 0.10;
    const knowledge_total = this.getKnowledgeTotal();
    return ABILITY_WEIGHT * abilityPart + KNOWLEDGE_WEIGHT * knowledge_total;
  }
  getMentalIndex(){
    let noise = normal(0,3.0);
    // 使用临时增益系统：基础值 + 临时增益中的 constmental 修正
    const mentalBase = this._base_mental + (this._temp_modifiers.constmental || 0);
    let result = mentalBase - ALPHA1*(this.pressure/100.0)*(1 - this.comfort/100.0) + noise;
    return clamp(result,0,100);
  }
  getPerformanceScore(difficulty,maxScore,knowledge_value){
    let comprehensive = this.getComprehensiveAbility();
    let mental_idx = this.getMentalIndex();
    
    // 知识点门槛机制（与新比赛引擎保持一致）
    const knowledgeRequirement = Math.max(15, difficulty * 0.35);
    let knowledgePenalty = 1.0;
    if(knowledge_value < knowledgeRequirement){
      const knowledgeGap = knowledgeRequirement - knowledge_value;
      knowledgePenalty = Math.exp(-knowledgeGap / 15.0);
      knowledgePenalty = Math.max(0.05, knowledgePenalty);
    }
    
    // 降低知识点直接加成（从2.0降至0.5，与新引擎保持一致）
    let knowledge_bonus = knowledge_value * 0.5;
    let effective_ability = comprehensive + knowledge_bonus;
    let performance_ratio = sigmoid((effective_ability - difficulty)/10.0);
    
    // 应用知识点门槛惩罚（乘性效果）
    performance_ratio = performance_ratio * knowledgePenalty;
    
    let stability_factor = mental_idx/100.0;
    let base_noise = 0.05;
    let sigma_performance = (100 - mental_idx)/200.0 + base_noise;
    let random_factor = normal(0, sigma_performance);
    let final_ratio = performance_ratio * stability_factor * (1 + random_factor);
    final_ratio = clamp(final_ratio,0,1);
    return Math.max(0, final_ratio * maxScore);
  }
  calculateKnowledgeGain(base_gain, facility_bonus, sick_penalty){
    let learning_efficiency = (0.6*(this.thinking/100.0) + 0.4)*(1.0 - this.pressure / FATIGUE_FROM_PRESSURE);
    return Math.floor(base_gain * learning_efficiency * facility_bonus * sick_penalty);
  }
  getKnowledgeByType(type){
    if(type==='数据结构') return this.knowledge_ds;
    if(type==='图论') return this.knowledge_graph;
    if(type==='字符串') return this.knowledge_string;
    if(type==='数学') return this.knowledge_math;
    if(type==='DP' || type==='动态规划') return this.knowledge_dp;
    return 0;
  }
  addKnowledge(type,amount){
    // 安全检查：单次增幅上限100点（防止异常值导致的爆炸性增长）
    const safeAmount = Math.min(Math.max(0, amount), 100);
    
    if(safeAmount !== amount && Math.abs(amount) > 0.01){
      console.warn(`[addKnowledge] 学生${this.name} 知识点增幅异常: type=${type}, 原值=${amount}, 限制后=${safeAmount}`);
    }
    
    if(type==='数据结构') this.knowledge_ds += safeAmount;
    else if(type==='图论') this.knowledge_graph += safeAmount;
    else if(type==='字符串') this.knowledge_string += safeAmount;
    else if(type==='数学') this.knowledge_math += safeAmount;
    else if(type==='DP' || type==='动态规划') this.knowledge_dp += safeAmount;
  }
  // 统一接口：为思维/代码提供受控增幅方法
  // 规则：当目标属性（thinking 或 coding）大于阈值（400）时，对增幅进行衰减。
  // 衰减函数使用简单比例：mult = Math.min(1, 400 / currentValue)
  // 这样 current=400 时 mult=1（无衰减），current越大衰减越明显。保证不会出现负增幅。
  addThinking(amount){
    if(typeof amount !== 'number' || Math.abs(amount) < 1e-9) return;
    const cur = Number(this.thinking || 0);
    let mult = 1.0;
    if(typeof ABILITY_DECAY_THRESHOLD !== 'undefined' && cur > ABILITY_DECAY_THRESHOLD){ mult = Math.min(1.0, ABILITY_DECAY_THRESHOLD / cur); }
    else if(typeof ABILITY_DECAY_THRESHOLD === 'undefined' && cur > 400){ mult = Math.min(1.0, 400.0 / cur); }
    const applied = amount * mult;
    this.thinking = cur + applied;
  }
  addCoding(amount){
    if(typeof amount !== 'number' || Math.abs(amount) < 1e-9) return;
    const cur = Number(this.coding || 0);
    let mult = 1.0;
    if(typeof ABILITY_DECAY_THRESHOLD !== 'undefined' && cur > ABILITY_DECAY_THRESHOLD){ mult = Math.min(1.0, ABILITY_DECAY_THRESHOLD / cur); }
    else if(typeof ABILITY_DECAY_THRESHOLD === 'undefined' && cur > 400){ mult = Math.min(1.0, 400.0 / cur); }
    const applied = amount * mult;
    this.coding = cur + applied;
  }
  /* ---------- Talent 接口 ---------- */
  addTalent(talentName){ this.talents.add(talentName); }
  removeTalent(talentName){ this.talents.delete(talentName); }
  hasTalent(talentName){ return this.talents.has(talentName); }
  // 触发学生的特质（由外部事件/比赛调用）
  // eventName: 字符串标识事件类型；ctx: 可选上下文对象
  // 返回：天赋触发结果数组 [{talent: '天赋名', result: '描述'}]
  triggerTalents(eventName, ctx){
    // 若存在全局 TalentManager，交由其处理；否则简单遍历并尝试调用全局注册的处理器
    try{
      // debug hook (set window.__OI_DEBUG_TALENTS = true to enable)
      try{ if(typeof window !== 'undefined' && window.__OI_DEBUG_TALENTS) console.debug(`[TALENT DEBUG] triggerTalents called for ${this.name} event=${eventName} ctx=`, ctx); }catch(e){}
      if(typeof window !== 'undefined' && window.TalentManager && typeof window.TalentManager.handleStudentEvent === 'function'){
        const results = window.TalentManager.handleStudentEvent(this, eventName, ctx);
        try{ if(typeof window !== 'undefined' && window.__OI_DEBUG_TALENTS) console.debug(`[TALENT DEBUG] TalentManager returned for ${this.name}:`, results); }catch(e){}
        return results || []; // 返回天赋触发结果
      }
      // fallback: 如果没有 TalentManager，则查找 window._talentHandlers（保留兼容）
      if(typeof window !== 'undefined' && window._talentHandlers){
        const results = [];
        for(const t of this.talents){
          const h = window._talentHandlers[t];
          if(typeof h === 'function'){
            try{ 
              const res = h(this, eventName, ctx); 
              try{ if(typeof window !== 'undefined' && window.__OI_DEBUG_TALENTS) console.debug(`[TALENT DEBUG] handler ${t} returned for ${this.name}:`, res); }catch(e){}
              if(res) results.push({talent: t, result: res});
            }catch(e){ console.error('talent handler error', e); }
          }
        }
        try{ if(typeof window !== 'undefined' && window.__OI_DEBUG_TALENTS) console.debug(`[TALENT DEBUG] aggregated results for ${this.name}:`, results); }catch(e){}
        return results;
      }
    }catch(e){ console.error('triggerTalents error', e); }
    return [];
  }
}

// Facilities 类已迁移至 lib/facilities.js

class GameState {
  constructor(){
    this.students=[];
    this.facilities=new Facilities();
    this.budget=100000;
    this.week=1;
    this.seasonMode = 'classic';
    this.annualIntake = 3;
    this.schoolExchange = null;
    this.gradeCoaches = {};
    this.lastIntakeYear = 0;
    this.unlockedTaskLists = ['starter'];
    this.selectedTaskList = 'starter';
    this.weeklyTaskChoices = {};
    this.weeklyTaskWeek = 0;
    this.nationalTeamCompetitions = [];
    this.reputation=50;
    this.temperature=20;
    this.weather="晴";
    this.province_name="";
    this.province_type="";
    this.is_north=false;
    this.difficulty=2;
    this.base_comfort=50;
    this.initial_students=0;
    this.quit_students=0;
    this.had_good_result_recently=false;
    this.weeks_since_entertainment=0;
    this.weeks_since_good_result=0;
    this.noi_rankings=[];
    this.qualification = [ {}, {} ];
    for(let name of COMPETITION_ORDER){ this.qualification[0][name] = new Set(); this.qualification[1][name] = new Set(); }
    this.seasonEndTriggered = false;
    this.completedCompetitions = new Set();
    this.careerCompetitions = [];
    this.achievements = {};
    // 累计消费金额跟踪
    this.totalExpenses = 0;
  // teaching_points 已弃用，保留向后兼容性字段已移除
  }
  getWeatherFactor(){
    let extreme_temp = (this.temperature < EXTREME_COLD_THRESHOLD || this.temperature > EXTREME_HOT_THRESHOLD);
    if(!extreme_temp) return 1.0;
    /* 委托给设施系统：根据电扇/空调等级返回不同的天气压力因子 */
    return this.facilities.getWeatherFactor();
  }
  getComfort(){
    let comfort = this.base_comfort;
    /* 设施舒适度加成（电扇 + 空调） */
    comfort += this.facilities.getComfortBonus();
    let weather_penalty = 0;
    if(this.temperature < EXTREME_COLD_THRESHOLD || this.temperature > EXTREME_HOT_THRESHOLD){
      weather_penalty = this.facilities.getWeatherPenalty();
    }
    return clamp(comfort - weather_penalty, 0, 100);
  }
  get endless(){ return this.seasonMode === 'endless'; }
  get awaitingAnnualIntake(){ return this.endless && this.schoolYear() > this.lastIntakeYear; }
  getRetiringStudents(){
    if(!this.endless) return [];
    const year = this.schoolYear();
    return this.students.filter(student => student.active !== false && year - (student.entryYear ?? 0) >= 2);
  }
  get yearWeeks(){ return getSeasonMode(this.seasonMode).yearWeeks; }
  schoolYear(week = this.week){ return Math.floor((week - 1) / this.yearWeeks); }
  studentGrade(student){ return clampInt(this.schoolYear() - (student.entryYear ?? 0) + 1, 1, 3); }
  trainingMultiplier(student){
    const coach = this.gradeCoaches[this.studentGrade(student)];
    return (student.trainingFactor ?? 1) * (typeof Academy==='undefined'?1:Academy.growth(student))
      * (coach ? (coach.mult ?? GRADE_COACH.trainingMultiplier)*(this.campus?.[4]?1.05:1) : 1);
  }
  qualificationYear(week = this.week){ return this.endless ? this.schoolYear(week) : Math.min(1, this.schoolYear(week)); }
  competitionKey(contest){ return `${this.qualificationYear(contest.week)}_${contest.name}_${contest.week}`; }
  get seasonWeeks(){ return this.noipChallenge ? NOIP_CHALLENGE.week : this.yearWeeks * 2; }
  get seasonGrowth(){ return getSeasonMode(this.seasonMode).growth; }
  getWeekDate(week = this.week){
    return this.seasonMode !== 'classic' ? new Date(CALENDAR_START + (week - 1) * 604800000) : null;
  }
  getWeeklyFinances(week = this.week){
    const active = this.students.filter(s => s && s.active !== false).length;
    const overhead = 410 + 76 * active;
    const weeklyVariation = (week * 73 + (this.province_id || 1) * 17) % 191;
    const maintenance = this.facilities.getMaintenanceCost();
    const hostCost = competitions.some(c => c.week === week) ? 160 + 35 * active : 0;
    const support = this.province_type === '弱省' ? 100 : 0;
    const stipend = 65 + Math.min(active, 24) * 23;
    const difficultyRate = this.difficulty === 1 ? 1.12 : this.difficulty === 3 ? 0.90 : 1;
    const operatingGrant = this.endless ? overhead + 80 : Math.round(overhead * (this.seasonMode === 'calendar' ? 0.78 : 0.44));
    const income = Math.round(operatingGrant * difficultyRate + stipend + support + weeklyVariation);
    const baseExpense = Math.round((overhead + maintenance + hostCost + 0.4 * (190 - weeklyVariation)) * COST_MULTIPLIER);
    const salary = Math.round(GRADE_COACH.weeklySalary * COST_MULTIPLIER);
    const payroll = Object.values(this.gradeCoaches).reduce((sum,c)=>sum+Math.round((c.salary??GRADE_COACH.weeklySalary)*COST_MULTIPLIER),0);
    const expense = baseExpense + payroll;
    return { income, stipend: Math.round(stipend * difficultyRate), expense, baseExpense, salary, payroll, net: income - expense };
  }
  getDifficultyModifier(){ if(this.difficulty===1) return 0.94; if(this.difficulty===3) return 1.14; return 1.035; }
  getNextCompetition(){
    const next = competitions.find(c => c.week > this.week);
    if(!next) return "无";
    const date = this.getWeekDate(next.week);
    const label = date ? ` · ${date.getUTCMonth() + 1}月${date.getUTCDate()}日当周` : '';
    return `${next.name}${next.days > 1 ? ' · 两天' : ''} (还有${next.week - this.week}周)${label}`;
  }
  updateWeather(){
    // 使用独立的 climate.js 模块获取当前天气
    // 周数→季节映射保持不变（9月开学=第1周，每学年16周，共32周）
    try{
      const provinceName = this.province_name || '';
      // 规范化省份名：去除"省/市/自治区/特别行政区"后缀
      let name = String(provinceName).replace(/(省|市|自治区|特别行政区)/g, '').trim();

      const date = this.getWeekDate();
      const month = date?.getUTCMonth() + 1;
      const season = date && (month <= 2 || month === 12 ? 'winter' : month <= 5 ? 'spring' : month <= 8 ? 'summer' : 'autumn');
      const result = determineWeather(this.province_climate || name, this.week, undefined, season || undefined);
      this.temperature = result.temperature;
      this.weather = result.weather;
      this.season = result.season;
    }catch(e){
      // fallback: 使用旧版简化模型
      const weekInYear = ((this.week - 1) % 16) + 1;
      if(weekInYear >= 1 && weekInYear <= 4){
        if(this.is_north) this.temperature = uniform(5,20);
        else this.temperature = uniform(15,28);
        this.season = 'autumn';
      } else if(weekInYear >= 5 && weekInYear <= 8){
        if(this.is_north) this.temperature = uniform(-10,5);
        else this.temperature = uniform(5,15);
        this.season = 'winter';
      } else if(weekInYear >= 9 && weekInYear <= 12){
        if(this.is_north) this.temperature = uniform(8,22);
        else this.temperature = uniform(18,28);
        this.season = 'spring';
      } else {
        if(this.is_north) this.temperature = uniform(20,32);
        else this.temperature = uniform(25,35);
        this.season = 'summer';
      }
      let roll = getRandom();
      if(roll < 0.65) this.weather="晴";
      else if(roll < 0.80) this.weather="阴";
      else if(roll < 0.93) this.weather="雨";
      else this.weather="雪";
    }
  }
  getFutureExpense(){
    return Array.from({length: 4}, (_, i) => this.getWeeklyFinances(this.week + i).expense)
      .reduce((sum, expense) => sum + expense, 0);
  }
  settleWeek(){
    const { income, baseExpense } = this.getWeeklyFinances();
    let expense = baseExpense;
    const departedCoaches = [];
    for(const grade of Object.keys(this.gradeCoaches)){
      const salary=Math.round((this.gradeCoaches[grade].salary??GRADE_COACH.weeklySalary)*COST_MULTIPLIER);
      if(this.budget + income >= expense + salary){
        expense += salary;
      } else {
        delete this.gradeCoaches[grade];
        departedCoaches.push(Number(grade));
      }
    }
    this.budget = Math.max(0, this.budget + income - expense);
    this.totalExpenses = (this.totalExpenses || 0) + expense;
    return { income, expense, departedCoaches };
  }
  getExpenseMultiplier(){ try{ const activeCount = Array.isArray(this.students) ? this.students.filter(s => s && s.active !== false).length : 0; return Math.max(0, activeCount * 0.3); }catch(e){ return 1.0; } }
  getWeatherDescription(){
    try{
      let desc = this.weather;
      if(this.weather==="雪") desc += " ❄️";
      else if(this.weather==="雨") desc += " 🌧️";
      else if(this.weather==="晴") desc += " ☀️";
      else desc += " ☁️";
      if(typeof this.temperature === 'number'){
        if(this.temperature < 0) desc += " (寒)";
        else if(this.temperature < 10) desc += " (寒冷)";
        else if(this.temperature < 20) desc += " (凉爽)";
        else if(this.temperature < 30) desc += " (温暖)";
        else desc += " (炎热)";
      }
      return desc;
    }catch(e){ return `${this.weather || '晴'} ${this.temperature || 0}\u00b0C`; }
  }
  
  // 记录消费并更新累计金额
  recordExpense(amount, description = '') {
    // 应用全局经费消耗增幅
    const costMult = (typeof COST_MULTIPLIER !== 'undefined' ? COST_MULTIPLIER : 1.0);
    const expense = Math.max(0, amount * costMult);
    this.budget = Math.max(0, this.budget - expense);
    this.totalExpenses = (this.totalExpenses || 0) + expense;
    
    // 可选：记录消费日志（但不重复推送事件）
    // if (description && typeof window !== 'undefined' && window.pushEvent) {
    //   try {
    //     window.pushEvent({
    //       name: '消费记录',
    //       description: `${description}: -¥${expense}`,
    //       week: this.week
    //     });
    //   } catch(e) {
    //     console.error('Failed to log expense:', e);
    //   }
    // }
    
    return expense;
  }
}

/* 两学年的常规比赛，以及国家集训队的追加比赛 */
function getRegionalScoreReference(province, provinceType, contest){
  const column = contest === 'CSP-S2' ? 0 : 1;
  return PROVINCE_SCORE_REFERENCES[province]?.[column]
    ?? (COMPETITION_BASE_CUTOFF[contest][provinceType] ?? 0.35) * 400;
}

function getSchoolContestScale(paper = {}){
  const profileScale = paper.profile === 'uniformly-hard' ? 0.76 : paper.profile === 'steep' ? 0.89 : 1;
  return profileScale * clamp(1 - 0.60 * ((paper.difficultyMultiplier ?? 1) - 1), 0.90, 1.10);
}

function getInvitationalEntry(state, contest){
  const source = ['WC', 'THUPC'].includes(contest.name) ? 'CSP-S2' : 'NOIP';
  const record = state.careerCompetitions.findLast(result => result.name === source &&
    result.week < contest.week && state.schoolYear(result.week) === state.schoolYear(contest.week));
  const provinceType = state.province_type || '普通省';
  const reference = getRegionalScoreReference(state.province_name, provinceType, source);
  // 以分省历史成绩为锚点，模拟推荐名额对应的高分段。
  const line = Math.round((reference + (source === 'CSP-S2' ? 55 : 35)) * (record?.cutoffScale ?? 1));
  const scores = new Map((record?.entries || []).filter(entry => Number.isFinite(entry.score) && entry.eligible !== false)
    .map(entry => [entry.name, entry.score]));
  return {source, line, scores};
}

function getStartingBudget(base, difficulty, students){
  const rate = difficulty === 1 ? EASY_MODE_BUDGET_MULTIPLIER : difficulty === 3 ? HARD_MODE_BUDGET_MULTIPLIER : 1;
  return Math.round((base * 0.34 + 24000 + Math.min(10, Math.max(3, students)) * 3200) * rate);
}

function getSeasonMode(mode){
  return Object.hasOwn(SEASON_MODES, mode) ? SEASON_MODES[mode] : SEASON_MODES.classic;
}

function buildSeasonSchedule(mode, additional = [], noipChallenge = false, week = 1){
  if(noipChallenge){
    return [{ ...COMPETITION_SCHEDULE.find(contest => contest.name === 'NOIP'), week: NOIP_CHALLENGE.week }];
  }
  const { yearWeeks } = getSeasonMode(mode);
  const currentYear = Math.floor((week - 1) / yearWeeks);
  const years = mode === 'endless' ? [currentYear, currentYear + 1] : [0, 1];
  const regular = years.flatMap(year => COMPETITION_SCHEDULE.filter(contest => !contest.nationalTeam).map(contest => {
    const localWeek = mode !== 'classic' ? CALENDAR_CONTEST_WEEKS[contest.name]
      : 1 + Math.round((contest.week - 1) * (yearWeeks - 1) / (ORIGINAL_SEASON_WEEKS - 1));
    return { ...contest, week: year * yearWeeks + localWeek };
  }));
  const firstCTT = additional.find(contest => contest.name === 'CTT-day1-2');
  // 接受邀请后，从当届 NOI 转入国家集训队赛历。
  const schoolSchedule = firstCTT && mode !== 'endless' ? regular.filter(contest => contest.week <= firstCTT.week - 2) : regular;
  return schoolSchedule.concat(additional).sort((a, b) => a.week - b.week);
}

function buildNationalTeamSchedule(noiWeek){
  return [
    {week: noiWeek + 2, name:'CTT-day1-2', difficulty:500, maxScore:600, numProblems:6, days:2, nationalTeam:true},
    {week: noiWeek + 3, name:'CTT-day3-4', difficulty:500, maxScore:600, numProblems:6, days:2, nationalTeam:true},
    {week: noiWeek + 4, name:'CTS', difficulty:520, maxScore:800, numProblems:8, days:2, nationalTeam:true}
  ];
}

function buildIOICompetition(week){
  return {week, name:'IOI', difficulty:550, maxScore:600, numProblems:6, days:2, nationalTeam:true, subtasksPerProblem:15};
}

const competitions = buildSeasonSchedule('classic');
function syncSeasonSchedule(state){
  const schedule = buildSeasonSchedule(state.seasonMode, state.nationalTeamCompetitions, state.noipChallenge, state.week);
  competitions.splice(0, competitions.length, ...schedule);
}

window.Student = Student;
window.Facilities = Facilities;
window.GameState = GameState;
window.competitions = competitions;
