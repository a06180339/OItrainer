/*
  game.js: 核心游戏逻辑
  包含游戏状态管理、回合更新、训练、比赛、事件处理等。
*/

// 避免在脚本加载时使用未初始化的局部 `game`（会触发 TDZ）。
// 使用 `window.game` 作为全局持有者，并在需要时懒初始化。
if(typeof window.game === 'undefined' || !window.game){
  try{ window.game = new GameState(); }catch(e){ /* 如果 GameState 不可用，保留为 undefined，稍后在 onload 中处理 */ }
}
// 局部引用始终通过 window.game 访问，避免在全局初始化顺序问题上抛错
let game = window.game;

const currWeek = () => (game?.week) || 0;

// 将事件推入突发事件卡片（并保留日志）
const recentEvents = [];
// 为每个事件生成唯一ID的计数器
let _eventIdCounter = 0;

function pushEvent(msg){
  const wkDefault = currWeek();
  const ev = (typeof msg === 'string') 
    ? { name: null, description: msg, week: wkDefault }
    : { 
        name: msg.name || null, 
        description: msg.description || msg.text || '', 
        week: msg.week || wkDefault,
        options: msg.options || null,  // 支持选项
        eventId: msg.eventId || null   // 用于区分同一事件的不同实例
      };

  // 为每个事件分配唯一的内部ID
  ev._uid = ++_eventIdCounter;

  log(`${ev.name ? ev.name + '：' : ''}${ev.description}`);
  
  const key = `${ev.week}::${ev.name||''}::${ev.description||''}::${ev.eventId||''}`;
  if(!recentEvents.some(r => `${r.week}::${r.name||''}::${r.description||''}::${r.eventId||''}` === key)){
    recentEvents.unshift(ev);
    if(recentEvents.length > 24) recentEvents.pop();
  }
  renderEventCards();
}

// 弱化人数影响的缩放函数
function scaledPassCount(n){
  n = Number(n) || 0;
  if(n <= 0) return 0;
  return Math.max(1, Math.floor(Math.sqrt(n)));
}

// ===== 状态快照与差异汇总工具 =====
function __createSnapshot(){
  return {
    budget: game.budget || 0,
    reputation: game.reputation || 0,
    students: game.students.map(s=>({
      name: s.name,
      active: (s && s.active !== false),
      pressure: Number((s.pressure||0).toFixed(2)),
      thinking: Number((s.thinking||0).toFixed(2)),
      coding: Number((s.coding||0).toFixed(2)),
      knowledge_ds: Number((s.knowledge_ds||0).toFixed(2)),
      knowledge_graph: Number((s.knowledge_graph||0).toFixed(2)),
      knowledge_string: Number((s.knowledge_string||0).toFixed(2)),
      knowledge_math: Number((s.knowledge_math||0).toFixed(2)),
      knowledge_dp: Number((s.knowledge_dp||0).toFixed(2)),
      knowledge: Number(s.getKnowledgeTotal?.() || ((s.knowledge_ds||0)+(s.knowledge_graph||0)+(s.knowledge_string||0)+(s_knowledge_math||0)+(s.knowledge_dp||0)))
    }))
  };
}

function __summarizeSnapshot(before, after, title, opts){
  try{
    opts = opts || {};
    const parts = [];
    const db = (after.budget||0) - (before.budget||0);
    if(db !== 0) parts.push(`经费 ${db>0?'+':'-'}¥${Math.abs(db)}`);
    const dr = (after.reputation||0) - (before.reputation||0);
    if(dr !== 0) parts.push(`声誉 ${dr>0?'+':''}${dr}`);

    const beforeMap = new Map(before.students.map(s => [s.name, s]));
    const afterMap = new Map(after.students.map(s => [s.name, s]));

    const added = [...afterMap.keys()].filter(n => !beforeMap.has(n));
    if(added.length) parts.push(`加入: ${added.join('、')}`);
    
    const removed = [...beforeMap.keys()].filter(n => !afterMap.has(n));
    if(removed.length) parts.push(`退队: ${removed.join('、')}`);

    const stuParts = [];
    for(const [name, beforeS] of beforeMap){
      const afterS = afterMap.get(name);
      if(!afterS) continue;
      const changes = [];
      const dP = Number((afterS.pressure - beforeS.pressure).toFixed(2));
      const dT = Number((afterS.thinking - beforeS.thinking).toFixed(2));
      const dC = Number((afterS.coding - beforeS.coding).toFixed(2));
      const dK = Number((afterS.knowledge - beforeS.knowledge).toFixed(2));
      if(dP !== 0) changes.push(`压力 ${dP>0?'+':''}${dP}`);
      if(dT !== 0) changes.push(`思维 ${dT>0?'+':''}${dT}`);
      if(dC !== 0) changes.push(`编程 ${dC>0?'+':''}${dC}`);
      const dDS = Number(((afterS.knowledge_ds || 0) - (beforeS.knowledge_ds || 0)).toFixed(2));
      const dGraph = Number(((afterS.knowledge_graph || 0) - (beforeS.knowledge_graph || 0)).toFixed(2));
      const dStr = Number(((afterS.knowledge_string || 0) - (beforeS.knowledge_string || 0)).toFixed(2));
      const dMath = Number(((afterS.knowledge_math || 0) - (beforeS.knowledge_math || 0)).toFixed(2));
      const dDP = Number(((afterS.knowledge_dp || 0) - (beforeS.knowledge_dp || 0)).toFixed(2));
      if(dDS !== 0) changes.push(`数据结构 ${dDS>0?'+':''}${dDS}`);
      if(dGraph !== 0) changes.push(`图论 ${dGraph>0?'+':''}${dGraph}`);
      if(dStr !== 0) changes.push(`字符串 ${dStr>0?'+':''}${dStr}`);
      if(dMath !== 0) changes.push(`数学 ${dMath>0?'+':''}${dMath}`);
      if(dDP !== 0) changes.push(`DP ${dDP>0?'+':''}${dDP}`);
      if(dK !== 0 && !(dDS !==0 || dGraph !==0 || dStr !==0 || dMath !==0 || dDP !==0)) changes.push(`知识 ${dK>0?'+':''}${dK}`);
      if(changes.length) stuParts.push(`${name}: ${changes.join('，')}`);
    }
    if(stuParts.length) parts.push(stuParts.join('； '));

    const summary = parts.length ? parts.join('； ') : '无显著变化';
    if (!opts.suppressPush) {
      pushEvent({ name: title || '变动汇总', description: summary, week: currWeek() });
    }
    return summary;
  }catch(e){ console.error('summarize error', e); return null; }
}

window.__createSnapshot = __createSnapshot;
window.__summarizeSnapshot = __summarizeSnapshot;

function hasPendingRequiredEvents(){
  try{
    return recentEvents.some(ev => ev && ev.options && ev.options.length > 0 && !ev._isHandled);
  }catch(e){ return false; }
}

function handleEventChoice(event) {
  const button = event.target.closest('.event-choice-btn');
  if (!button) return;

  const eventUid = parseInt(button.dataset.eventUid, 10);
  const optionIndex = parseInt(button.dataset.optionIndex, 10);

  if (isNaN(eventUid) || isNaN(optionIndex)) return;

  const targetEvent = recentEvents.find(e => e._uid === eventUid);
  if (!targetEvent || targetEvent._isHandled) return;

  targetEvent._isHandled = true;

  const card = button.closest('.event-card');
  if (card) {
    card.querySelectorAll('.event-choice-btn').forEach(btn => {
      btn.disabled = true;
      btn.classList.add('disabled');
    });
  }

  const option = targetEvent.options[optionIndex];
  try {
    if (option && typeof option.effect === 'function') {
      option.effect();
    }
  } catch (err) {
    console.error('执行事件选项效果时出错:', err);
  }

  try {
    if (game && game.suppressEventModalOnce) {
      game.suppressEventModalOnce = false;
    }
  } catch (err) {}

  renderEventCards();
  safeRenderAll();
}

function getStudentComfort(student){
  const comfort = game.getComfort();
  const talents = student.talents;
  let personal = talents?.has('天气敏感') ? game.base_comfort + (comfort - game.base_comfort) * 2 : comfort;
  if(talents?.has('美食家')) personal += game.facilities.getComfortBonus() * 0.5;
  return clamp(personal + (student.comfort_modifier || 0), 0, 100);
}

