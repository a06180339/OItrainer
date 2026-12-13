/* 比赛模拟引擎。每轮推进 10 分钟，跨天比赛只开放当天的题目。 */
(function(global){
  'use strict';

  // 比赛时长配置（分钟）
  const CONTEST_DURATION = {
    'CSP-S1': 120,
    'CSP-S2': 240,
    'NOIP': 270,
    '省选': 270,
    'NOI': 300
  };

  const TICK_INTERVAL = 10; // 每个tick代表10分钟

  /* ========== 公式工具函数（参数来自 constants.js） ========== */

  /**
   * Sigmoid 概率函数：将能力差距映射为 [0, 1] 区间的通过概率
   * @param {number} gap - 能力与难度的差值（正=能力高于难度）
   * @param {number} scale - 尺度参数（默认 SIGMOID_SCALE = 12.0）
   * @returns {number} 通过概率
   */
  function sigmoidProbability(gap, scale) {
    scale = (typeof scale === 'number') ? scale : (typeof SIGMOID_SCALE !== 'undefined' ? SIGMOID_SCALE : 12.0);
    return 1.0 / (1.0 + Math.exp(-gap / scale));
  }

  /**
   * 心理稳定性调节：心理指数越高，发挥越稳定
   * @param {number} mental - 心理指数 (0-100)
   * @param {number} base - 基础稳定性
   * @param {number} range - 心理影响幅度
   * @returns {number} 稳定性系数
   */
  function mentalStability(mental, base, range) {
    base = (typeof base === 'number') ? base : (typeof THINKING_STABILITY_BASE !== 'undefined' ? THINKING_STABILITY_BASE : 0.75);
    range = (typeof range === 'number') ? range : (typeof THINKING_STABILITY_RANGE !== 'undefined' ? THINKING_STABILITY_RANGE : 0.25);
    return base + range * (mental / 100.0);
  }

  /**
   * 知识点门槛惩罚：知识不足时指数衰减通过率
   * @param {number} knowledge - 学生的相关知识值
   * @param {number} requirement - 题目所需知识值
   * @returns {number} 惩罚系数 (0.05 ~ 1.0)
   */
  function knowledgePenalty(knowledge, requirement) {
    if (knowledge >= requirement) return 1.0;
    const decay = typeof KNOWLEDGE_PENALTY_DECAY !== 'undefined' ? KNOWLEDGE_PENALTY_DECAY : 15.0;
    const min = typeof KNOWLEDGE_PENALTY_MIN !== 'undefined' ? KNOWLEDGE_PENALTY_MIN : 0.05;
    const gap = requirement - knowledge;
    const penalty = Math.exp(-gap / decay);
    return Math.max(min, penalty);
  }

  /**
   * 子任务难度比值曲线：根据进度计算难度比例（指数递增）
   * @param {number} progress - 档位进度 (0~1)
   * @returns {number} 难度比例
   */
  function subtaskDifficultyRatio(progress) {
    const base = typeof SUBTASK_DIFFICULTY_BASE_RATIO !== 'undefined' ? SUBTASK_DIFFICULTY_BASE_RATIO : 0.35;
    const range = typeof SUBTASK_DIFFICULTY_RANGE_RATIO !== 'undefined' ? SUBTASK_DIFFICULTY_RANGE_RATIO : 0.65;
    const exponent = typeof SUBTASK_DIFFICULTY_EXPONENT !== 'undefined' ? SUBTASK_DIFFICULTY_EXPONENT : 1.8;
    return base + range * Math.pow(progress, exponent);
  }

  /**
   * 难度压制检测：题目是否远超学生能力
   * @param {number} problemDifficulty - 题目难度
   * @param {number} effectiveAbility - 学生有效能力
   * @returns {boolean}
   */
  function isDifficultySuppressed(problemDifficulty, effectiveAbility) {
    const ratio = typeof DIFFICULTY_SUPPRESSION_RATIO !== 'undefined' ? DIFFICULTY_SUPPRESSION_RATIO : 2.0;
    return problemDifficulty > ratio * effectiveAbility;
  }

  /**
   * 夹紧概率值到安全范围
   * @param {number} prob - 原始概率
   * @returns {number} 夹紧后的概率
   */
  function clampProbability(prob) {
    const floor = typeof PROBABILITY_FLOOR !== 'undefined' ? PROBABILITY_FLOOR : 0.03;
    const ceil = typeof PROBABILITY_CEIL !== 'undefined' ? PROBABILITY_CEIL : 0.98;
    return Math.max(floor, Math.min(ceil, prob));
  }

  /**
   * 计算思考时间驱动的降级因子
   * @param {number} thinkingTime - 已思考时间（分钟）
   * @returns {number} 降级因子 (0~0.8)
   */
  function thinkingTimeDowngradeFactor(thinkingTime) {
    const start = typeof PARTIAL_THINK_START !== 'undefined' ? PARTIAL_THINK_START : 20;
    const divisor = typeof PARTIAL_TIME_DIVISOR !== 'undefined' ? PARTIAL_TIME_DIVISOR : 40;
    const maxFactor = typeof PARTIAL_TIME_FACTOR_MAX !== 'undefined' ? PARTIAL_TIME_FACTOR_MAX : 0.8;
    if (thinkingTime < start) return 0;
    return Math.min(maxFactor, (thinkingTime - start) / divisor);
  }

  /* ========== 部分分（Subtask）生成 ========== */
  /**
   * 为一道题生成部分分档位
   * @param {number} totalScore - 题目总分（通常100）
   * @param {number} problemDifficulty - 题目难度值
   * @returns {Array} subtasks - [{score, difficulty}]
   */
  /**
   * 生成题目的部分分档位
   * @param {number} totalScore
   * @param {number} problemDifficulty
   * @param {number|null} thinkingBase
   * @param {number|null} codingBase
   * @param {Object} options - 可选项 {forceSingle: boolean, numSubtasks: number}
   */
  function generateSubtasks(totalScore, problemDifficulty, thinkingBase=null, codingBase=null, options={}){
    const forceSingle = options && options.forceSingle;
    // 支持指定subtask数量（例如IOI的15个测试点）
    const specifiedNum = options && options.numSubtasks;
    const requestedCount = forceSingle ? 1 : specifiedNum || uniformInt(SUBTASK_COUNT_MIN, SUBTASK_COUNT_MAX);
    const numSubtasks = Math.min(requestedCount, totalScore);
    const testWeights = Array.from({length: numSubtasks}, () => uniformInt(6, 14));
    const weightTotal = testWeights.reduce((sum, weight) => sum + weight, 0);
    const subtasks = [];
    let completedWeight = 0;
    
    for(let i = 1; i <= numSubtasks; i++){
      let score, difficulty;
      completedWeight += testWeights[i - 1];

      if(numSubtasks === 1){
        // 强制单档：只有满分档
        score = totalScore;
        difficulty = problemDifficulty;
      } else if(i === numSubtasks){
        // 最后一档：满分，难度=题目难度
        score = totalScore;
        difficulty = problemDifficulty;
      } else {
        // 每组测试点至少一分，剩余分值按各组权重分配。
        score = i + Math.floor((totalScore - numSubtasks) * completedWeight / weightTotal);
        // 难度递增：使用指数曲线分布，确保各档难度差距足够大
        // 第1档约为题目难度的35%，之后呈指数递增到100%
        const progress = i / numSubtasks; // 0到1之间的进度
        const difficultyRatio = subtaskDifficultyRatio(progress);
        difficulty = Math.floor(problemDifficulty * difficultyRatio);
      }

      const bruteForce = numSubtasks > 1 && i <= 2;

      // 生成思维/代码专用难度：优先基于每题的 thinkingBase/codingBase（若提供），否则基于基础 difficulty 再加 bonus
      // 不对思维/代码难度进行上限限制，允许超过 100，以适应高难度比赛
      let thinkingDifficultyBase = typeof thinkingBase === 'number' ? thinkingBase : problemDifficulty;
      let codingDifficultyBase = typeof codingBase === 'number' ? codingBase : problemDifficulty;
      
      // 对于多档题目，前面的档位应该降低难度（使用档位进度调整）
      if(numSubtasks > 1 && i < numSubtasks){
        const progress = i / numSubtasks;
        const difficultyScale = subtaskDifficultyRatio(progress);
        thinkingDifficultyBase = Math.floor(thinkingDifficultyBase * difficultyScale);
        codingDifficultyBase = Math.floor(codingDifficultyBase * difficultyScale);
      }
      
      // 应用难度加成
      let thinkingDifficulty = thinkingDifficultyBase * (1.0 + (typeof THINKING_DIFFICULTY_BONUS === 'number' ? THINKING_DIFFICULTY_BONUS : 0.0));
      let codingDifficulty = codingDifficultyBase * (1.0 + (typeof CODING_DIFFICULTY_BONUS === 'number' ? CODING_DIFFICULTY_BONUS : 0.0));
      
      // 确保难度不为0（最小值为1）
      thinkingDifficulty = Math.max(1, Math.floor(thinkingDifficulty));
      codingDifficulty = Math.max(1, Math.floor(codingDifficulty));

      subtasks.push({ score, difficulty, thinkingDifficulty, codingDifficulty, bruteForce });
    }
    
    return subtasks;
  }

  /* ========== 学生比赛状态 ========== */
  const strategies = {balanced:'自由发挥', partial:'稳健保分', rotate:'卡题就换', review:'留时检查',
    order:'顺序开题', specialty:'优势优先', sprint:'冲击正解', bet:'专攻一题'};
  function preferences(s){
    const weights = {balanced:20, partial:12, rotate:10, review:10, order:10, specialty:12, sprint:10, bet:4};
    if(s.hasTalent?.('稳扎稳打')) weights.order += 20;
    if(s.hasTalent?.('激进')) weights.sprint += 22;
    if(s.pressure > 50) weights.partial += 15;
    weights[s.speedFactor > 1 ? 'rotate' : 'review'] += 9;
    weights[s.thinking > s.coding ? 'sprint' : 'specialty'] += 8;
    const total = Object.values(weights).reduce((a,b)=>a+b);
    return Object.entries(weights).map(([id,w])=>({id, label:strategies[id], chance:w/total}));
  }
  function chooseStrategy(s){
    let roll = getRandom();
    return preferences(s).find(p=>(roll -= p.chance) < 0)?.id || 'balanced';
  }
  window.ContestStrategies = {strategies, preferences};

  class StudentContestState {
    constructor(student, problems, strategy){
      this.student = student;
      this.strategy = strategy || 'balanced';
      this.day = 0;
      this.actionCredit = 0;
      this.reviewed = new Set();
      this.highlights = [];
      this.problems = problems.map(p => ({
        id: p.id,
        day: p.day || 1,
        attempts: 0,
        bruteAttempts: 0,
        tags: p.tags,
        subtasks: p.subtasks,
        currentSubtask: 0, // 当前尝试的档位索引
        maxScore: 0, // 该题已获得的最高分
        solved: false, // 是否已AC（获得满分）
        attemptedSubtasks: new Set() // 已尝试过的子任务索引集合
      }));
      this.currentTarget = null; // 当前目标题目id
      this.totalScore = 0;
      this.thinkingTime = 0; // 当前题目已思考时间（分钟）
      this.recentlySkippedProblems = new Set(); // 最近跳过的题目ID集合，暂时不做
    }

    // 获取题目状态
    getProblem(id){
      return this.problems.find(p => p.id === id);
    }

    // 更新题目得分
    updateScore(problemId, newScore){
      const prob = this.getProblem(problemId);
      if(!prob) return;
      
      if(newScore > prob.maxScore){
        this.totalScore += (newScore - prob.maxScore);
        prob.maxScore = newScore;
        
        // 检查是否AC
        const lastSubtask = prob.subtasks[prob.subtasks.length - 1];
        if(newScore >= lastSubtask.score){
          prob.solved = true;
        }
      }
    }

    // 获取未完成的题目列表
    // 优先返回未跳过的题目，如果所有未完成题目都被跳过了，则清空跳过列表
    getUnsolvedProblems(){
      const unsolved = this.problems.filter(p => !p.solved && p.day === this.day);
      
      // 如果没有未完成的题目，直接返回
      if(unsolved.length === 0) return [];
      
      // 过滤掉最近跳过的题目
      const notSkipped = unsolved.filter(p => !this.recentlySkippedProblems.has(p.id));
      
      // 如果有未跳过的题目，返回它们
      if(notSkipped.length > 0) return notSkipped;
      
      // 如果所有未完成的题目都被跳过了，清空跳过列表，允许重新选择
      this.recentlySkippedProblems.clear();
      return unsolved;
    }
  }

  /* ========== 比赛模拟器 ========== */
  class ContestSimulator {
    constructor(contestConfig, students, game){
      this.config = contestConfig; // {name, duration, problems:[{id,tags,difficulty,maxScore}]}
      this.game = game;
      this.students = students.map(s => new StudentContestState(
        s, contestConfig.problems, contestConfig.originalDef?.writtenQuestions || s.isInternational ? null : chooseStrategy(s)
      ));
      this.currentTick = 0;
      this.maxTicks = Math.floor(contestConfig.duration / TICK_INTERVAL);
      this.ticksPerDay = Math.floor((contestConfig.minutesPerDay || contestConfig.duration) / TICK_INTERVAL);
      this.isRunning = false;
      this.tickCallbacks = []; // GUI更新回调
      this.finishCallbacks = [];
      this.logs = []; // 比赛日志：记录技能发动、重要事件等
      this.logCallbacks = []; // 日志回调（用于实时显示）
    }

    // 添加日志条目
    addLog(message, type = 'info', studentName = null){
      const log = {
        tick: this.currentTick,
        ...this.getClock(this.currentTick, type !== 'review'),
        message: message,
        type: type, // 'info', 'talent', 'solve', 'select', 'skip'
        studentName: studentName,
        timestamp: Date.now()
      };
      this.logs.push(log);
      
      // 触发日志回调
      for(let cb of this.logCallbacks){
        try{
          cb(log);
        }catch(e){
          console.error('Log callback error:', e);
        }
      }
    }

    // 注册日志回调
    onLog(callback){
      this.logCallbacks.push(callback);
    }

    // 注册tick回调（用于GUI更新）
    onTick(callback){
      this.tickCallbacks.push(callback);
    }

    // 注册完成回调
    onFinish(callback){
      this.finishCallbacks.push(callback);
    }

    // 开始模拟
    start(){
      this.isRunning = true;
      // initialize per-contest constmental for each student (copy of base mental)
      for(let st of this.students){
        const s = st.student;
        try{
          s._talent_state = s._talent_state || {};
          s._talent_state.constmental = typeof s.getMentalIndex === 'function' ? s.getMentalIndex() : Number(s.mental ?? 50);
        }catch(e){ /* ignore */ }
      }

      // 触发比赛开始事件（供天赋使用）
      for(let st of this.students){
        const s = st.student;
        if(typeof s.triggerTalents === 'function'){
          try{ 
            // expose current tick and totalTicks to talent handlers via state
            // attach tick info to the actual state object so prototype methods remain available
            Object.assign(st, { tick: this.currentTick, totalTicks: this.maxTicks });
            const results = s.triggerTalents('contest_start', { contestName: this.config.name, state: st }) || [];
            if(results && results.length){
              for(const r of results){ if(r.result) this.addLog(r.result, 'talent', s.name); }
            }
          }catch(e){ console.error('triggerTalents contest_start', e); }
        }
      }
      this.runTick();
    }

    getClock(tick = this.currentTick, completedSlice = false){
      const day = Math.min(this.config.days || 1, 1 + Math.floor(tick / this.ticksPerDay));
      const minutes = (tick - (day - 1) * this.ticksPerDay + Number(completedSlice)) * TICK_INTERVAL;
      return {day, time: Math.min(this.ticksPerDay * TICK_INTERVAL, minutes)};
    }

    pause(){
      this.isRunning = false;
      clearTimeout(this.timer);
    }

    resume(){
      if(this.isRunning || this._finished) return;
      this.isRunning = true;
      this.timer = setTimeout(() => this.runTick(), 1000);
    }

    advanceTicks(count = 1){
      if(this._finished) return;
      const until = Math.min(this.currentTick + count, this.maxTicks);
      while(this.currentTick < until){
        for(const state of this.students){
          if(this.config.originalDef.writtenQuestions){
            this.simulateStudentTick(state);
            continue;
          }
          if(this.currentTick % this.ticksPerDay === 0) state.actionCredit = 0.1;
          state.actionCredit += (state.student.speedFactor ?? 1)*(state.student.profile?.titles.includes('AK 机器')?1.05:1);
          while(state.actionCredit >= 1){
            state.actionCredit -= 1;
            this.simulateStudentTick(state);
          }
        }
        this.currentTick++;
      }
      for(const callback of this.tickCallbacks){
        try{
          callback(this.currentTick, this.maxTicks, this.students);
        }catch(error){
          console.error('比赛界面更新失败', error);
        }
      }
      if(this.currentTick >= this.maxTicks) this.finish();
    }

    runTick(){
      if(!this.isRunning) return;
      this.advanceTicks();
      if(this.isRunning) this.timer = setTimeout(() => this.runTick(), 1000);
    }

    addHighlight(state, message, type){
      if(state.highlights.length < 80){
        state.highlights.push({ ...this.getClock(this.currentTick, true), message, type });
      }
      this.addLog(`${state.student.name} ${message}`, type, state.student.name);
    }

    markWrittenTest(state){
      const student = state.student;
      const mental = student._talent_state?.constmental ?? student.mental;
      const ability = (student.thinking * 0.53 + student.coding * 0.30 + mental * 0.17)
        * (student.performanceFactor ?? 1) * (0.8 + 0.2 * (student.speedFactor ?? 1));
      for(const problem of this.config.problems){
        const passChance = 0.12 + 0.86 * sigmoidProbability(ability - problem.writtenDifficulty, 13);
        let correct = 0;
        for(let i = 0; i < problem.writtenQuestions; i++){
          if(getRandom() < passChance) correct++;
        }
        state.updateScore(problem.id, correct * problem.maxScore / problem.writtenQuestions);
      }
    }

    // 模拟单个学生的一个时间片
    simulateStudentTick(state){
      if(this.config.originalDef.writtenQuestions){
        if(this.currentTick === this.maxTicks - 1) this.markWrittenTest(state);
        return;
      }
      const s = state.student;
      const {day, time} = this.getClock();
      if(state.day !== day){
        state.day = day;
        state.currentTarget = null;
        state.thinkingTime = 0;
        state.recentlySkippedProblems.clear();
        const paper = state.problems.filter(p => p.day === day);
        state.readingTicks = Math.max(1, Math.ceil(paper.length / 3));
        this.addHighlight(state, `先浏览 ${paper.length} 道题 · ${strategies[state.strategy]}`, "read");
      }
      if(state.readingTicks > 0){
        state.readingTicks--;
        return;
      }

      const remainingTicks = this.ticksPerDay - time / TICK_INTERVAL;
      const currentPaper = state.problems.filter(p => p.day === day);
      if(state.strategy === 'review' && remainingTicks <= 3){
        const toReview = currentPaper.filter(p => p.maxScore > 0 && !state.reviewed.has(p.id))
          .sort((a, b) => b.maxScore - a.maxScore)[0];
        if(toReview){
          state.reviewed.add(toReview.id);
          this.addHighlight(state, `复查 T${toReview.id + 1} 的边界和样例`, 'review');
          return;
        }
      }

      // 给尚未拿分的题留时间写暴力。已经试过再按选手自己的顺序往下做。
      const unchecked = currentPaper.filter(p => p.maxScore === 0 && p.bruteAttempts === 0 && p.subtasks[0].bruteForce);
      const sweep = unchecked.length > 0 && (state.strategy === 'partial' || remainingTicks <= unchecked.length * 2 + 2);
      if(sweep && !unchecked.some(p => p.id === state.currentTarget)){
        state.currentTarget = unchecked[0].id;
        state.thinkingTime = 0;
      }

      // 1. 选题阶段 - 强制选题，不允许停留在"未选题"状态
      const needsNewTarget = state.currentTarget === null || 
                             state.getProblem(state.currentTarget)?.solved;
      
      if(needsNewTarget){
        const selected = this.selectProblem(state, s);
        if(selected === null){
          // 所有题目都已完成，学生本轮无操作
          return;
        }
        state.currentTarget = selected;
        state.thinkingTime = 0;
        
        // 添加选题日志
        this.addLog(`${s.name} 开始做 T${selected + 1}`, 'select', s.name);
        
        // 触发选题事件（供天赋系统使用）
        if(typeof s.triggerTalents === 'function'){
            // ensure state has current tick info while preserving its prototype methods
            Object.assign(state, { tick: this.currentTick, totalTicks: this.maxTicks });
            const talentResults = s.triggerTalents('contest_select_problem', {
            contestName: this.config.name,
            problemId: selected,
            state: state
          });
          // 将天赋触发结果记录到日志
          if(talentResults && talentResults.length > 0){
            for(let tr of talentResults){
              if(tr.result){
                this.addLog(tr.result, 'talent', s.name);
              }
            }
          }
        }
      }

      const prob = state.getProblem(state.currentTarget);
      if(!prob) {
        // 异常情况：题目不存在，强制重新选题
        state.currentTarget = null;
        return;
      }
      
      // 如果当前题目已经AC，清除目标并继续下一轮
      if(prob.solved){
        state.currentTarget = null;
        state.thinkingTime = 0;
        return;
      }

      state.thinkingTime += TICK_INTERVAL;

      // 触发思考事件
      if(typeof s.triggerTalents === 'function'){
        // ensure state has current tick info while preserving its prototype methods
        Object.assign(state, { tick: this.currentTick, totalTicks: this.maxTicks });
        const talentResults = s.triggerTalents('contest_thinking', {
          contestName: this.config.name,
          problemId: state.currentTarget,
          thinkingTime: state.thinkingTime,
          state: state
        });
        // 记录天赋触发并处理特殊 action（如卡卡就过了 -> auto_pass_problem）
        let talentAutoPassed = false;
        if(talentResults && talentResults.length > 0){
          for(let tr of talentResults){
            if(!tr || !tr.result) continue;
            const out = tr.result;
            // 如果返回对象并包含 action 字段，处理已知动作
            if(typeof out === 'object' && out.action === 'auto_pass_problem'){
              // 直接通过当前题的最后一档
              const lastSub = prob.subtasks[prob.subtasks.length - 1];
              if(lastSub){
                state.updateScore(state.currentTarget, lastSub.score);
                prob.currentSubtask = prob.subtasks.length;
                prob.solved = true;
                this.addLog(out.message || '卡卡就过了：直接通过此题', 'talent', s.name);
                talentAutoPassed = true;
              }
            } else {
              // 其它返回值，记录日志（字符串或对象的 message）
              if(typeof out === 'string') this.addLog(out, 'talent', s.name);
              else if(typeof out === 'object' && out.message) this.addLog(out.message, 'talent', s.name);
            }
          }
        }
        // 如果天赋已直接通过本题，则跳过后续尝试
        if(talentAutoPassed) return;
      }

      const full = prob.subtasks.at(-1);
      const knowledge = this.getKnowledgeForProblem(s, prob);
      const confident = Number(s.thinking ?? 50) + knowledge * KNOWLEDGE_BONUS_TO_THINKING >= full.thinkingDifficulty
        && Number(s.coding ?? 50) + knowledge * KNOWLEDGE_BONUS_TO_CODING >= full.codingDifficulty * 0.9;
      const shouldBruteForce = prob.subtasks[0].bruteForce && prob.maxScore === 0 && prob.bruteAttempts < 2 && (
        sweep || state.strategy === 'partial' || !confident || prob.attempts >= 2
      );
      let subtaskIdxToTry = this.selectBestSubtask(s, prob, state.thinkingTime);
      if(shouldBruteForce){
        subtaskIdxToTry = prob.bruteAttempts === 0 && remainingTicks > 1 ? 1 : 0;
      } else if(['sprint','bet'].includes(state.strategy) || (s.hasTalent?.('激进') && state.strategy === 'balanced')){
        subtaskIdxToTry = prob.subtasks.length - 1;
      }

      // 如果 selectBestSubtask 返回 null，说明没有可用档位，强制跳题
      if(subtaskIdxToTry === null){
        this.addLog(`${s.name} 没有可尝试的档位，放弃 T${state.currentTarget + 1}`, 'skip', s.name);
        state.currentTarget = null;
        state.thinkingTime = 0;
        return;
      }
      
      const subtask = prob.subtasks[subtaskIdxToTry];
      // 正解通常要先想和写，暴力解和小部分分可以更快提交。
      if(!shouldBruteForce && subtask === full && remainingTicks > 1 && state.thinkingTime === TICK_INTERVAL){
        this.addLog(`${s.name} 正在实现 T${prob.id + 1} 的正解`, 'info', s.name);
        return;
      }

      prob.attempts++;
      if(shouldBruteForce) prob.bruteAttempts++;

      // Ad-hoc 大师 已在 talent handler 中可能直接调用 updateScore，检查是否已改变
      const beforeMax = prob.maxScore;
      const success = this.attemptSubtask(s, prob, subtask);

      // 如果学生为激进且成功通过最后一档，设置 currentSubtask 为最后档之后（标记为已尝试）

      if(success){
        // 成功通过该档位
        state.updateScore(state.currentTarget, subtask.score);
        
        // 不再标记已尝试，因为允许反复尝试
        // 但通过后可以尝试更高档位或继续当前档位（由 selectBestSubtask 决定）
        
        // 如果题目已AC，标记为完成
        if(prob.solved){
          prob.currentSubtask = prob.subtasks.length;
        }
        
        // 添加通过部分分日志
        const isAC = prob.solved;
        if(isAC){
          this.addHighlight(state, `AC 了 T${prob.id + 1}，拿到 ${subtask.score} 分`, 'solve');
        } else if(shouldBruteForce){
          this.addHighlight(state, `用暴力解拿到 T${prob.id + 1} 的 ${subtask.score} 分`, 'partial');
        } else if(subtask.score > beforeMax){
          this.addLog(`${s.name} 通过了 T${prob.id + 1} 的第 ${subtaskIdxToTry + 1} 档，得分：${subtask.score}`, 'info', s.name);
        }
        
        // 触发通过档位事件
        if(typeof s.triggerTalents === 'function'){
          Object.assign(state, { tick: this.currentTick, totalTicks: this.maxTicks });
          // 最小化：将当前题目的主知识点映射为 knowledge_* 键，供天赋（如 知识熔炉）读取
          let knowledgeType = null;
          try{
            const solvedProb = prob; // prob 是当前题目的状态对象，包含 tags
            const tags = Array.isArray(solvedProb && solvedProb.tags) ? solvedProb.tags : [];
            if(tags.includes('数据结构')) knowledgeType = 'knowledge_ds';
            else if(tags.includes('图论')) knowledgeType = 'knowledge_graph';
            else if(tags.includes('字符串')) knowledgeType = 'knowledge_string';
            else if(tags.includes('数学')) knowledgeType = 'knowledge_math';
            else if(tags.includes('DP')) knowledgeType = 'knowledge_dp';
          }catch(e){ knowledgeType = null; }

          const talentResults = s.triggerTalents('contest_pass_subtask', {
            contestName: this.config.name,
            problemId: state.currentTarget,
            subtaskIdx: subtaskIdxToTry,
            score: subtask.score,
            state: state,
            knowledgeType: knowledgeType
          });
          // 记录天赋触发
          if(talentResults && talentResults.length > 0){
            for(let tr of talentResults){
              if(tr.result){
                this.addLog(tr.result, 'talent', s.name);
              }
            }
          }
        }

        // 如果AC了，触发过题事件
        if(prob.solved && typeof s.triggerTalents === 'function'){
          Object.assign(state, { tick: this.currentTick, totalTicks: this.maxTicks });
          const talentResults = s.triggerTalents('contest_solve_problem', {
              contestName: this.config.name,
              problemId: state.currentTarget,
              state: state
            });
          // 记录天赋触发
          if(talentResults && talentResults.length > 0){
            for(let tr of talentResults){
              if(tr.result){
                this.addLog(tr.result, 'talent', s.name);
              }
            }
          }
        }
      } else {
        // 未成功通过该档位，不标记为已尝试（允许反复尝试）
        
        // 3. 未成功，检查是否基于时间跳题
        if(shouldBruteForce){
          this.addLog(`${s.name} 的 T${prob.id + 1} 暴力解未得分`, 'info', s.name);
        }
        const shouldSkip = state.strategy === 'rotate' && state.thinkingTime >= 30 && currentPaper.length > 1
          || (state.strategy !== 'bet' || state.thinkingTime >= 90) && this.shouldSkipProblem(state, s);
        if(shouldSkip && (prob.bruteAttempts > 0 || !prob.subtasks[0].bruteForce || confident)){
          this.addHighlight(state, `在 T${prob.id + 1} 上花了 ${state.thinkingTime} 分钟后换题`, 'skip');
          
          // 将当前题目标记为最近跳过，暂时不做（但不是永久跳过）
          state.recentlySkippedProblems.add(state.currentTarget);
          
          state.currentTarget = null;
          state.thinkingTime = 0;
          
          // 触发跳题事件
          if(typeof s.triggerTalents === 'function'){
            Object.assign(state, { tick: this.currentTick, totalTicks: this.maxTicks });
            const talentResults = s.triggerTalents('contest_skip_problem', {
              contestName: this.config.name,
              problemId: prob.id,
              state: state
            });
            // 记录天赋触发
            if(talentResults && talentResults.length > 0){
              for(let tr of talentResults){
                if(tr.result){
                  this.addLog(tr.result, 'talent', s.name);
                }
              }
            }
          }
        }
      }
    }

    // 选题策略（预留接口，可被天赋系统override）
    // 策略：概率性顺序开题，简单题被选中概率更高
    selectProblem(state, student){
      const unsolved = state.getUnsolvedProblems();
      if(unsolved.length === 0) return null;

      if(state.strategy === 'order') return unsolved[0].id;
      if(state.strategy === 'specialty'){
        return unsolved.sort((a,b)=>this.getKnowledgeForProblem(student,b)-this.getKnowledgeForProblem(student,a))[0].id;
      }
      if(state.strategy === 'bet') return unsolved.at(-1).id;

      // 计算每个题目的权重
      const scored = unsolved.map(p => {
        // 获取该题最简单档位作为难度参考（不再过滤已尝试）
        const easiestSubtask = p.subtasks.reduce((min, st) => 
          (!min || st.difficulty < min.difficulty) ? st : min, null) || p.subtasks[0];
        
        const knowledge = this.getKnowledgeForProblem(student, p);
        const ability = student.getComprehensiveAbility ? student.getComprehensiveAbility() : 50;
        const effectiveAbility = ability + knowledge * KNOWLEDGE_BONUS_TO_EFFECTIVE;
        
        // 计算题目相对于学生能力的难度
        const difficultyGap = easiestSubtask.difficulty - effectiveAbility;
        
        // 基础评分：从能力匹配度开始
        let baseScore = 100;
        
        // 难度匹配度评分：简单题得分更高
        if(difficultyGap <= SELECT_GAP_VERY_EASY){
          // 非常简单的题目：高分（能力远超难度）
          baseScore += SELECT_BONUS_VERY_EASY;
        } else if(difficultyGap <= SELECT_GAP_EASY){
          // 简单题目：较高分（能力略超难度）
          baseScore += SELECT_BONUS_EASY;
        } else if(difficultyGap <= SELECT_GAP_MODERATE){
          // 适中题目：中等分（能力与难度相当）
          baseScore += SELECT_BONUS_MODERATE;
        } else if(difficultyGap <= SELECT_GAP_HARD){
          // 较难题目：较低分（能力略低于难度）
          baseScore += SELECT_BONUS_HARD;
        } else {
          // 很难题目：低分（能力远低于难度）
          baseScore += SELECT_BONUS_VERY_HARD;
        }
        
        // 顺序开题倾向：靠前的题目获得额外权重
        // 题目0获得+40分，题目1获得+32分，题目2获得+24分...
        const positionBonus = SELECT_POSITION_BASE - (p.id * SELECT_POSITION_DECAY);
        baseScore += Math.max(0, positionBonus);
        
        // 确保权重为正数
        return { id: p.id, weight: Math.max(1, baseScore) };
      });

      // 按权重随机选择（轮盘赌选择）
      const totalWeight = scored.reduce((sum, item) => sum + item.weight, 0);
      let random = getRandom() * totalWeight;
      
      for(let item of scored){
        random -= item.weight;
        if(random <= 0){
          return item.id;
        }
      }
      
      // 兜底：返回第一个
      return scored[0].id;
    }

    // 智能选择子任务档位
    // 根据学生能力和子任务难度，选择最合适的档位尝试
    // 允许反复尝试同一档位，不再跟踪已尝试档位
    // 优化：当想不出正解时，主动降级考虑部分分
    // @param {number} thinkingTime - 当前题目已思考的时间（分钟），用于调整策略
    selectBestSubtask(student, prob, thinkingTime = 0){
      const subtasks = prob.subtasks;
      
      // 获取所有可用的子任务（不再过滤已尝试的）
      const availableSubtasks = subtasks.map((st, idx) => ({ subtask: st, idx: idx }));
      
      if(availableSubtasks.length === 0){
        // 理论上不应该到这里（题目至少有一个档位）
        return null;
      }
      
      // 获取学生能力
      const knowledge = this.getKnowledgeForProblem(student, prob);
      const thinking = Number(student.thinking ?? 50);
      const coding = Number(student.coding ?? 50);
      
      // 计算每个可用子任务的"性价比"得分
      const scored = availableSubtasks.map(item => {
        const st = item.subtask;
        const thinkingDiff = Number(st.thinkingDifficulty || st.difficulty || 0);
        const codingDiff = Number(st.codingDifficulty || st.difficulty || 0);
        
        // 能力与难度的匹配度（越接近越好）
        // 使用更宽松的匹配区间：能力在难度的60%-140%之间都认为是合适的
        const thinkingGap = (thinking + knowledge * KNOWLEDGE_BONUS_TO_THINKING) - thinkingDiff;
        const codingGap = (coding + knowledge * KNOWLEDGE_BONUS_TO_CODING) - codingDiff;
        
        // 综合匹配度：使用更平滑的评分曲线
        let matchScore = 0;
        
        // 思维匹配：能力在难度的60%-140%之间得分最高
        const thinkingRatio = (thinking + knowledge * KNOWLEDGE_BONUS_TO_THINKING) / Math.max(1, thinkingDiff);
        if(thinkingRatio >= SUBTASK_MATCH_RATIO_MIN && thinkingRatio <= SUBTASK_MATCH_RATIO_MAX){
          matchScore += 100; // 合适区间内
        } else if(thinkingRatio > SUBTASK_MATCH_RATIO_MAX){
          // 能力过高：得分下降，但下降速度放缓
          matchScore += Math.max(SUBTASK_OVERMATCH_FLOOR, 100 - (thinkingRatio - SUBTASK_MATCH_RATIO_MAX) * SUBTASK_OVERMATCH_DECAY_RATE);
        } else {
          // 能力过低：得分快速下降
          matchScore += Math.max(10, thinkingRatio * SUBTASK_UNDERMATCH_DECAY_FACTOR);
        }
        
        // 代码匹配：类似逻辑
        const codingRatio = (coding + knowledge * KNOWLEDGE_BONUS_TO_CODING) / Math.max(1, codingDiff);
        if(codingRatio >= SUBTASK_MATCH_RATIO_MIN && codingRatio <= SUBTASK_MATCH_RATIO_MAX){
          matchScore += 100;
        } else if(codingRatio > SUBTASK_MATCH_RATIO_MAX){
          matchScore += Math.max(SUBTASK_OVERMATCH_FLOOR, 100 - (codingRatio - SUBTASK_MATCH_RATIO_MAX) * SUBTASK_OVERMATCH_DECAY_RATE);
        } else {
          matchScore += Math.max(10, codingRatio * SUBTASK_UNDERMATCH_DECAY_FACTOR);
        }
        
        // 分值权重：优先尝试高分档（增加权重）
        const scoreWeight = st.score * SUBTASK_SCORE_WEIGHT;
        
        // 已获得分数惩罚：如果已经拿到了部分分，降低低分档的吸引力
        let scorePenalty = 0;
        if(prob.maxScore > 0 && st.score <= prob.maxScore){
          scorePenalty = SUBTASK_SCORE_PENALTY; // 已经拿到的分数，不要再尝试更低的档位
        }
        
        // 综合得分
        const totalScore = matchScore + scoreWeight + scorePenalty;
        
        return { idx: item.idx, score: totalScore, subtask: st, thinkingRatio: thinkingRatio, codingRatio: codingRatio };
      });
      
      // 按得分排序，选择得分最高的（带一定随机性）
      scored.sort((a, b) => b.score - a.score);
      
      // === 新增：部分分策略 ===
      // 策略1：如果最高分档位的能力明显不足（能力比难度低很多），主动降级考虑部分分
      const bestSubtask = scored[0];
      const isLastSubtask = bestSubtask.idx === (subtasks.length - 1);
      
      // 判断是否想不出正解：
      // 1. 当前选择的是最后一档（满分档）
      // 2. 且学生的思维或代码能力明显不足（比难度低30%以上）
      const cannotSolveFullScore = isLastSubtask && (bestSubtask.thinkingRatio < PARTIAL_CANNOT_SOLVE_RATIO || bestSubtask.codingRatio < PARTIAL_CANNOT_SOLVE_RATIO);
      
      // 策略2：如果在题目上卡了一定时间，也应该考虑降级做部分分
      // 根据思考时间动态调整降级概率：
      // 20分钟以内：基本不降级
      // 20-40分钟：开始考虑降级（概率渐增）
      // 40分钟以上：强烈倾向降级
      const thinkingTimeFactor = thinkingTimeDowngradeFactor(thinkingTime);
      
      // 综合判断是否需要降级做部分分
      const shouldDowngrade = cannotSolveFullScore || (getRandom() < thinkingTimeFactor);
      
      if(shouldDowngrade){
        // 主动降级：寻找能力更匹配的低档位
        // 过滤掉最后一档，从剩余档位中选择
        const lowerSubtasks = scored.filter(s => s.idx < (subtasks.length - 1));
        
        if(lowerSubtasks.length > 0){
          // 按能力匹配度重新评分（忽略分值权重，只看能力匹配）
          const rescored = lowerSubtasks.map(s => {
            // 计算能力匹配度：越接近1.0越好（表示能力与难度完全匹配）
            const thinkingMatch = Math.abs(1.0 - s.thinkingRatio);
            const codingMatch = Math.abs(1.0 - s.codingRatio);
            
            // 核心匹配度评分：使用指数衰减函数，偏离1.0越多，得分越低
            // 当能力/难度比率在 0.8-1.2 之间时，得分较高（表示难度适中）
            const matchExpDecay = typeof PARTIAL_MATCH_EXP_DECAY !== 'undefined' ? PARTIAL_MATCH_EXP_DECAY : 2.0;
            const thinkingScore = Math.exp(-thinkingMatch * matchExpDecay); // 指数衰减
            const codingScore = Math.exp(-codingMatch * matchExpDecay);
            const matchQuality = (thinkingScore + codingScore) / 2.0;
            
            // 额外考虑：不要选择太简单的题（能力远超难度）
            // 如果能力是难度的1.5倍以上，给予惩罚
            let difficultyPenalty = 0;
            const overpowerThreshold = typeof PARTIAL_OVERPOWER_THRESHOLD !== 'undefined' ? PARTIAL_OVERPOWER_THRESHOLD : 1.5;
            const underpowerThreshold = typeof PARTIAL_UNDERPOWER_THRESHOLD !== 'undefined' ? PARTIAL_UNDERPOWER_THRESHOLD : 0.6;
            if(s.thinkingRatio > overpowerThreshold || s.codingRatio > overpowerThreshold){
              const overpower = Math.max(s.thinkingRatio - overpowerThreshold, s.codingRatio - overpowerThreshold, 0);
              difficultyPenalty = -overpower * 0.3; // 过于简单的题惩罚
            }
            
            // 也不要选择太难的题（能力低于难度太多）
            // 如果能力低于难度的60%，也给予惩罚
            if(s.thinkingRatio < underpowerThreshold || s.codingRatio < underpowerThreshold){
              const tooHard = Math.max(underpowerThreshold - s.thinkingRatio, underpowerThreshold - s.codingRatio, 0);
              difficultyPenalty -= tooHard * 0.5; // 过难的题更大惩罚
            }
            
            // 档位位置因素：略微倾向中等偏高档位（平衡分数和难度）
            // 不要总是选最低档，也不要选太高档
            const totalSubtasks = subtasks.length;
            const relativePos = s.idx / Math.max(1, totalSubtasks - 1); // 0到1之间
            // 最佳位置在0.4-0.7之间（中等偏高）
            const posOptimalMin = typeof PARTIAL_POSITION_OPTIMAL_MIN !== 'undefined' ? PARTIAL_POSITION_OPTIMAL_MIN : 0.4;
            const posOptimalMax = typeof PARTIAL_POSITION_OPTIMAL_MAX !== 'undefined' ? PARTIAL_POSITION_OPTIMAL_MAX : 0.7;
            let positionScore = 0;
            if(relativePos >= posOptimalMin && relativePos <= posOptimalMax){
              positionScore = 0.15; // 中等偏高档位加分
            } else if(relativePos < posOptimalMin){
              positionScore = 0.1 - (posOptimalMin - relativePos) * 0.2; // 太低档位适度减分
            } else {
              positionScore = 0.1 - (relativePos - posOptimalMax) * 0.3; // 太高档位减分更多
            }
            
            // 时间因素：卡得越久，越倾向选择更低的档位（更保守）
            let timeAdjustment = 0;
            const timeAdjustStart = typeof PARTIAL_TIME_ADJUST_START !== 'undefined' ? PARTIAL_TIME_ADJUST_START : 30;
            const timeAdjustMax = typeof PARTIAL_TIME_ADJUST_MAX !== 'undefined' ? PARTIAL_TIME_ADJUST_MAX : 60;
            if(thinkingTime > timeAdjustStart){
              // 超过30分钟后，每10分钟增加对低档位的倾向
              const extraTime = Math.min(thinkingTime - timeAdjustStart, timeAdjustMax); // 最多考虑60分钟额外时间
              timeAdjustment = (1.0 - relativePos) * (extraTime / timeAdjustMax) * 0.15; // 越低档位加分越多
            }
            
            // 综合得分：匹配度 + 难度惩罚 + 位置评分 + 时间调整
            const totalScore = matchQuality + difficultyPenalty + positionScore + timeAdjustment;
            
            return { 
              ...s, 
              partialScore: totalScore,
              matchQuality: matchQuality,
              difficultyPenalty: difficultyPenalty,
              positionScore: positionScore,
              timeAdjustment: timeAdjustment
            };
          });
          
          // 按综合得分排序，得分最高的就是最合适的档位
          rescored.sort((a, b) => b.partialScore - a.partialScore);
          
          // 根据情况决定是否真的降级
          const downgradeProbCannot = typeof PARTIAL_DOWNGRADE_PROB_CANNOT !== 'undefined' ? PARTIAL_DOWNGRADE_PROB_CANNOT : 0.85;
          const downgradeProbBase = typeof PARTIAL_DOWNGRADE_PROB_BASE !== 'undefined' ? PARTIAL_DOWNGRADE_PROB_BASE : 0.5;
          const downgradeProb = cannotSolveFullScore ? downgradeProbCannot : (downgradeProbBase + thinkingTimeFactor * 0.3); // 能力不足时更可能降级
          
          if(getRandom() < downgradeProb){
            // 选择得分最高的档位（最合适的难度）
            const selectedSubtask = rescored[0];
            
            // 策略降级不记录详细日志，保持日志简洁（仅显示得分和天赋信息）
            return selectedSubtask.idx;
          }
          // 否则还是尝试原策略（可能运气好）
        }
      }
      
      // === 原有逻辑：正常选择 ===
      // 80%概率选择最佳，15%选择次佳，5%随机
      const rand = getRandom();
      const bestProb = typeof SUBTASK_SELECT_BEST_PROB !== 'undefined' ? SUBTASK_SELECT_BEST_PROB : 0.80;
      const secondProb = typeof SUBTASK_SELECT_SECOND_PROB !== 'undefined' ? SUBTASK_SELECT_SECOND_PROB : 0.95;
      if(rand < bestProb && scored.length > 0){
        return scored[0].idx;
      } else if(rand < secondProb && scored.length > 1){
        return scored[1].idx;
      } else {
        const randIdx = Math.floor(getRandom() * scored.length);
        return scored[randIdx].idx;
      }
    }

    // 尝试解决某个档位（返回是否成功）
    // 新逻辑：分为思维通过（基于 thinking + 知识 + 心理稳定性）和代码通过（基于 coding）
    // 仅当两者都通过时才算档位成功。
    attemptSubtask(student, problem, subtask){
      const knowledge = this.getKnowledgeForProblem(student, problem);
      const ability = student.getComprehensiveAbility ? student.getComprehensiveAbility() : 50;
      // Use per-contest constmental if available (set by ContestSimulator.start and talent handlers)
      let mental = 50;
      try{
        if(student && student._talent_state && typeof student._talent_state.constmental !== 'undefined'){
          mental = clamp(Number(student._talent_state.constmental) + (student.getTempModifier?.('constmental') || 0), 0, 100);
        } else if(typeof student.getMentalIndex === 'function'){
          mental = student.getMentalIndex();
        } else {
          mental = Number(student.mental || 50);
        }
      }catch(e){ mental = Number(student.mental || 50); }

      // 使用子档位的专用 thinkingDifficulty 与 codingDifficulty（若不存在，回退到 subtask.difficulty）
      const taskThinkingDifficulty = Number(subtask.thinkingDifficulty || subtask.difficulty || 0);
      const taskCodingDifficulty = Number(subtask.codingDifficulty || subtask.difficulty || 0);

      // ========== 知识点门槛机制 ==========
      // 计算知识点需求（基于题目难度的归一化值）
      // 知识点需求为题目难度的 30%-50%（根据难度动态调整）
      const knowledgeReqRatio = typeof KNOWLEDGE_REQUIREMENT_RATIO !== 'undefined' ? KNOWLEDGE_REQUIREMENT_RATIO : 0.35;
      const knowledgeReqMin = typeof KNOWLEDGE_REQUIREMENT_MIN !== 'undefined' ? KNOWLEDGE_REQUIREMENT_MIN : 15;
      const knowledgeRequirement = subtask.bruteForce ? 5 : Math.max(knowledgeReqMin, taskThinkingDifficulty * knowledgeReqRatio);
      
      // 知识点惩罚：如果知识点不足，会严重降低通过概率
      // 使用公式函数计算（exp 衰减，最低保留 5%）
      const knowledgePenaltyFactor = knowledgePenalty(knowledge, knowledgeRequirement);

      // 思维能力判定（thinking）：降低知识点的直接加成，改为乘性门槛
      // 基础思维能力只获得少量知识加成
      const performanceFactor = (student.performanceFactor ?? 1)*(typeof Academy==='undefined'?1:Academy.performance(student));
      const thinkingBase = Number(student.thinking ?? 50) * performanceFactor + knowledge * KNOWLEDGE_BONUS_TO_THINKING;
      const thinkingGap = thinkingBase - taskThinkingDifficulty;
      let thinkingProb = sigmoidProbability(thinkingGap);

      // 心理影响：提高稳定性但不过度决定成败
      thinkingProb = thinkingProb * mentalStability(mental, THINKING_STABILITY_BASE, THINKING_STABILITY_RANGE);

      // 应用知识点门槛惩罚（乘性效果）
      thinkingProb = thinkingProb * knowledgePenaltyFactor;

      // 代码能力判定（coding）：同样降低知识加成并应用门槛
      const codingBase = Number(student.coding ?? 50) * performanceFactor + knowledge * KNOWLEDGE_BONUS_TO_CODING;
      const codingGap = codingBase - taskCodingDifficulty;
      let codingProb = sigmoidProbability(codingGap);      
      // coding 稳定性受心理影响较小，给出较窄区间
      codingProb = codingProb * mentalStability(mental, CODING_STABILITY_BASE, CODING_STABILITY_RANGE);

      // 应用知识点门槛惩罚（乘性效果）
      codingProb = codingProb * knowledgePenaltyFactor;

      // ====== 调用 contest_check_subtask 天赋（最小侵入） ======
      try{
        // thinking 检定前的天赋检查
        if(typeof student.triggerTalents === 'function'){
          const tRes = student.triggerTalents('contest_check_subtask', { difficulty: taskThinkingDifficulty, checkType: 'thinking' }) || [];
          for(const tr of tRes){
            const out = tr && tr.result ? tr.result : tr;
            if(!out) continue;
            if(typeof out === 'object' && out.action){
              if(out.action === 'boost_ability'){
                thinkingProb *= (1 + Number(out.amount || 0));
                if(out.message) this.addLog(out.message, 'talent', student.name);
              } else if(out.action === 'reduce_difficulty'){
                // treat reduce_difficulty as making the check easier: increase pass prob
                thinkingProb *= (1 + Number(out.amount || 0));
                if(out.message) this.addLog(out.message, 'talent', student.name);
              } else if(out.action === 'reduce_ability'){
                thinkingProb *= Math.max(0, (1 - Number(out.amount || 0)));
                if(out.message) this.addLog(out.message, 'talent', student.name);
              } else if(out.message){
                this.addLog(out.message, 'talent', student.name);
              }
            } else if(typeof out === 'string'){
              this.addLog(out, 'talent', student.name);
            }
          }
        } else if(typeof window !== 'undefined' && window.TalentManager && typeof window.TalentManager.handleStudentEvent === 'function'){
          const tRes = window.TalentManager.handleStudentEvent(student, 'contest_check_subtask', { difficulty: taskThinkingDifficulty, checkType: 'thinking' }) || [];
          for(const tr of tRes){
            const out = tr && tr.result ? tr.result : tr;
            if(!out) continue;
            if(typeof out === 'object' && out.action){
              if(out.action === 'boost_ability'){
                thinkingProb *= (1 + Number(out.amount || 0));
                if(out.message) this.addLog(out.message, 'talent', student.name);
              } else if(out.action === 'reduce_ability'){
                thinkingProb *= Math.max(0, (1 - Number(out.amount || 0)));
                if(out.message) this.addLog(out.message, 'talent', student.name);
              } else if(out.message){
                this.addLog(out.message, 'talent', student.name);
              }
            } else if(typeof out === 'string'){
              this.addLog(out, 'talent', student.name);
            }
          }
        }
      }catch(e){ console.error('contest_check_subtask talent (thinking) error', e); }

      try{
        // coding 检定前的天赋检查
        if(typeof student.triggerTalents === 'function'){
          const tRes2 = student.triggerTalents('contest_check_subtask', { difficulty: taskCodingDifficulty, checkType: 'coding' }) || [];
          for(const tr of tRes2){
            const out = tr && tr.result ? tr.result : tr;
            if(!out) continue;
            if(typeof out === 'object' && out.action){
              if(out.action === 'boost_ability'){
                codingProb *= (1 + Number(out.amount || 0));
                if(out.message) this.addLog(out.message, 'talent', student.name);
              } else if(out.action === 'reduce_difficulty'){
                // treat reduce_difficulty as making the check easier: increase pass prob
                codingProb *= (1 + Number(out.amount || 0));
                if(out.message) this.addLog(out.message, 'talent', student.name);
              } else if(out.action === 'reduce_ability'){
                codingProb *= Math.max(0, (1 - Number(out.amount || 0)));
                if(out.message) this.addLog(out.message, 'talent', student.name);
              } else if(out.message){
                this.addLog(out.message, 'talent', student.name);
              }
            } else if(typeof out === 'string'){
              this.addLog(out, 'talent', student.name);
            }
          }
        } else if(typeof window !== 'undefined' && window.TalentManager && typeof window.TalentManager.handleStudentEvent === 'function'){
          const tRes2 = window.TalentManager.handleStudentEvent(student, 'contest_check_subtask', { difficulty: taskCodingDifficulty, checkType: 'coding' }) || [];
          for(const tr of tRes2){
            const out = tr && tr.result ? tr.result : tr;
            if(!out) continue;
            if(typeof out === 'object' && out.action){
              if(out.action === 'boost_ability'){
                codingProb *= (1 + Number(out.amount || 0));
                if(out.message) this.addLog(out.message, 'talent', student.name);
              } else if(out.action === 'reduce_ability'){
                codingProb *= Math.max(0, (1 - Number(out.amount || 0)));
                if(out.message) this.addLog(out.message, 'talent', student.name);
              } else if(out.message){
                this.addLog(out.message, 'talent', student.name);
              }
            } else if(typeof out === 'string'){
              this.addLog(out, 'talent', student.name);
            }
          }
        }
      }catch(e){ console.error('contest_check_subtask talent (coding) error', e); }


      // 记录原始概率用于日志

      // 难度压制：如果整体 problem.difficulty 很高（远大于综合能力），减低两者概率
      try{
        const effectiveAbility = ability + knowledge * KNOWLEDGE_BONUS_TO_EFFECTIVE;
        if(problem && typeof problem.difficulty === 'number' && isDifficultySuppressed(problem.difficulty, effectiveAbility)){
          const suppressionFactor = typeof DIFFICULTY_SUPPRESSION_FACTOR !== 'undefined' ? DIFFICULTY_SUPPRESSION_FACTOR : 0.45;
          thinkingProb *= suppressionFactor;
          codingProb *= suppressionFactor;
          // 难度压制不记录日志，保持日志简洁（仅显示得分和天赋信息）
        }
      }catch(e){ 
        console.error('难度压制检测错误:', e);
      }

      // 限定极值
      thinkingProb = clampProbability(thinkingProb);
      codingProb = clampProbability(codingProb);

      // 实际掷骰
      const thinkingPass = getRandom() < thinkingProb;
      const codingPass = getRandom() < codingProb;

      // 不再记录详细的概率日志，保持日志简洁（仅显示得分和天赋信息）

      return thinkingPass && codingPass;
    }

    // 跳题判断：基于时间而非尝试次数
    shouldSkipProblem(state, student){
      // 特质影响：如果学生有"专注"特质，增加耐心
      const focusBonus = (state._focusedBonus || student.hasTalent && student.hasTalent('专注')) ? SKIP_FOCUS_BONUS : 0;
      if(state._focusedBonus){
        state._focusedBonus = false; // 重置标记
      }

      // 默认策略：完全基于思考时间决定是否跳题
      const prob = state.getProblem(state.currentTarget);
      if(!prob) return false;

      const ability = student.getComprehensiveAbility ? student.getComprehensiveAbility() : 50;
      const knowledge = this.getKnowledgeForProblem(student, prob);
      const effectiveAbility = ability + knowledge * KNOWLEDGE_BONUS_TO_EFFECTIVE;
      
      // 找到所有档位中最简单的作为难度参考
      const easiestSubtask = prob.subtasks.reduce((min, st) => 
        (!min || st.difficulty < min.difficulty) ? st : min
      , null);
      
      if(!easiestSubtask) return false;

      // 根据难度差距动态调整跳题时间阈值
      const difficultyGap = easiestSubtask.difficulty - effectiveAbility;
      let timeThreshold;
      
      if(difficultyGap > SKIP_GAP_EXTREME){
        // 极难题目：卡20分钟就可能跳题
        timeThreshold = SKIP_TIME_EXTREME + focusBonus;
      } else if(difficultyGap > SKIP_GAP_HARD){
        // 很难题目：卡35分钟后可能跳题
        timeThreshold = SKIP_TIME_HARD + focusBonus;
      } else if(difficultyGap > SKIP_GAP_MODERATE){
        // 中等偏难：卡50分钟后可能跳题
        timeThreshold = SKIP_TIME_MODERATE + focusBonus;
      } else {
        // 能力足够：卡70分钟后才考虑跳题
        timeThreshold = SKIP_TIME_EASY + focusBonus;
      }

      // 超过时间阈值后，概率性跳题
      if(state.thinkingTime >= timeThreshold){
        // 时间越长，跳题概率越高
        const overtimeRatio = (state.thinkingTime - timeThreshold) / SKIP_OVERTIME_DIVISOR;
        const skipProb = Math.min(SKIP_PROB_MAX, SKIP_PROB_BASE + overtimeRatio * SKIP_PROB_INCREMENT); // 30%起步，最高70%
        return getRandom() < skipProb;
      }

      return false;
    }

    // 获取学生对某题的知识值
    getKnowledgeForProblem(student, problem){
      if(!problem.tags || problem.tags.length === 0) return 0;
      
      let totalKnowledge = 0;
      for(let tag of problem.tags){
        if(typeof student.getKnowledgeByType === 'function'){
          totalKnowledge += student.getKnowledgeByType(tag);
        }
      }
      return totalKnowledge / problem.tags.length;
    }

    // 比赛结束
    finish(){
      // 防止重复调用
      if(this._finished){
        console.warn('Contest already finished, skipping duplicate finish()');
        return;
      }
      this._finished = true;
      
      this.pause();
      
      // 清理日志回调以释放内存
      try{
        this.logCallbacks = [];
        this.tickCallbacks = [];
      }catch(e){}
      
      // 在比赛结束时，先触发每个学生的 contest_finish（用于天赋清理），并记录触发日志
      for(let st of this.students){
        const s = st.student;
        if(typeof s.triggerTalents === 'function'){
          try{
            const results = s.triggerTalents('contest_finish', { contestName: this.config.name, state: st, score: st.totalScore }) || [];
            if(results && results.length){
              for(const r of results){ if(r.result) this.addLog(r.result, 'talent', s.name); }
            }
          }catch(e){ console.error('triggerTalents contest_finish', e); }
        }
      }
      
      // ========== 失误系统 ==========
      // 仅在NOIP、CSP-S2、省选比赛中生效
      const mistakeApplicableContests = ['NOIP', 'CSP-S2', '省选'];
      if(this.config.mock || mistakeApplicableContests.includes(this.config.name)){
        this.applyMistakeSystem();
      }

      // 调用完成回调
      for(let cb of this.finishCallbacks){
        try{
          cb(this.students, this.config);
        }catch(e){
          console.error('Finish callback error:', e);
        }
      }

      // 尝试刷新游戏面板（如果存在 renderAll）以移除临时提升的可视化效果
      if(typeof window !== 'undefined' && typeof window.renderAll === 'function'){
        try{ window.renderAll(); }catch(e){ console.error('renderAll failed', e); }
      }
    }
    
    // 应用失误系统
    applyMistakeSystem(){
      
      for(let st of this.students){
        const s = st.student;
        
        // 计算学生的失误概率（基于代码能力）
        const coding = Math.max(0, Math.min(200, Number(s.coding || 0))); // 限制在0-200范围
        const mistakeProbability = Math.max(
          MISTAKE_MIN_PROBABILITY,
          MISTAKE_BASE_PROBABILITY - coding * MISTAKE_CODING_FACTOR
        );
        
        // 遍历每道题，判断是否失误
        for(let prob of st.problems){
          // 只对已得分的题目进行失误判定
          if(!prob.maxScore || prob.maxScore <= 0) continue;
          
          // 失误判定
          if(getRandom() < mistakeProbability * (st.reviewed.has(prob.id) ? 0.35 : 1)){
            // 计算失误扣分（10%-100%的分数）
            const penaltyRatio = MISTAKE_MIN_PENALTY + getRandom() * (MISTAKE_MAX_PENALTY - MISTAKE_MIN_PENALTY);
            const penalty = Math.floor(prob.maxScore * penaltyRatio);
            
            // 随机选择一个失误理由
            const reason = MISTAKE_REASONS[Math.floor(getRandom() * MISTAKE_REASONS.length)];
            
            // 记录失误信息（存储到题目状态中，供UI显示）
            prob.mistakePenalty = penalty;
            prob.mistakeReason = reason;
            prob.originalScore = prob.maxScore;
            
            // 扣除分数
            prob.maxScore = Math.max(0, prob.maxScore - penalty);
            st.totalScore = Math.max(0, st.totalScore - penalty);
            
            // 记录失误日志
            st.highlights.push({day: prob.day, time: this.ticksPerDay * TICK_INTERVAL, message: `T${prob.id + 1} 因${reason}扣了 ${penalty} 分`, type: 'mistake'});
            this.addLog(`${s.name} 在 T${prob.id + 1} 上失误：${reason}，扣除 ${penalty} 分`, 'skip', s.name);
            
            // 推送事件卡片
            try{
              if(typeof window !== 'undefined' && window.pushEvent){
                window.pushEvent({
                  name: '比赛失误',
                  description: `【${this.config.name}】${s.name} 在 T${prob.id + 1} 中，由于${reason}，挂分 ${penalty} 分`,
                  week: (window.game && window.game.week) || 0
                });
              }
            }catch(e){
              console.error('pushEvent failed', e);
            }
          }
        }
      }
    }

    // 获取当前进度百分比
    getProgress(){
      return (this.currentTick / this.maxTicks) * 100;
    }

    // 获取剩余时间（分钟）
    getRemainingTime(){
      return (this.maxTicks - this.currentTick) * TICK_INTERVAL;
    }
  }

  /* ========== 比赛配置构建器 ========== */
  /**
   * 从比赛定义创建比赛配置
   * @param {Object} contestDef - {name, difficulty, maxScore, numProblems, tags?}
   * @returns {Object} - {name, duration, problems}
   */
  function buildContestConfig(contestDef){
    const days = contestDef.days || 1;
    const minutesPerDay = contestDef.minutesPerDay || CONTEST_DURATION[contestDef.name] || (days > 1 ? 300 : 240);
    const duration = days * minutesPerDay;
    const difficultyMultiplier = uniform(0.70, 1.30);
    const baseDifficulty = contestDef.difficulty * (contestDef.name==="省选" && window.game?.schoolChallenge==="hard"?1.15:1) * (CONTEST_DIFFICULTY_ADJUSTMENTS[contestDef.name] ?? 1);
    const profileRoll = !contestDef.nationalTeam && contestDef.numProblems >= 4 ? getRandom() : 1;
    const profile = profileRoll < 0.035 ? 'uniformly-hard' : profileRoll < 0.095 ? 'steep' : 'regular';
    const isOnline = contestDef.contestType === 'online';
    const factors = isOnline ? getOnlineContestDifficultyFactors(contestDef.onlineContestType, contestDef.numProblems)
      : COMPETITION_DIFFICULTY_FACTORS[contestDef.name];
    const problems = [];

    for(let i = 0; i < contestDef.numProblems; i++){
      const problemScore = contestDef.problemScores?.[i] ?? (Math.floor(contestDef.maxScore / contestDef.numProblems)
        + Number(i < contestDef.maxScore % contestDef.numProblems));
      const day = 1 + Math.floor(i * days / contestDef.numProblems);
      
      // 题目标签
      let tags = [];
      if(!contestDef.writtenQuestions){
        if(contestDef.tags?.[i]){
          tags = contestDef.tags[i];
        } else {
          const allTags = ["数据结构", "图论", "字符串", "数学", "动态规划"];
          const numTags = 1 + Math.floor(getRandom() * 2);
          for(let j = 0; j < numTags; j++){
            const tag = allTags[Math.floor(getRandom() * allTags.length)];
            if(!tags.includes(tag)) tags.push(tag);
          }
        }
      }

      const fallbackFactor = 0.78 + 0.62 * i / Math.max(1, contestDef.numProblems - 1);
      const factor = factors?.[i] ?? fallbackFactor;
      const paperFactor = profile === 'uniformly-hard' ? Math.max(factor * 1.12, 1.28)
        : profile === 'steep' ? factor * (i % Math.ceil(contestDef.numProblems / days) >= 2 ? 1.28 : 1.04)
        : factor;
      const jitter = 1 + (getRandom() - 0.5) * BUILD_PERTURBATION_RANGE;
      const problemDifficulty = Math.max(1, Math.floor(
        baseDifficulty * paperFactor * difficultyMultiplier * jitter / DIFFICULTY_NORMALIZE_DIVISOR
      ));

      // 生成部分分
      // 为每题生成一个 skew，使得思维/代码难度在该题上有显著差异，但平均保持 problemDifficulty
      const maxSkew = typeof BUILD_MAX_SKEW !== 'undefined' ? BUILD_MAX_SKEW : 30;
      const skew = Math.floor(uniformInt(-maxSkew, maxSkew));
      // 使用线性一次函数将归一化后的 problemDifficulty 映射到 thinking/coding 基数。
      const baseMapped = Math.floor(problemDifficulty * (typeof DIFFICULTY_TO_SKILL_SLOPE === 'number' ? DIFFICULTY_TO_SKILL_SLOPE : 1.0));
      let thinkingBase = baseMapped + skew;
      let codingBase = baseMapped - skew;
      // 轻微随机扰动，避免所有题严格对称
      const perturbation = typeof BUILD_SKILL_PERTURBATION !== 'undefined' ? BUILD_SKILL_PERTURBATION : 5;
      thinkingBase = thinkingBase + Math.floor(getRandom()*perturbation - perturbation/2);
      codingBase = codingBase + Math.floor(getRandom()*perturbation - perturbation/2);
      
      // 确保思维和代码难度不为0（最小值为1）
      thinkingBase = Math.max(1, thinkingBase);
      codingBase = Math.max(1, codingBase);

      const forceSingle = isOnline && !contestDef.onlineContestType?.startsWith('洛谷月赛') && !['THUWC','PKUWC'].includes(contestDef.onlineContestType);
      // 检查是否指定了subtask数量（如IOI的15个测试点）
      const numSubtasks = contestDef.subtasksPerProblem || null;
      const subtasks = generateSubtasks(problemScore, problemDifficulty, thinkingBase, codingBase, { 
        forceSingle: forceSingle,
        numSubtasks: numSubtasks
      });

      problems.push({
        id: i,
        title: contestDef.problemTitles?.[i],
        writtenQuestions: contestDef.writtenQuestions?.[i],
        writtenDifficulty: baseDifficulty * paperFactor * difficultyMultiplier * jitter * 0.77,
        day,
        tags: tags,
        difficulty: problemDifficulty,
        maxScore: problemScore,
        subtasks: subtasks
      });
    }
    // 为了保证“综合加权难度”随题号大体递增，但不改变总体数值分布（方差不变），
    // 在题目生成后按 difficulty 对题目集合进行稳定排序，然后重新分配 id。
    // 排序只改变题目的顺序，不改变难度值集合，因此方差保持不变。
    problems.sort((a,b) => a.day - b.day || a.difficulty - b.difficulty);
    for(let idx = 0; idx < problems.length; idx++){
      problems[idx].id = idx;
    }

    return {
      name: contestDef.name,
      duration,
      days,
      minutesPerDay,
      difficultyMultiplier,
      profile,
      mock: contestDef.mock,
      problems: problems,
      originalDef: contestDef
    };
  }

  /**
   * 获取网赛的难度系数数组
   * @param {string} contestType - 网赛类型名称
   * @param {number} numProblems - 题目数量
   * @returns {Array<number>} - 难度系数数组
   */
  function getOnlineContestDifficultyFactors(contestType, numProblems){
    // 优先使用 constants.js 中定义的配置
    if(typeof ONLINE_CONTEST_DIFFICULTY_FACTORS !== 'undefined' && ONLINE_CONTEST_DIFFICULTY_FACTORS[contestType]){
      return ONLINE_CONTEST_DIFFICULTY_FACTORS[contestType];
    }
    
    // 默认返回均匀分布
    const factors = [];
    for(let i = 0; i < numProblems; i++){
      factors.push(0.5 + (i * 0.5));
    }
    return factors;
  }

  /* ========== 导出到全局 ========== */
  const CompetitionEngine = {
    ContestSimulator,
    StudentContestState,
    buildContestConfig,
    generateSubtasks,
    CONTEST_DURATION,
    TICK_INTERVAL
  };

  if(typeof window !== 'undefined'){
    window.CompetitionEngine = CompetitionEngine;
  }

  global.CompetitionEngine = CompetitionEngine;

})(window);