function getTrainingPressureChange(student, task, intensity, preview = false){
  const ability = (student.thinking + student.coding) / 2;
  const difficultyPressure = Math.max(0, (task.difficulty - ability) * 0.12);
  const multiplier = [0, TRAINING_PRESSURE_MULTIPLIER_LIGHT, TRAINING_PRESSURE_MULTIPLIER_MEDIUM, TRAINING_PRESSURE_MULTIPLIER_HEAVY][intensity];
  const comfortFactor = 1 + Math.max(0, (50 - getStudentComfort(student)) / 100);
  const illness = student.sick_weeks > 0 ? 10 : 0;
  let amount = ((TRAINING_PRESSURE_BY_INTENSITY[intensity] + difficultyPressure) * multiplier
    * comfortFactor * game.getWeatherFactor() + illness) * game.facilities.getDormPressureMultiplier() * PRESSURE_INCREASE_MULTIPLIER;

  try{
    const effects = student.triggerTalents('pressure_change', {source: 'task_training', amount, task, intensity, preview}) || [];
    for(const {result} of effects){
      if(result?.action === 'moyu_cancel_pressure') amount = 0;
      if(result?.action === 'halve_pressure') amount *= 0.5;
      if(result?.action === 'double_pressure') amount *= 2;
    }
  }catch(error){
    console.error('训练压力天赋触发失败', error);
  }
  return amount + (student.pressure_modifier || 0);
}

function getTrainingAssignments(task, individualTasks){
  return game.students.filter(student => student && student.active !== false)
    .map(student => ({student, task: individualTasks?.get(student) ?? task}))
    .filter(assignment => assignment.task);
}

function calculateTrainingPressure(task, intensity, individualTasks){
  const students = getTrainingAssignments(task, individualTasks).map(({student, task}) => ({
    name: student.name,
    taskName: task.name,
    current: student.pressure,
    predicted: clamp(student.pressure + getTrainingPressureChange(student, task, intensity, true), 0, 100),
    effectiveness: calculateBoostMultiplier((student.thinking + student.coding) / 2, task.difficulty)
  }));
  return {
    students,
    hasQuitRisk: students.some(student => student.predicted >= 90),
    hasHighPressure: students.some(student => student.predicted >= 70)
  };
}

function trainStudentsWithTask(defaultTask, intensity, individualTasks) {
  if(game.awaitingAnnualIntake || hasPendingRequiredEvents()) return false;
  const assignments = getTrainingAssignments(defaultTask, individualTasks);
  if(!assignments.length) return false;

  const problemNames = [...new Set(assignments.map(({task}) => task.name))].join('、');
  const before = typeof __createSnapshot === 'function' ? __createSnapshot() : null;
  const weeklyEffect = uniform(0.82, 1.16);
  const libraryMultiplier = game.facilities.getLibraryMultiplier();
  const computerMultiplier = game.facilities.getComputerMultiplier();
  const intensityFactor = intensity === 1 ? 0.7 : intensity === 3 ? 1.3 : 1;
  log(`开始做题训练：${problemNames} · 本周训练状态 ×${weeklyEffect.toFixed(2)}`);

  for(const {student, task} of assignments){
    student.comfort = getStudentComfort(student);
    const pressureChange = getTrainingPressureChange(student, task, intensity);
    Academy.trained(student);
    const trainingFactor = game.trainingMultiplier(student);
    const sickFactor = student.sick_weeks > 0 ? 0.7 : 1;
    const {boosts, multiplier} = applyTaskBoosts(student, task);
    const baseEffect = game.seasonGrowth * weeklyEffect * intensityFactor * trainingFactor;

    for(const boost of boosts){
      boost.actualAmount = Math.round(boost.actualAmount * libraryMultiplier * sickFactor * baseEffect * 0.53);
      student.addKnowledge(boost.type, boost.actualAmount);
    }

    const abilityGain = baseEffect * multiplier * computerMultiplier
      * (1 - Math.min(0.6, student.pressure / 200)) * TRAINING_EFFECT_MULTIPLIER;
    student.addThinking(uniform(0.6, 1.5) * abilityGain);
    student.addCoding(uniform(1, 2.5) * abilityGain);
    student.pressure = clamp(student.pressure + pressureChange, 0, 100);
    student.pressure_modifier = 0;
    const boostText = boosts.map(boost => `${boost.type}+${boost.actualAmount}`).join('、');
    log(`  ${student.name} · ${task.name} · ${boostText}`);
  }

  for(const {student} of assignments){
    try{
      window.TalentManager?.tryAcquireTalent(student, [0, 0.2, 0.4, 0.8][intensity]);
    }catch(error){ console.error('训练结束后获取天赋失败', error); }
  }
  game.weeks_since_entertainment++;
  game.lastTrainingFinishedWeek = game.week;
  const after = typeof __createSnapshot === 'function' ? __createSnapshot() : null;
  if(before && after) __summarizeSnapshot(before, after, `做题训练：${problemNames}`);
  return true;
}

function simulateHiddenMockScore(s, diffIdx){
  const knowledge_types = ["数据结构","图论","字符串","数学","动态规划"];
  let total = 0;
  for(let qi=0; qi<4; qi++){
    const num_tags = uniformInt(1,3);
    const selected = [];
    while(selected.length < num_tags){
      const idx = uniformInt(0,4);
      if(!selected.includes(knowledge_types[idx])) selected.push(knowledge_types[idx]);
    }
    const totalK = selected.reduce((sum, t) => sum + s.getKnowledgeByType(t), 0);
    const avgK = selected.length > 0 ? Math.floor(totalK / selected.length) : 0;
    const ability_avg = s.getAbilityAvg();
    const mental_idx = s.getMentalIndex();
    const difficulty_proxy = MOCK_CONTEST_DIFF_VALUES[diffIdx] || 30;
    
    const perf = sigmoid((ability_avg + avgK * 3.5) / 15.0);
    const stability = mental_idx / 100.0;
    const sigma = (100 - mental_idx) / 150.0 + 0.08;
    const random_factor = normal(0, sigma);
    const final_ratio = clamp(perf * stability * (1 + random_factor) * sigmoid((ability_avg + avgK * 3.5 - difficulty_proxy) / 10.0), 0, 1);
    
    total += clampInt(Math.floor(final_ratio * 100 / 10) * 10, 0, 100);
  }
  return total;
}

function computeOutingCostQuadratic(difficulty_choice, province_choice, participantCount){
  const DIFF_COST_PENALTY = {1:100, 2:300, 3:600};
  const base = (difficulty_choice === 2) ? OUTFIT_BASE_COST_INTERMEDIATE : 
               (difficulty_choice === 3) ? OUTFIT_BASE_COST_ADVANCED : 
               OUTFIT_BASE_COST_BASIC;
  const target = PROVINCES[province_choice] || {type: '普通省'};
  
  let adjustedBase = base;
  if (target.type === '强省') {
    adjustedBase = Math.floor(adjustedBase * STRONG_PROVINCE_COST_MULTIPLIER);
  } else if (target.type === '弱省') {
    adjustedBase = Math.floor(adjustedBase * WEAK_PROVINCE_COST_MULTIPLIER);
  }

  const n = Math.max(0, Number(participantCount || 0));
  const diffPenalty = DIFF_COST_PENALTY[difficulty_choice] || 100;

  try {
    const rep = (typeof game !== 'undefined' && game && typeof game.reputation === 'number') 
      ? clamp(game.reputation, 0, 100) 
      : 0;
    const raw = Math.max(0, Math.floor(adjustedBase + 18000 * n + diffPenalty));
    
  const maxDiscount = (typeof OUTFIT_REPUTATION_DISCOUNT !== 'undefined') ? OUTFIT_REPUTATION_DISCOUNT : 0.30;
  const multiplier = (typeof OUTFIT_REPUTATION_DISCOUNT_MULTIPLIER !== 'undefined') ? OUTFIT_REPUTATION_DISCOUNT_MULTIPLIER : 1.0;
  // 限制折扣最多为 50%，防止声誉过高导致免费
  const discount = Math.min(0.50, (rep / 100.0) * maxDiscount * multiplier);
  const finalCost = Math.max(0, Math.floor(raw * (1.0 - discount)));
    return finalCost;
  } catch (e) {
    console.error('computeOutingCostQuadratic error', e);
    return Math.max(0, Math.floor(adjustedBase + 20000 * n + diffPenalty));
  }
}

function outingTrainingWithSelection(difficulty_choice, province_choice, selectedNames, inspireTalents){
  const target = PROVINCES[province_choice];
  const __before = typeof __createSnapshot === 'function' ? __createSnapshot() : null;
  const selectedStudents = game.students.filter(s => s && s.active && selectedNames.includes(s.name));
  const participantCount = selectedStudents.length;
  let final_cost = computeOutingCostQuadratic(difficulty_choice, province_choice, participantCount);
  
  inspireTalents = inspireTalents || [];
  const talentInspireCost = inspireTalents.length * 12000;
  final_cost += talentInspireCost;

  try{
    let totalReduction = 0;
    const reductions = [];
    for(let s of selectedStudents){
      try{
        let results = null;
        if(s && typeof s.triggerTalents === 'function'){
          results = s.triggerTalents('outing_cost_calculate', { province: target.name, difficulty: difficulty_choice, participantCount });
        } else if(typeof window !== 'undefined' && window.TalentManager && typeof window.TalentManager.handleStudentEvent === 'function'){
          results = window.TalentManager.handleStudentEvent(s, 'outing_cost_calculate', { province: target.name, difficulty: difficulty_choice, participantCount });
        }
        if(Array.isArray(results)){
          for(const r of results){
            const res = r && r.result ? r.result : r;
            if(res && res.action === 'reduce_outing_cost' && typeof res.amount === 'number'){
              totalReduction += Number(res.amount) || 0;
              reductions.push({ student: s.name, amount: Number(res.amount), message: res.message });
            }
          }
        }
      }catch(e){ console.error('outing cost talent check error for', s && s.name, e); }
    }
    if(totalReduction > 0){
      const applied = Math.min(final_cost, Math.floor(totalReduction));
      final_cost = Math.max(0, final_cost - applied);
      try{ if(window.pushEvent) window.pushEvent({ name: '集训经费减免', description: `天赋导致集训费用减少 ¥${applied}（来自: ${reductions.map(r=>r.student+':'+'¥'+r.amount).join(', ')}）`, week: game.week }); }catch(e){}
      log(`集训经费减免：共 -¥${applied}（明细: ${reductions.map(r=>r.student+':'+'¥'+r.amount).join(', ')})`);
    }
  }catch(e){ console.error('collect outing cost reductions error', e); }

  if(!participantCount || game.budget < final_cost * COST_MULTIPLIER){ alert('经费不足，或没有可参训的队员。'); return false; }
  game.recordExpense(final_cost, `外出集训：${target.name}`);
  log(`外出集训：${target.name} (${target.type})，难度:${difficulty_choice}，参与人数:${participantCount}，费用 ¥${final_cost}`);

  const DIFFIDX_MAP = {1:0, 2:1, 3:4};
  const diffIdxForHidden = DIFFIDX_MAP[difficulty_choice] || 0;

  for(let s of selectedStudents){
    let hiddenScore = simulateHiddenMockScore(s, diffIdxForHidden);

    let knowledge_base = (difficulty_choice===2) ? OUTFIT_KNOWLEDGE_BASE_INTERMEDIATE : (difficulty_choice===3) ? OUTFIT_KNOWLEDGE_BASE_ADVANCED : OUTFIT_KNOWLEDGE_BASE_BASIC;
    let ability_base = (difficulty_choice===2) ? OUTFIT_ABILITY_BASE_INTERMEDIATE : (difficulty_choice===3) ? OUTFIT_ABILITY_BASE_ADVANCED : OUTFIT_ABILITY_BASE_BASIC;
    let pressure_gain = (difficulty_choice===2) ? OUTFIT_PRESSURE_INTERMEDIATE : (difficulty_choice===3) ? OUTFIT_PRESSURE_ADVANCED : OUTFIT_PRESSURE_BASIC;

    let knowledge_mult = target.trainingQuality || 1.0;
    let ability_mult = target.trainingQuality || 1.0;

    const DIFF_GAIN_PENALTY = {1:1.0, 2:1.0, 3:1.0};

    let knowledge_min = Math.floor(knowledge_base * knowledge_mult);
    let knowledge_max = Math.floor(knowledge_base * knowledge_mult * 1.8);
    let ability_min = ability_base * ability_mult;
    let ability_max = ability_base * ability_mult * 2.0;

    let scoreThreshold = 200;
    let mismatch = (hiddenScore < scoreThreshold);

    let knowledge_modifier = 1.0;
    let ability_modifier = 1.0;
    let pressure_multiplier = 1.0;
    if(mismatch){
      knowledge_modifier = 0.2;
      ability_modifier = 0.5;
      pressure_multiplier = 2.0;
    }

    const outfitEffectMult = (typeof OUTFIT_EFFECT_MULTIPLIER !== 'undefined' ? OUTFIT_EFFECT_MULTIPLIER : 1.0);
    const knowledge_gain = Math.round(uniformInt(knowledge_min, knowledge_max) * knowledge_modifier * outfitEffectMult * (Academy.built(6)?1.1:1) * game.trainingMultiplier(s) * (game.seasonMode === 'classic' ? 0.75 : 0.57));
    s.knowledge_ds += knowledge_gain; 
    s.knowledge_graph += knowledge_gain; 
    s.knowledge_string += knowledge_gain; 
    s.knowledge_math += knowledge_gain; 
    s.knowledge_dp += knowledge_gain;
    
    const ability_gain = uniform(ability_min, ability_max) * ability_modifier * outfitEffectMult * (Academy.built(6)?1.1:1) * game.trainingMultiplier(s) * (game.seasonMode === 'classic' ? 0.75 : 0.57);
    s.thinking = (s.thinking || 0) + ability_gain;
    s.coding = (s.coding || 0) + ability_gain;
    s.mental = Math.min(100, s.mental + ability_gain * 0.5);

    const pressure_delta = pressure_gain * pressure_multiplier * game.facilities.getDormPressureMultiplier() * 0.92 * PRESSURE_INCREASE_MULTIPLIER;
    s.pressure = Math.min(100, Number(s.pressure||0) + pressure_delta);
    s.comfort -= 10;

    s.triggerTalents?.('pressure_change', { source: 'outing', amount: pressure_delta, province: target?.name, difficulty_choice });
    s.triggerTalents?.('outing_finished', { province: target?.name, difficulty: difficulty_choice, knowledge_gain });
    s.hiddenMockScore = hiddenScore;

    try{
      if(typeof window !== 'undefined' && window.TalentManager && typeof window.TalentManager.tryAcquireTalent === 'function'){
        try{ window.TalentManager.tryAcquireTalent(s, 1.0); }catch(e){}
      }
    }catch(e){ console.error('outing_finished tryAcquireTalent error', e); }
    
    if(inspireTalents && inspireTalents.length > 0){
      for(const talentName of inspireTalents){
        if(Math.random() < 0.3){
          if(!s.talents.has(talentName)){
            s.talents.add(talentName);
            pushEvent({ 
              name: '天赋激发成功', 
              description: `${s.name} 在集训中获得了天赋「${talentName}」！`, 
              week: game.week 
            });
            log(`${s.name} 激发了天赋：${talentName}`);
          }
        }
      }
    }

    if(mismatch){
      const message = `这次集训与学生${s.name}实力不匹配，压力增加，收获减少`;
      pushEvent({ name: '集训不匹配', description: message, week: game.week });
    }
  }
  
  if(talentInspireCost > 0){
    log(`天赋激发费用：¥${talentInspireCost}（${inspireTalents.length}个天赋 × ¥12,000）`);
  }

  game.weeks_since_entertainment += 1;
  log("外出集训完成（1周）。");

  const __after = __createSnapshot?.();
  if(__before && __after) __summarizeSnapshot(__before, __after, `外出集训：${target.name} 难度${difficulty_choice}`);
  return true;
}

const KP_OPTIONS = [{id:1,name:"数据结构"},{id:2,name:"图论"},{id:3,name:"字符串"},{id:4,name:"数学"},{id:5,name:"动态规划"}];

function getSelfStudyGain(){
  return game.seasonMode === 'classic' ? 1.25 : 0.70;
}

function runSelfStudy(){
  if(hasPendingRequiredEvents()) return;
  const active = game.students.filter(s => s.active !== false);
  const distracted = [];
  for(const student of active){
    const chance = clamp(0.16 + student.pressure * 0.002, 0.16, 0.34);
    if(getRandom() < chance){
      distracted.push(student.name);
      continue;
    }
    Academy.trained(student);
    const gain = (Academy.built(1)?1.12:1) * getSelfStudyGain() * (student.sick_weeks > 0 ? 0.6 : 1) * game.trainingMultiplier(student);
    for(const {name} of KP_OPTIONS) student.addKnowledge(name, gain);
  }
  const description = !active.length ? '本周没有在队学生。' : distracted.length
    ? `${distracted.join('、')} 划水，自习收益为 0。` : '完成一周自习，五类知识均有少量提升。';
  pushEvent({name:'自习', description, week:game.week});
  safeWeeklyUpdate(1);
}

function getSchoolExchangeOffer(){
  const active = game.students.filter(s => s.active !== false).length;
  return {active, joint: 1100 + active * 470, host: 950 + active * 80,
    guests: 3 + game.week % 4, cap: 8, rate: 210 + Math.floor(game.reputation / 20) * 20};
}

function runSchoolExchange(kind){
  const offer = getSchoolExchangeOffer();
  const cost = kind === 'joint' ? offer.joint : offer.host;
  if(!offer.active || game.schoolExchange || game.awaitingAnnualIntake ||
    game.week < (game.nextExchangeWeek || 1) || game.budget < cost * COST_MULTIPLIER || hasPendingRequiredEvents()) return;

  const name = kind === 'joint' ? '联合集训' : '接待外校学员';
  const takenNames = game.students.map(student => student.name);
  const guests = Array.from({length: offer.guests}, () => {
    const name = generateUniqueName({existingNames: takenNames});
    takenNames.push(name);
    const ability = uniformInt(30, 78);
    return {name, initialAbility: ability, ability};
  });
  game.recordExpense(cost, name);
  game.schoolExchange = {kind, name, guests, startWeek: game.week, endWeek: game.week + 1,
    topics: shuffleArray([...KP_OPTIONS]).slice(0, 3).map(topic => topic.name), cap: offer.cap, rate: offer.rate};
  game.nextExchangeWeek = game.week + 5;
  pushEvent({name, description:`${guests.map(guest => guest.name).join('、')} 加入训练班，第 ${game.week + 1} 周结束后离班。`, week:game.week});
  safeWeeklyUpdate(1);
}

function advanceSchoolExchange(){
  const exchange = game.schoolExchange;
  if(!exchange || game.week < exchange.startWeek || game.week > exchange.endWeek) return;
  const team = game.students.filter(s => s.active !== false);
  const strength = team.reduce((sum, student) =>
    sum + student.getAbilityAvg() * (1 - student.pressure / 200) * (student.sick_weeks ? 0.65 : 1), 0) / Math.max(1, team.length);
  const peerStrength = exchange.guests.reduce((sum, guest) => sum + guest.ability, 0) / exchange.guests.length;
  const joint = exchange.kind === 'joint';

  for(const student of team){
    const sickFactor = student.sick_weeks > 0 ? 0.65 : 1;
    const gain = (joint ? clamp(peerStrength / 60, 0.7, 1.3) : 0.65) * game.seasonGrowth * sickFactor * game.trainingMultiplier(student);
    student.addThinking((joint ? 1.2 : 0.65) * gain);
    student.addCoding((joint ? 1.4 : 0.5) * gain);
    for(const topic of exchange.topics) student.addKnowledge(topic, (joint ? 1.6 : 1) * gain);
    student.pressure = clamp(student.pressure + (joint ? 4 : 2.5) * game.facilities.getDormPressureMultiplier() * PRESSURE_INCREASE_MULTIPLIER, 0, 100);
  }
  for(const guest of exchange.guests){
    const improvement = team.length ? Math.max(0, Math.round(uniform(-1, 1.5) + strength / 30)) : 0;
    guest.ability = Math.min(guest.initialAbility + exchange.cap, guest.ability + improvement);
  }

  if(game.week !== exchange.endWeek) return;
  const improvements = exchange.guests.map(guest => guest.ability - guest.initialAbility);
  const revenue = joint ? 0 : improvements.reduce((sum, gain) => sum + gain * exchange.rate, 0);
  game.schoolExchange = null;
  game.budget += revenue;
  if(!joint) game.lastGuestCamp = {week:game.week, improvements, revenue};
  const progress = exchange.guests.map((guest, index) => `${guest.name} +${improvements[index]}`).join('、');
  pushEvent({name:`${exchange.name}结营`, description:`客队已离班。客队进步：${progress}。${joint ? '' : `按实际进步结算 ¥${revenue.toLocaleString()}。`}`, week:game.week});
}

function checkRandomEvents(){
  if(window.EventManager && typeof window.EventManager.checkRandomEvents === 'function'){
    try {
      const compNow = (typeof competitions !== 'undefined') ? competitions.find(c => c.week === currWeek()) : null;
      const suppressOnce = game && game.suppressEventModalOnce;
      if(compNow || suppressOnce){
        const origShowEventModal = window.showEventModal;
        const origShowChoiceModal = window.showChoiceModal;
        try{
          window.showEventModal = function(evt){ try{ if(window.pushEvent) window.pushEvent(evt); }catch(e){} };
          window.EventManager.checkRandomEvents(game);
        }finally{
          window.showEventModal = origShowEventModal;
          window.showChoiceModal = origShowChoiceModal;
          if(suppressOnce){ try{ game.suppressEventModalOnce = false; }catch(e){} }
        }
      } else {
        window.EventManager.checkRandomEvents(game);
      }
      window.renderAll();
    }
    catch(e){ console.error('EventManager.checkRandomEvents error', e); }
  } else {
    console.warn('EventManager 未注册，跳过随机事件处理');
  }
  window.renderAll();
}

function weeklyUpdate(weeks=1){
  if(game.awaitingAnnualIntake) return;
  if(game.endless) weeks = Math.min(weeks, (game.schoolYear() + 1) * game.yearWeeks + 1 - game.week);
  try{
    if(hasPendingRequiredEvents()){
      const msg = '存在未处理的事件卡片，请先处理所有可选择的事件再进行回合推进。';
      console.log('weeklyUpdate blocked: pending required events');
      if(window.toastManager && typeof window.toastManager.show === 'function'){
        window.toastManager.show(msg, 'warning');
      } else {
        try{ alert(msg); }catch(e){}
      }
      return;
    }
  }catch(e){ /* ignore and continue if check fails */ }
  
  // 触发 week_start 事件
  try{
    for(let s of game.students){
      if(!s) continue;
      try{
        if(typeof s.triggerTalents === 'function'){
          s.triggerTalents('week_start', {});
        } else if(typeof window !== 'undefined' && window.TalentManager && typeof window.TalentManager.handleStudentEvent === 'function'){
          window.TalentManager.handleStudentEvent(s, 'week_start', {});
        }
      }catch(e){ console.error('triggerTalents week_start', e); }
    }
  }catch(e){ console.error('weeklyUpdate trigger week_start talents failed', e); }
  
  for(let s of game.students){
    if(!s || s.active === false) continue;
    if(s.sick_weeks > 0){
      s.sick_weeks--;
      if(s.talents && s.talents.has('自愈') && s.sick_weeks > 0){
        if(getRandom() < 0.30){
          s.sick_weeks = Math.max(0, s.sick_weeks - 1);
          window.pushEvent && window.pushEvent({
            name: '自愈',
            description: `${s.name} 的自愈能力发挥作用，病程额外减少1周`,
            week: game.week
          });
        }
      }
    }
  }
  
  for(let s of game.students){
  if(!s || s.active === false) continue;
    
    const personalComfort = getStudentComfort(s);
    let pressure_recovery = RECOVERY_RATE * (personalComfort/100.0) * weeks;
    
    if(s.talents && s.talents.has('乐天派')){
      pressure_recovery += 3 * weeks;
    }
    
    // 应用事件产生的临时压力修正值（在恢复之前）
    if(typeof s.pressure_modifier === 'number'){
      s.pressure = Math.min(100, Math.max(0, s.pressure + s.pressure_modifier));
      s.pressure_modifier = 0; // 放假后清除压力修正（已应用）
    }
    
    s.pressure = Math.max(0, s.pressure - pressure_recovery);
    s.pressure = Math.min(100, s.pressure);
  }
  for(let i=0;i<weeks;i++){
    Academy.advance();
    advanceSchoolExchange();
    const { income, expense, departedCoaches } = game.settleWeek();
    for(const grade of departedCoaches){
      pushEvent({name:'教练离任', description:`经费不足以支付工资，高${['一','二','三'][grade - 1]}教练已离任。`, week:game.week});
    }
    log(`[第 ${game.week} 周财务] 学校拨款 +¥${income.toLocaleString()}，周开支 −¥${expense.toLocaleString()}`);
    game.week++;
    if(game.awaitingAnnualIntake) syncSeasonSchedule(game);
    game.updateWeather();
    getWeeklyTaskChoices(game);
  }
  
  // 检查高二晋级链断裂自动退队（在周数推进后执行）
  try{
    const currentHalf = game.qualificationYear();
    // 只在第二年（高二）执行
    if(!game.endless && currentHalf === 1){
      // 如果正在国家集训队流程中，不触发晋级链断裂检查
      if(game.inNationalTeam === true || game.nationalTeamChoicePending === true){
        // 国家集训队期间不检查晋级链
      } else {
        // 检查当前是否在比赛周
        const isCompetitionWeek = Array.isArray(competitions) && competitions.some(c => c.week === game.week);
        
        if(!isCompetitionWeek){
          // 找到所有晋级链断裂的学生
          const qualificationLostStudents = [];
          
          for(let i = game.students.length - 1; i >= 0; i--){
            const s = game.students[i];
            if(!s || s.active === false) continue;
            
            // 获取学生的晋级状态
            let hasQualification = false;
            try{
              if(typeof getStudentQualificationStatus === 'function'){
                const qualInfo = getStudentQualificationStatus(s);
                hasQualification = qualInfo.hasQualification;
                
                // 特殊处理：如果已经没有下一场比赛了（所有比赛都完成），则认为有晋级资格
                if(!qualInfo.nextContest || qualInfo.nextContest === ''){
                  hasQualification = true;
                }
              }
            }catch(e){ 
              console.error('检查晋级资格失败:', e); 
              hasQualification = true; // 出错时保守处理，不退队
            }
            
            // 如果学生没有晋级资格，自动退队
            if(!hasQualification){
              qualificationLostStudents.push(s.name);
              s.active = false;
              s.retiredWeek = game.week;
              try{ if(typeof s.triggerTalents === 'function'){ s.triggerTalents('quit', { reason: 'qualification_lost' }); } }catch(e){}
            }
          }
          
          // 如果有学生因晋级链断裂退队，显示提示
          if(qualificationLostStudents.length > 0){
            const msg = `${qualificationLostStudents.join('、')} 因晋级链断裂自动退役（不消耗声誉）`;
            log(`[晋级链断裂] ${msg}`);
            pushEvent({ name:'晋级链断裂退队', description: msg, week: game.week });
            renderAll();
          }
        }
      }
    }
  }catch(e){ console.error('高二晋级链断裂检查失败:', e); }
  
  game.weeks_since_good_result += weeks;
  if(game.weeks_since_good_result > 12) game.had_good_result_recently = false;
  try{
    for(let s of game.students){
      if(!s) continue;
      try{
        if(typeof s.triggerTalents === 'function'){
          s.triggerTalents('week_end', {});
        } else if(typeof window !== 'undefined' && window.TalentManager && typeof window.TalentManager.handleStudentEvent === 'function'){
          window.TalentManager.handleStudentEvent(s, 'week_end', {});
        }
      }catch(e){ console.error('triggerTalents week_end/turn_end', e); }
    }
  }catch(e){ console.error('weeklyUpdate trigger talents failed', e); }

  if(game.awaitingAnnualIntake){
    saveGame(true);
    renderAll();
    queueMicrotask(() => {
      if(!document.getElementById('modal-root').childElementCount) showAnnualIntakeModal();
    });
    return;
  }

  checkRandomEvents();
  saveGame(true);
  if (checkAndTriggerEnding()) {
    return;
  }
  
  renderAll();
}

function safeWeeklyUpdate(weeks = 1) {
  if(game.awaitingAnnualIntake) return;
  try{
    if(hasPendingRequiredEvents()){
      const msg = '存在未处理的事件卡片，请先处理所有可选择的事件再进行回合推进。';
      console.log('safeWeeklyUpdate blocked: pending required events');
      if(window.toastManager && typeof window.toastManager.show === 'function'){
        window.toastManager.show(msg, 'warning');
      } else {
        try{ alert(msg); }catch(e){}
      }
      return;
    }
  }catch(e){ /* ignore and continue if check fails */ }
  try{
    if(window.__contest_live_modal_active){
      window.__deferred_week_advances = (window.__deferred_week_advances || 0) + Number(weeks || 0);
      console.log('safeWeeklyUpdate: contest modal active, deferring', weeks, 'weeks (total deferred:', window.__deferred_week_advances, ')');
      window.__deferred_week_adv_last = Date.now();
      return;
    }
  }catch(e){ /* ignore */ }
  
  if (checkAndTriggerEnding()) {
    return;
  }
  
  const current = currWeek();
  const next = competitions.find(c => c.week >= current && !game.completedCompetitions.has(game.competitionKey(c)));
  const advance = Math.min(weeks, next ? next.week - current : weeks);
  if(advance > 0) weeklyUpdate(advance);
}

function checkCompetitions(){
  const sorted = Array.isArray(competitions) ? competitions.slice().sort((a,b)=>a.week - b.week) : [];
  for(let comp of sorted){
  if(comp.week !== currWeek()) continue;
    const key = game.competitionKey(comp);
    if(game.completedCompetitions && game.completedCompetitions.has(key)){
      continue;
    }
    if(typeof window.holdCompetitionModalNew === 'function'){
      window.holdCompetitionModalNew(comp);
    } else {
      holdCompetitionModal(comp);
    }
    break;
  }
}

function checkAndTriggerEnding() {
  if(game.endless) return false;
  const activeStudentCount = Array.isArray(game.students) ? game.students.filter(s => s && s.active !== false).length : 0;
  try{ if(typeof window !== 'undefined' && window.__OI_DEBUG_ENDING) console.debug('[ENDING DEBUG] checkAndTriggerEnding activeStudentCount=', activeStudentCount, 'students=', game.students.map(s=>({name: s && s.name, active: s && s.active}))); }catch(e){}
  
  if (game.budget <= 0) {
    triggerGameEnding('经费不足');
    return true;
  }

  if (activeStudentCount === 0) {
    triggerGameEnding('无学生');
    return true;
  }
  
  if (game.week > game.seasonWeeks) {
    if(game.inNationalTeam === true || game.nationalTeamChoicePending === true) {
      console.log('[结算检测] 当前在国家集训队流程中或等待选择，暂不触发赛季结束');
      return false;
    }
    triggerGameEnding('赛季结束');
    return true;
  }
  
  return false;
}

function normalizeEndingReason(raw) {
  try{
    if(!raw) return '赛季结束';
    const s = String(raw).trim();
    if(s === '') return '赛季结束';
    
    if(s === 'AKIOI' || s === '👑 AKIOI') return 'AKIOI';
    if(s === '顶尖结局' || s === '🌟 顶尖结局') return '顶尖结局';
    
    const low = s.toLowerCase();
    if(low.includes('akioi')) return 'AKIOI';
    if(low.includes('顶尖')) return '顶尖结局';
    if(low.includes('budget') || low.includes('经费') || low.includes('money') || low.includes('fund')) return '经费不足';
    if(low.includes('无学生') || low.includes('all quit') || low.includes('所有学生') || low.includes('退队') || low.includes('崩溃')) return '无学生';
    if(low.includes('晋级链') || low.includes('晋级链断裂') || low.includes('chain') || low.includes('qualification')) return '晋级链断裂';
    if(low.includes('赛季') || low.includes('season')) return '赛季结束';
    if(low.includes('辞职') || low.includes('resign')) return '辞职';
    
    if(s === '无学生') return '无学生';
    if(s === '经费不足' || s === '经费耗尽') return '经费不足';
    if(s === '晋级链断裂') return '晋级链断裂';
    if(s === '辞职') return '辞职';
    
    return s;
  }catch(e){ return '赛季结束'; }
}

function resignUI(){
  const modalHtml = `
    <h3>确认辞职</h3>
    <div class="small" style="margin-top:12px; line-height:1.6;">
      你确定要辞职吗？<br/>
      辞职将立即结束本赛季并进行结算。<br/>
      此操作无法撤销。
    </div>
    <div class="modal-actions" style="margin-top:16px">
      <button class="btn btn-ghost" id="resign-cancel">取消</button>
      <button class="btn" id="resign-confirm" style="background: #ef4444; border-color: #dc2626;">确认辞职</button>
    </div>`;

  showModal(modalHtml);

  const cancelBtn = document.getElementById('resign-cancel');
  const confirmBtn = document.getElementById('resign-confirm');
  
  if(cancelBtn) cancelBtn.onclick = () => { 
    try{ closeModal(); }catch(e){} 
  };
  
  if(confirmBtn) confirmBtn.onclick = () => {
    try{
      closeModal();
      log("教练选择辞职，赛季提前结束");
      setTimeout(() => {
        triggerGameEnding('辞职');
      }, 100);
    }catch(e){ 
      console.error('resign confirm handler error', e); 
    }
  };
}

function triggerGameEnding(reason) {
  try {
    game.seasonEndTriggered = true;
    const normalized = reason;
    pushEvent({ 
      name: '游戏结束', 
      description: `游戏结束原因：${normalized}`, 
      week: game.week 
    });
    
    console.log('【DEBUG】 triggerGameEnding saving careerCompetitions:', game.careerCompetitions);
    if(typeof saveGame === 'function') {
      try{ console.debug('triggerGameEnding 将调用 saveGame(), oi_coach_save exists: ' + (localStorage.getItem('oi_coach_save') !== null)); }catch(e){}
      saveGame();
    }
  try{ console.debug('triggerGameEnding 设置 oi_coach_ending_reason = ' + normalized); }catch(e){}
  try{ sessionStorage.setItem('oi_coach_ending_reason', normalized); }catch(e){ console.warn('sessionStorage unavailable for ending_reason', e); }
  try{ localStorage.setItem('oi_coach_ending_reason', normalized); }catch(e){ /* ignore localStorage write failures */ }
    
    setTimeout(() => {
      try { 
  try{ console.debug('即将跳转到 end.html, oi_coach_save exists: ' + (localStorage.getItem('oi_coach_save') !== null) + ', length: ' + (localStorage.getItem('oi_coach_save') || '').length); }catch(e){}
        try{
          const payload = {
            oi_coach_save: (function(){ try{ return sessionStorage.getItem('oi_coach_save') || localStorage.getItem('oi_coach_save') || ''; }catch(e){ return localStorage.getItem('oi_coach_save') || ''; } })(),
            oi_coach_ending_reason: (function(){ try{ return sessionStorage.getItem('oi_coach_ending_reason') || localStorage.getItem('oi_coach_ending_reason') || ''; }catch(e){ return localStorage.getItem('oi_coach_ending_reason') || ''; } })()
          };
          try{ window.name = JSON.stringify(payload); }catch(e){}
        }catch(e){}
        window.location.href = 'end.html'; 
      } catch(e) { 
        console.error('Failed to navigate to end.html:', e); 
      }
    }, 100);
    
  } catch(e) {
    console.error('Failed to trigger game ending:', e);
  }
}

function checkEnding(){
  return " 等待结算";
}

function triggerBadEnding(reason){
  try{ pushEvent(reason || '所有学生已退队'); }catch(e){}
  try{ game.allQuitTriggered = true; }catch(e){}
}

function checkAllQuitAndTriggerBadEnding(){
  try{
    if(game && game.allQuitTriggered) return;
  const active_count = Array.isArray(game.students) ? game.students.filter(s => s && s.active !== false).length : 0;
    if(active_count === 0 && !game.endless){
      triggerBadEnding('所有学生已退队，项目失败（坏结局）');
    }
  }catch(e){ console.error('checkAllQuitAndTriggerBadEnding error', e); }
}

function evictSingle(idx){
  const student = game.students[idx];
  if(!student || student.active === false) return;
  try{ if(typeof window !== 'undefined' && window.__OI_DEBUG_ENDING) console.debug('[ENDING DEBUG] evictSingle called idx=', idx, 'student=', student.name, 'preActive=', student.active); }catch(e){}
  student.active = false;
  game.reputation -= EVICT_REPUTATION_COST;
  if(game.reputation < 0) game.reputation = 0;
  log(`劝退学生 ${student.name}，声誉 -${EVICT_REPUTATION_COST}`);
  renderAll();
  try{ 
    if(typeof window !== 'undefined' && window.__OI_DEBUG_ENDING) console.debug('[ENDING DEBUG] after evict, calling checkAndTriggerEnding()');
    checkAndTriggerEnding();
  }catch(e){}
}

// upgradeFacility 已迁移至 lib/facilities.js

// showFacilityUpgradeModal 已迁移至 lib/facilities.js

function rest1Week(){
  log("休息1周...");
  for(let s of game.students) if(s.active){ s.pressure = Math.max(0, s.pressure - uniform(16,36)); s.mental = Math.min(100, s.mental + uniform(0.4,1.6)); }
  safeWeeklyUpdate(1);
  renderAll();
}

function saveGame(silent = false){ 
  try{
    if(_globalRng && !_globalRng.useNative){
      game.randomState = { seed: _globalRng.seed, state0: _globalRng.state0, state1: _globalRng.state1 };
    }
    const saveData = JSON.parse(JSON.stringify(game, (key, value) => {
      if(value instanceof Set){
        return Array.from(value);
      }
      return value;
    }));
  const savedStr = JSON.stringify(saveData);
  try{ sessionStorage.setItem('oi_coach_save', savedStr); }catch(e){ console.warn('sessionStorage unavailable for save', e); }
  try{ sessionStorage.setItem('oi_coach_save_diag', savedStr); }catch(e){}
  try{ localStorage.setItem('oi_coach_save', savedStr); }catch(e){}
    try{
      const verify = localStorage.getItem('oi_coach_save');
      const len = verify ? verify.length : 0;
      const prefix = verify ? verify.slice(0, 200) : '';
      const suffix = verify ? verify.slice(Math.max(0, verify.length-200)) : '';

    }catch(e){ if(!silent) alert('DEBUG: saveGame 写入后校验失败: '+e.message); }
  }catch(e){ 
    if (!silent) {
      alert("保存失败："+e);
    }
    console.error("Save game failed:", e);
  }
}
function restoreGame(o){
  game = Object.assign(new GameState(), o);
  window.game = game;
  game.facilities = Object.assign(new Facilities(), o.facilities);
  if(o.facilities?.dorm !== undefined && o.facilities.fan === undefined){
    game.facilities.fan = Math.min(o.facilities.dorm, FACILITY_DEFS.fan.maxLevel);
    game.facilities.dorm = 0;
  }
  game.facilities.computer_room = 1;
  game.students = (o.students || []).map(saved => {
    const student = Object.assign(new Student(), saved);
    const talents = Array.isArray(saved.talents) ? saved.talents
      : Object.keys(saved.talents || {}).filter(key => saved.talents[key]);
    student.talents = new Set(talents);
    // 旧存档的缺失因子固定派生，读档时无需消耗比赛的随机序列。
    const seed = Array.from(student.name ?? '').reduce((value, char) =>
      (Math.imul(value, 31) + char.codePointAt(0)) >>> 0, 5381);
    const rng = new SeededRandom(seed);
    student.initializeFactors(() => rng.next());
    return student;
  });
  Academy.initialize();
  if(!game.awaitingAnnualIntake) retireSeniorStudents();
  const toSet = value => new Set(Array.isArray(value) ? value : Object.keys(value || {}).filter(key => value[key]));
  game.completedCompetitions = toSet(o.completedCompetitions);
  game.fundingIssued = toSet(o.fundingIssued);
  for(const year of new Set([...Object.keys(game.qualification).map(Number), 0, 1, game.qualificationYear()])){
    game.qualification[year] ||= {};
    for(const name of COMPETITION_ORDER){
      game.qualification[year][name] = toSet(game.qualification[year][name]);
    }
  }

  if(game.inNationalTeam && !o.nationalTeamCompetitions?.length){
    const noiWeek = buildSeasonSchedule(game.seasonMode).find(c => c.name === 'NOI' && c.week > game.yearWeeks).week;
    game.nationalTeamCompetitions = buildNationalTeamSchedule(noiWeek);
    if(game.nationalTeamResults?.ioiQualified?.length){
      game.nationalTeamCompetitions.push(buildIOICompetition(noiWeek + 5));
    }
  }
  syncSeasonSchedule(game);
  if(o.randomState){
    setRandomSeed(o.randomState.seed);
    _globalRng.state0 = o.randomState.state0;
    _globalRng.state1 = o.randomState.state1;
  }

  if(typeof collectHonours === 'function') game.achievements = collectHonours(game).unlocked;
  getWeeklyTaskChoices(game);
}

function silentLoad(){
  try{
    let raw = null;
    try{ raw = sessionStorage.getItem('oi_coach_save'); }catch(e){}
    if(!raw) raw = localStorage.getItem('oi_coach_save');
    if(!raw) return false;
    restoreGame(JSON.parse(raw));
    return true;
  }catch(e){
    console.error('载入存档失败', e);
    return false;
  }
}

function loadGame(){
  if(!silentLoad()){ alert('无可用存档'); return; }
  renderAll();
  alert('已载入存档');
}

function startFromStartPage(){
  let diff = parseInt(document.getElementById('start-diff').value);
  let provBtn = document.querySelector('#start-prov-grid .prov-btn.selected');
  let prov = provBtn ? parseInt(provBtn.dataset.val) : 1;
  // 兼容交互式地图：优先从隐藏input读取省份ID
  let mapProv = document.getElementById('start-prov');
  if(mapProv && mapProv.value){
    prov = parseInt(mapProv.value) || prov;
  }
  let count = clampInt(parseInt(document.getElementById('start-stu').value),3,10);
  
  try {
    sessionStorage.setItem('oi_game_active_session', 'true');
  } catch(e) {
    console.error('无法设置 sessionStorage:', e);
  }
  
  const mode = document.getElementById('start-mode').value;
  const url = `game.html?new=1&d=${diff}&p=${prov}&c=${count}&mode=${encodeURIComponent(mode)}&school=${document.getElementById("school-challenge").value}`;
  window.location.href = url;
}

// 能力区间相对省份与难度的基准值，知识区间相对新生的基础知识值。
const RECRUIT_TIERS = [
  {name: 'N',   odds: 44, medalBonus: -0.7, thinking: [-8, -5], coding: [-9, -5], mental: [-6, -4], knowledge: [0, 1],  talents: 1},
  {name: 'NR',  odds: 32, medalBonus: -0.1, thinking: [-4, -1], coding: [-4, -1], mental: [-3, -1], knowledge: [2, 3],  talents: 2},
  {name: 'SR',  odds: 17, medalBonus:  0.3, thinking: [0, 3],   coding: [0, 4],   mental: [0, 2],   knowledge: [4, 5],  talents: 3},
  {name: 'SSR', odds:  6, medalBonus:  0.4, thinking: [4, 7],   coding: [5, 8],   mental: [3, 5],   knowledge: [6, 8],  talents: 4},
  {name: 'UR',  odds:  1, medalBonus:  0.1, thinking: [8, 12],  coding: [9, 13],  mental: [6, 9],   knowledge: [9, 11], talents: 5}
];

function getRecruitmentOdds(state) {
  let medalPoints = 0;
  if(state.careerCompetitions.length){
    const {contests} = collectHonours(state);
    for(const [name, contest] of Object.entries(HONOUR_CONTESTS)){
      if(contest.labels !== MEDAL_LABELS) continue;
      for(const {gold, silver, bronze} of contests[name].values()){
        medalPoints += gold * 3 + silver * 2 + bronze;
      }
    }
  }
  if(state.schoolChallenge==='n' || state.schoolChallenge==='ur' && !state.schoolYear()){
    return RECRUIT_TIERS.map(t=>({...t,chance:t.name===state.schoolChallenge.toUpperCase()?100:0}));
  }
  const boost = Math.min(30, medalPoints+(state.campus?.[3]?5:0));
  return RECRUIT_TIERS.map(tier => ({...tier, chance: tier.odds + tier.medalBonus * boost}));
}

function createSchoolStudent(odds) {
  const {min, max} = getProvinceAbilityRange(game.province_id, game.difficulty);
  const name = generateUniqueName({region: game.province_name, existingNames: game.students.map(student => student.name)});
  const baseline = (min + max) / 2;
  const roll = range => range ? clampInt(baseline + uniformInt(...range), 0, 100)
    : clamp(normal(baseline, (max - min) / 2.5), 0, 100);
  let ticket = odds ? getRandom() * 100 : 0;
  const tier = odds?.find(card => (ticket -= card.chance) < 0) ?? odds?.at(-1);
  const student = new Student(name, roll(tier?.thinking), roll(tier?.coding), roll(tier?.mental));
  student.entryYear = game.schoolYear();
  if(!tier){
    window.TalentManager?.assignInitialTalent(student);
    return student;
  }
  student.recruitTier = tier.name;
  for(const {name: topic} of KP_OPTIONS) student.addKnowledge(topic, uniformInt(...tier.knowledge));
  window.TalentManager?.assignRecruitmentTalents(student, tier.talents);
  return student;
}

function setGradeCoach(grade, hired){
  if(game.awaitingAnnualIntake || !Number.isInteger(grade) || grade < 1 || grade > 3) return;
  if(hired){
    const hireCost = GRADE_COACH.hireCost * COST_MULTIPLIER;
    const hasStudents = game.students.some(student => student.active !== false && game.studentGrade(student) === grade);
    if(game.gradeCoaches[grade] || !hasStudents || game.budget < hireCost) return;
    game.recordExpense(GRADE_COACH.hireCost, '聘请年级教练');
    game.gradeCoaches[grade] = true;
  } else {
    delete game.gradeCoaches[grade];
  }
  saveGame(true);
  renderAll();
  closeModal();
  gradeCoachesUI();
}

function retireSeniorStudents(){
  const retiring = game.getRetiringStudents();
  for(const student of retiring){
    student.active = false;
    student.retiredWeek = game.week;
  }
  return retiring;
}

function confirmAnnualIntake(count, scholarship=false){
  if(!game.awaitingAnnualIntake || !Number.isInteger(count) || count < 1 || count > 8) return;
  game.annualIntake = count;
  const year = game.schoolYear();
  const retiring = retireSeniorStudents();
  game.qualification[year] = Object.fromEntries(COMPETITION_ORDER.map(name => [name, new Set()]));
  const odds = getRecruitmentOdds(game);
  const special = scholarship ? Academy.sign() : null;
  const rookies = [];
  for(let i = 0; i < game.annualIntake; i++){
    const student = createSchoolStudent(i===0 && special ? special : odds);
    if(i===0 && special) student.scholarship=true;
    game.students.push(student);
    student.triggerTalents('game_start', {});
    Academy.init(student);
    rookies.push(student);
  }
  game.lastIntakeYear = year;
  syncSeasonSchedule(game);
  const summary = `第 ${year + 1} 学年 · 新入队 ${rookies.map(student => `${student.name}（${student.recruitTier}）`).join('、')}${retiring.length ? ` · 升高三退役 ${retiring.map(s => s.name).join('、')}` : ''}`;
  pushEvent({name: '新学年', description: summary, week: game.week});
  closeModal();
  saveGame(true);
  checkRandomEvents();
  saveGame(true);
  showRecruitmentResults(rookies, `第 ${year + 1} 学年招生结果`);
}

function initGame(difficulty, province_choice, student_count, seasonMode = 'classic', allowRecruits = true, annualIntake, challenge){
  game = new GameState();
  if(challenge && Object.hasOwn(Academy.challenges,challenge)) game.schoolChallenge=challenge;
  game.seasonMode = Object.hasOwn(SEASON_MODES, seasonMode) ? seasonMode : 'classic';
  game.annualIntake = clampInt(Number(annualIntake) || student_count, 1, 8);
  syncSeasonSchedule(game);
  window.game = game;
  game.difficulty = clampInt(difficulty,1,3);
  let prov = PROVINCES[province_choice] || PROVINCES[1];
  game.province_id = province_choice;
  game.province_name = prov.name; game.province_type = prov.type; game.is_north = prov.isNorth; game.budget = getStartingBudget(prov.baseBudget, game.difficulty, student_count);
  // 使用 provinces.js 提供的 comfort 计算函数
  game.base_comfort = (typeof getProvinceBaseComfort === 'function') ? getProvinceBaseComfort(province_choice) : (prov.isNorth ? BASE_COMFORT_NORTH : BASE_COMFORT_SOUTH);
  // 气候关联：通过 climateKey 可在运行时查询 climate.js 数据
  try{ game.province_climate = prov.climateKey || null; }catch(e){ game.province_climate = null; }
  
  // 如果选择香港(14)或澳门(25)，设置使用繁体中文
  if (province_choice === 14 || province_choice === 25) {
    try {
      if (window.ChineseConverter) {
        window.ChineseConverter.setUseTraditionalChinese(true);
      }
    } catch (e) {
      console.error('设置繁体中文失败:', e);
    }
  }
  
  // 预留：应用省份初始设施加成
  try{ if(typeof applyProvinceInitialFacilities === 'function') applyProvinceInitialFacilities(game, province_choice); }catch(e){}
  
  let recruitedStudents = [];
  try {
    const recruitedData = !game.schoolChallenge && allowRecruits && sessionStorage.getItem('oi_recruited_students');
    if(recruitedData){
      recruitedStudents = JSON.parse(recruitedData);
      sessionStorage.removeItem('oi_recruited_students');
    }
  } catch(e) {
    console.error('Failed to load recruited students:', e);
  }
  
  const totalRecruitCost = recruitedStudents.reduce((sum, s) => sum + s.cost, 0);
  if (totalRecruitCost > 0) {
    game.recordExpense(totalRecruitCost, '招生费用');
  }
  
  game.initial_students = student_count;
  game.students = [];
  
  for(let recruited of recruitedStudents){
    const newStud = new Student(recruited.name, recruited.thinking, recruited.coding, recruited.mental);
    
    if(recruited.talents && recruited.talents.size > 0){
      for(let talentName of recruited.talents){
        newStud.addTalent(talentName);
      }
    } else {
      try{ if(window.TalentManager && typeof window.TalentManager.assignInitialTalent === 'function') window.TalentManager.assignInitialTalent(newStud); }catch(e){}
    }
    
    game.students.push(newStud);
    log(`对点招生：${recruited.name} 加入队伍`);
  }
  
  const odds = allowRecruits ? getRecruitmentOdds(game) : undefined;
  for(let i = 0; i < student_count; i++) game.students.push(createSchoolStudent(odds));
  for(const student of game.students) student.entryYear = 0;
  game.updateWeather();
  getWeeklyTaskChoices(game);

  // 触发 game_start 事件，让天赋系统可以在游戏开始时进行检查
  try{
    for(let s of game.students){
      if(!s) continue;
      try{
        if(typeof s.triggerTalents === 'function'){
          s.triggerTalents('game_start', {});
        } else if(typeof window !== 'undefined' && window.TalentManager && typeof window.TalentManager.handleStudentEvent === 'function'){
          window.TalentManager.handleStudentEvent(s, 'game_start', {});
        }
      }catch(e){ console.error('triggerTalents game_start', e); }
    }
  }catch(e){ console.error('initGame trigger game_start talents failed', e); }
  
  if(game.schoolChallenge==='poor') game.budget=3000;
  Academy.initialize();
  log("初始化完成，开始游戏！");
}

function initNoipChallenge(seed){
  setRandomSeed(seed);
  initGame(2, 11, NOIP_CHALLENGE.students, 'classic', false);
  game.noipChallenge = { seed };
  game.budget = NOIP_CHALLENGE.startingBudget;
  game.students.forEach((student, index) => {
    student.thinking += 12;
    student.coding += 18;
    student.pressure = index < 2 ? 72 - index * 6 : 25;
    for(const {name} of KP_OPTIONS) student.addKnowledge(name, 6);
    game.qualification[0]['CSP-S2'].add(student.name);
  });
  syncSeasonSchedule(game);
  getWeeklyTaskChoices(game);
}

window.onload = ()=>{
  if(window.EventManager && typeof window.EventManager.registerDefaultEvents === 'function'){
    try{
      window.EventManager.registerDefaultEvents({
        game: game,
        PROVINCES: PROVINCES,
        constants: {
          BASE_SICK_PROB: BASE_SICK_PROB,
          SICK_PROB_FROM_COLD_HOT: SICK_PROB_FROM_COLD_HOT,
          QUIT_PROB_BASE: QUIT_PROB_BASE,
          QUIT_PROB_PER_EXTRA_PRESSURE: QUIT_PROB_PER_EXTRA_PRESSURE,
          EXTREME_COLD_THRESHOLD: EXTREME_COLD_THRESHOLD,
          EXTREME_HOT_THRESHOLD: EXTREME_HOT_THRESHOLD
        },
        utils: { uniform: uniform, uniformInt: uniformInt, normal: normal, clamp: clamp, clampInt: clampInt },
        log: log
      });
    }catch(e){ console.error('registerDefaultEvents failed', e); }
  }
  
  if(window.TalentManager && typeof window.TalentManager.registerDefaultTalents === 'function'){
    try{
      window.TalentManager.registerDefaultTalents(game, { uniform, uniformInt, normal, clamp });
    }catch(e){ console.error('registerDefaultTalents failed', e); }
  }
  
  if(document.getElementById('action-train')){
    const qs = (function(){ try{ return new URLSearchParams(window.location.search); }catch(e){ return null; } })();
    if(qs && qs.get('new') === '1'){
      const diff = clampInt(parseInt(qs.get('d')||2),1,3);
      const prov = clampInt(parseInt(qs.get('p')||1),1,Object.keys(PROVINCES).length);
      const count = clampInt(parseInt(qs.get('c')||5),3,10);
      
      const isNoipChallenge = qs.get('challenge') === 'noip';
      const isDaily = qs.get('daily') === '1';
      const seed = qs.get('seed') ? parseInt(qs.get('seed')) : null;
      
      if(isNoipChallenge){
        initNoipChallenge(Number.isInteger(seed) && seed >= 0 ? seed : getDailyChallengeParams().seed);
      } else if(isDaily && seed !== null){
        if(typeof setRandomSeed === 'function'){
          setRandomSeed(seed);
          console.log(`[今日挑战] 种子已设置: ${seed}`);
        } else {
          console.warn('[今日挑战] setRandomSeed 函数未定义，种子设置失败');
        }
        initGame(diff, prov, count, 'classic', false);
        game.isDailyChallenge = true;
        game.dailyChallengeSeed = seed;
        try{
          const dailyDate = sessionStorage.getItem('oi_daily_challenge_date');
          if(dailyDate) game.dailyChallengeDate = dailyDate;
        }catch(e){}
        console.log(`[今日挑战] 游戏初始化完成，省份: ${prov}, 种子: ${seed}`);
      } else {
        if(typeof setRandomSeed === 'function'){
          setRandomSeed(null);
        }
        const id=qs.get('school');
        const mode=['dynasty','school'].includes(id)?'endless':id==='solo' && qs.get('mode')==='endless'?'calendar':qs.get('mode');
        initGame(diff, prov, id==='solo'?1:id==='ur'?5:count, mode, true, qs.get('intake'),id);
      }
      
      saveGame(true);
      history.replaceState(null, '', 'game.html');
    } else {
      const ok = silentLoad();
      if(!ok){ window.location.href = 'start.html'; return; }
    }
    
    document.getElementById('action-train').onclick = () => trainStudentsUI();
    document.getElementById('action-study').onclick = selfStudyUI;
    document.getElementById('action-exchange').onclick = schoolExchangeUI;
    document.getElementById('annual-intake-open').onclick = showAnnualIntakeModal;
    document.getElementById('action-entertain').onclick = ()=>{ entertainmentUI(); };
    document.getElementById('action-mock').onclick = ()=>{ holdMockContestUI(); };
    document.getElementById('action-outing').onclick = ()=>{ outingTrainingUI(); };
    document.getElementById('action-upgrade-facilities').onclick = showFacilityUpgradeModal;
    document.getElementById('academy-open').onclick=()=>Academy.open();
    document.getElementById('action-review').onclick=Academy.review;
    document.getElementById('action-grade-coach').onclick = gradeCoachesUI;
    document.getElementById('action-resign').onclick = ()=>{ resignUI(); };
    
    document.querySelectorAll('.btn.upgrade').forEach(b => {
      b.onclick = (e) => {
        const fac = b.dataset.fac;
        if(fac) upgradeFacility(fac);
      };
    });
    const actionEvictBtn = document.getElementById('action-evict');
    if(actionEvictBtn) actionEvictBtn.onclick = ()=>{ evictStudentUI(); };
    
    // showFacilityUpgradeModal 已在 lib/facilities.js 中暴露到全局
    // 暴露压力预计算函数到全局作用域
    window.calculateTrainingPressure = calculateTrainingPressure;
    
    renderAll();

    if(game.awaitingAnnualIntake){
      showAnnualIntakeModal();
      return;
    }
    if(game.noipChallenge && typeof game.noipChallenge.success === 'boolean'){
      triggerGameEnding(game.noipChallenge.success ? 'NOIP 冲刺达成' : 'NOIP 冲刺未达成');
      return;
    }
    if(game.inNationalTeam && game.pendingIOIQualificationCheck){
      game.pendingIOIQualificationCheck = false;
      window.calculateNationalTeamQualification();
      return;
    }
    if(game.inNationalTeam && game.pendingIOIResultsCheck){
      game.pendingIOIResultsCheck = false;
      window.calculateIOIResults();
      return;
    }
    const lastContest = game.careerCompetitions.at(-1);
    if(!game.inNationalTeam && !game.seasonEndTriggered && lastContest?.name === 'NOI'
      && lastContest.week === game.week && game.declinedNationalTeamWeek !== game.week){
      const gold = lastContest.entries.filter(entry => entry.medal === 'gold');
      if(gold.length){
        const {maxScore} = competitions.find(c => c.name === 'NOI' && c.week === game.week);
        game.nationalTeamChoicePending = true;
        window.showNationalTeamChoice(gold.map(entry => ({name: entry.name, total: entry.score})),
          maxScore, lastContest.passLine ?? maxScore * NOI_GOLD_THRESHOLD);
      }
    }

    if(qs?.get('new') === '1' && !game.noipChallenge){
      const startTutorial = () => setTimeout(() => window.tutorialManager?.start(), 500);
      const recruits = game.students.filter(student => student.recruitTier);
      if(recruits.length) showRecruitmentResults(recruits, '首届招生结果', startTutorial);
      else startTutorial();
    }
  } else {
    // not index page: do nothing. start.html will call renderStartPageUI; end.html will call renderEndSummary.
  }
};
