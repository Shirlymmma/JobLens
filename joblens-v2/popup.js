// popup.js — JobLens v2

// ═══════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════
const DIMS = [
  { id:'skills',  icon:'🎯', name:'技能匹配',     weight:25 },
  { id:'exp',     icon:'📋', name:'经历相关度',    weight:25 },
  { id:'reqs',    icon:'✅', name:'基础要求达标',  weight:20 },
  { id:'career',  icon:'🚀', name:'职业发展契合',  weight:15 },
  { id:'soft',    icon:'🤝', name:'软技能匹配',    weight:10 },
  { id:'edu',     icon:'🎓', name:'教育背景',      weight:5  },
];

const PRESETS = {
  default:   { skills:25, exp:25, reqs:20, career:15, soft:10, edu:5 },
  fast:      { skills:30, exp:30, reqs:25, career:5,  soft:5,  edu:5 },
  direction: { skills:15, exp:15, reqs:15, career:35, soft:15, edu:5 },
  pivot:     { skills:35, exp:10, reqs:20, career:25, soft:5,  edu:5 },
};

const LOAD_STEPS = [
  '读取职位描述...',
  '比对技能要求...',
  '评估经历相关性...',
  '分析职业契合度...',
  '生成公司简介...',
  '综合打分中...',
];

// ═══════════════════════════════════
// STATE
// ═══════════════════════════════════
let state = {
  profile: {
    name:'', edu:'', years:'', goal:'', preferences:'',
    skills:[], experiences:[], projects:[],
  },
  weights: { ...PRESETS.default },
  apiKey: '',
  autoAnalyze: false,
  sponsorHighlight: true,
  showSalary: true,
  history: [],
  currentJob: null,
};

// ═══════════════════════════════════
// INIT
// ═══════════════════════════════════
document.addEventListener('DOMContentLoaded', async () => {
  await loadStorage();
  setupHeader();
  setupTabs();
  setupProfilePanel();
  setupWeights();
  setupAnalyze();
  renderHistory();
  checkWarnings();
  updateAvatarInitials();
  tryDetectJobAndRestoreCache();
});

// ═══════════════════════════════════
// STORAGE
// ═══════════════════════════════════
function loadStorage() {
  return new Promise(resolve => {
    chrome.storage.local.get(['profile','weights','apiKey','autoAnalyze','sponsorHighlight','showSalary','history','cachedResult','cachedJobUrl','cachedTitle','cachedCompany'], d => {
      if (d.profile)          state.profile          = { ...state.profile, ...d.profile };
      if (d.weights)          state.weights          = { ...state.weights, ...d.weights };
      if (d.apiKey)           state.apiKey           = d.apiKey;
      if (d.autoAnalyze != null)      state.autoAnalyze      = d.autoAnalyze;
      if (d.sponsorHighlight != null) state.sponsorHighlight = d.sponsorHighlight;
      if (d.showSalary != null)       state.showSalary       = d.showSalary;
      if (d.history)       state.history      = d.history;
      if (d.cachedResult)  state.cachedResult = d.cachedResult;
      if (d.cachedJobUrl)  state.cachedJobUrl = d.cachedJobUrl;
      if (d.cachedTitle)   state.cachedTitle  = d.cachedTitle;
      if (d.cachedCompany) state.cachedCompany= d.cachedCompany;
      resolve();
    });
  });
}

function saveStorage() {
  chrome.storage.local.set({
    profile: state.profile,
    weights: state.weights,
    apiKey:  state.apiKey,
    autoAnalyze:      state.autoAnalyze,
    sponsorHighlight: state.sponsorHighlight,
    showSalary:       state.showSalary,
    history:          state.history,
    cachedResult:     state.cachedResult,
    cachedJobUrl:     state.cachedJobUrl,
    cachedTitle:      state.cachedTitle,
    cachedCompany:    state.cachedCompany,
  });
}

// ═══════════════════════════════════
// HEADER
// ═══════════════════════════════════
function setupHeader() {
  document.getElementById('btn-profile').addEventListener('click', openProfile);
  document.getElementById('btn-history').addEventListener('click', () => switchTab('history'));
  document.getElementById('close-profile').addEventListener('click', closeProfile);
}

function openProfile() {
  populateProfileFields();
  document.getElementById('profile-panel').classList.add('open');
}
function closeProfile() {
  document.getElementById('profile-panel').classList.remove('open');
  // Re-try detection in case content.js has finished loading since popup opened
  tryDetectJobAndRestoreCache();
}

function updateAvatarInitials() {
  const name = state.profile.name || '';
  const initials = name.split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase() || '?';
  document.getElementById('btn-profile').textContent    = initials;
  document.getElementById('p-avatar-big').textContent  = initials;
  document.getElementById('p-name-display').textContent = name || '未填写';
  document.getElementById('p-role-display').textContent = state.profile.edu || '点击下方填写简历';
}

// ═══════════════════════════════════
// TABS
// ═══════════════════════════════════
function setupTabs() {
  document.querySelectorAll('.tab').forEach(t => {
    t.addEventListener('click', () => switchTab(t.dataset.tab));
  });
}
function switchTab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  document.getElementById('panel-' + name).classList.add('active');
}

// ═══════════════════════════════════
// WARNINGS
// ═══════════════════════════════════
function checkWarnings() {
  const noKey    = !state.apiKey;
  const noResume = !state.profile.name && !state.profile.experiences.length && !state.profile.skills.length;
  document.getElementById('api-warn').style.display    = noKey    ? 'block' : 'none';
  document.getElementById('resume-warn').style.display = noResume ? 'block' : 'none';
  document.getElementById('goto-api').onclick    = openProfile;
  document.getElementById('goto-resume').onclick = openProfile;
}

// ═══════════════════════════════════
// JOB DETECTION
// ═══════════════════════════════════
function tryDetectJobAndRestoreCache() {
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    const tab = tabs[0];
    if (!tab) { restoreCachedResultIfAny(''); return; }
    const url = tab.url || '';

    const isLinkedIn  = url.includes('linkedin.com');
    const isGlassdoor = url.includes('glassdoor.com');
    const isHandshake = url.includes('handshake.com') || url.includes('joinhandshake.com');
    if (!isLinkedIn && !isGlassdoor && !isHandshake) {
      restoreCachedResultIfAny(url);
      return;
    }

    const siteName = isLinkedIn ? 'LinkedIn' : isGlassdoor ? 'Glassdoor' : 'Handshake';

    function applyJobData(resp) {
      if (!resp) return false;
      const hasDesc = resp.description && resp.description.length > 100;
      state.currentJob = resp;
      document.getElementById('det-site').textContent  = resp.site || siteName;
      document.getElementById('det-title').textContent = resp.title || siteName + ' 职位';
      document.getElementById('det-meta').textContent  = [resp.company, resp.location].filter(Boolean).join(' · ');
      document.getElementById('detected-job').style.display = 'block';
      document.getElementById('manual-area').style.display  = hasDesc ? 'none' : 'block';
      if (hasDesc) {
        // Only restore cache if it's exactly the same job URL
        const sameJob = state.cachedJobUrl && url === state.cachedJobUrl;
        if (state.cachedResult && sameJob) {
          restoreCachedResult();
        } else if (state.autoAnalyze) {
          document.getElementById('analyze-btn').click();
        }
      }
      return hasDesc;
    }

    // Inject content.js first, then retry with increasing delays
    // LinkedIn/Handshake are SPAs — DOM takes time to render
    function injectAndRetry() {
      chrome.scripting.executeScript(
        { target: { tabId: tab.id }, files: ['content.js'] },
        () => {
          if (chrome.runtime.lastError) {
            restoreCachedResultIfAny(url);
            return;
          }
          // Retry at 500ms, 2s, 5s — covers both fast and slow page loads
          const delays = [500, 2000, 5000];
          let attempt = 0;

          function attempt_scrape() {
            chrome.tabs.sendMessage(tab.id, { action: 'getJobData' }, resp => {
              if (chrome.runtime.lastError) return;
              const ok = applyJobData(resp);
              if (!ok && attempt < delays.length - 1) {
                attempt++;
                setTimeout(attempt_scrape, delays[attempt]);
              } else if (!ok) {
                // All retries exhausted — show manual area
                document.getElementById('det-site').textContent  = siteName;
                document.getElementById('det-title').textContent = 'JD 未能自动读取';
                document.getElementById('detected-job').style.display = 'block';
                document.getElementById('manual-area').style.display  = 'block';
                const lbl = document.querySelector('#manual-area .sec-label');
                if (lbl) lbl.textContent = '请手动粘贴职位描述';
                restoreCachedResultIfAny(url);
              }
            });
          }
          setTimeout(attempt_scrape, delays[0]);
        }
      );
    }

    // First: try existing content script
    chrome.tabs.sendMessage(tab.id, { action: 'getJobData' }, resp => {
      if (!chrome.runtime.lastError && resp && applyJobData(resp)) return;
      // Not ready yet — inject and retry
      injectAndRetry();
    });
  });
}


function restoreCachedResultIfAny(currentUrl) {
  if (!state.cachedResult) return;
  // Restore if: same URL, or no URL mismatch (manual paste scenario)
  const sameUrl = state.cachedJobUrl && currentUrl && currentUrl.includes(state.cachedJobUrl);
  const noUrl   = !state.cachedJobUrl;
  if (sameUrl || noUrl) {
    restoreCachedResult();
  }
}

function restoreCachedResult() {
  if (!state.cachedResult) return;
  hide('idle-state');
  window._lastResult  = state.cachedResult;
  window._lastTitle   = state.cachedTitle;
  window._lastCompany = state.cachedCompany;
  renderResult(state.cachedResult, state.cachedTitle, state.cachedCompany);
  // Show a subtle "restored" indicator
  const btn = document.getElementById('reanalyze-btn');
  if (btn) btn.textContent = '↩ 重新分析（当前为缓存结果）';
}

// ═══════════════════════════════════
// ANALYZE
// ═══════════════════════════════════
function setupAnalyze() {
  document.getElementById('analyze-btn').addEventListener('click', runAnalysis);
  document.getElementById('reanalyze-btn').addEventListener('click', resetAnalyze);
  document.getElementById('cl-gen-btn').addEventListener('click', generateCoverLetter);
  document.getElementById('ro-gen-btn').addEventListener('click', generateResumeOptimization);
  document.getElementById('cl-copy-btn').addEventListener('click', copyCoverLetter);
}

async function runAnalysis() {
  if (!state.apiKey) { openProfile(); return; }

  const jd      = state.currentJob?.description || document.getElementById('m-jd').value.trim();
  const title   = state.currentJob?.title   || document.getElementById('m-title').value.trim();
  const company = state.currentJob?.company || document.getElementById('m-company').value.trim();

  if (!jd || jd.length < 100) {
    alert('职位描述内容太少或未读取到（当前长度：' + jd.length + ' 字符）\n\n请尝试：\n1. 等页面完全加载后再点分析\n2. 或手动复制 JD 粘贴到下方文本框');
    hide('loading-state'); show('idle-state');
    document.getElementById('analyze-btn').disabled = false;
    return;
  }

  hide('idle-state'); hide('result-state'); show('loading-state');
  document.getElementById('analyze-btn').disabled = true;

  let stepIdx = 0;
  const stepIv = setInterval(() => {
    document.getElementById('load-sub').textContent = LOAD_STEPS[stepIdx % LOAD_STEPS.length];
    stepIdx++;
  }, 800);

  try {
    const result = await callGemini(buildAnalysisPrompt(jd, title, company));
    clearInterval(stepIv);
    renderResult(result, title, company);
    saveToHistory(result, title, company);
  } catch (err) {
    clearInterval(stepIv);
    hide('loading-state'); show('idle-state');
    document.getElementById('analyze-btn').disabled = false;
    alert('分析失败：' + err.message + '\n\n请检查 API Key 是否正确（点击右上角头像 → 功能偏好）');
  }
}

async function runAnalysisWithFeedback(feedback) {
  if (!state.apiKey) { openProfile(); return; }
  const jd      = state.currentJob?.description || document.getElementById('m-jd').value.trim();
  const title   = window._lastTitle   || state.currentJob?.title   || '';
  const company = window._lastCompany || state.currentJob?.company || '';
  if (!jd) { alert('找不到职位描述，请重新打开职位页面'); return; }

  // Close feedback panel, show loading
  document.getElementById('feedback-body').style.display = 'none';
  hide('result-state'); hide('idle-state'); show('loading-state');
  document.getElementById('load-sub').textContent = '根据你的反馈重新分析...';

  try {
    const result = await callGemini(buildAnalysisPromptWithFeedback(jd, title, company, feedback, window._lastResult));
    renderResult(result, title, company);
    saveToHistory(result, title, company);
  } catch (err) {
    hide('loading-state'); show('result-state');
    alert('重新分析失败：' + err.message);
  }
}

function buildAnalysisPromptWithFeedback(jd, title, company, feedback, prevResult) {
  const prevScores = prevResult?.dims
    ? Object.entries(prevResult.dims).map(([k, v]) => `${k}: ${v.score}分`).join(', ')
    : '无';
  return buildAnalysisPrompt(jd, title, company) + `

═══ 用户反馈（请根据此反馈修正你的分析）═══
用户认为上次分析（${prevScores}）有误：
"${feedback}"

请重新认真评估，根据用户的反馈调整相关维度的分数和reason，给出更准确的结果。`;
}

function resetAnalyze() {
  hide('result-state'); show('idle-state');
  document.getElementById('analyze-btn').disabled = false;
  document.getElementById('reanalyze-btn').textContent = '↩ 重新分析';
  // Clear cache so fresh analysis is triggered
  state.cachedResult  = null;
  state.cachedJobUrl  = '';
  state.cachedTitle   = '';
  state.cachedCompany = '';
  saveStorage();
  // Reset tools
  ['cl','ro'].forEach(id => {
    document.getElementById(id+'-toggle').classList.remove('open');
    document.getElementById(id+'-body').classList.remove('open');
  });
  document.getElementById('cl-output').style.display  = 'none';
  document.getElementById('cl-gen-btn').style.display = 'block';
  document.getElementById('ro-points').style.display  = 'none';
  document.getElementById('ro-gen-btn').style.display = 'block';
}

// ═══════════════════════════════════
// RENDER RESULT
// ═══════════════════════════════════
function renderResult(r, title, company) {
  hide('loading-state'); show('result-state');

  // Recalculate total with current weights
  let total = 0;
  DIMS.forEach(d => total += (r.dims?.[d.id]?.score ?? 0) * (state.weights[d.id] / 100));
  total = Math.round(total);

  // Score + color
  const hero = document.getElementById('score-hero');
  hero.className = 'score-hero ' + (total >= 75 ? 'hi' : total >= 55 ? 'md' : 'lo');
  animateScore(total);

  // Verdict
  const vEl = document.getElementById('verdict');
  if (total >= 75) { vEl.textContent = '✅ 推荐申请 · 高度契合';      vEl.className = 'verdict good'; }
  else if (total >= 55) { vEl.textContent = '⚡ 可以尝试 · 存在差距'; vEl.className = 'verdict ok'; }
  else { vEl.textContent = '⚠️ 匹配度偏低 · 谨慎考虑';               vEl.className = 'verdict low'; }

  // Sponsor
  const sp = document.getElementById('sponsor-badge');
  if (r.sponsor === 'yes') {
    sp.textContent = '✅ ' + (r.sponsorDetail || '明确接受');
    sp.className = 'sp-yes';
  } else if (r.sponsor === 'no') {
    sp.textContent = '❌ ' + (r.sponsorDetail || '不接受 Sponsor');
    sp.className = 'sp-no';
  } else {
    sp.textContent = '⚠️ 未提及，请自行确认';
    sp.className = 'sp-unkn';
  }

  // Dimensions
  const dimList = document.getElementById('dim-list');
  dimList.innerHTML = '';
  DIMS.forEach((d, i) => {
    const data  = r.dims?.[d.id] || { score:0, reason:'无数据' };
    const score = data.score;
    const lv    = score >= 75 ? 'hi' : score >= 55 ? 'md' : 'lo';
    const el    = document.createElement('div');
    el.className = 'dim-item';
    el.innerHTML = `
      <div class="dim-hdr">
        <span class="dim-icon">${d.icon}</span>
        <span class="dim-name">${d.name}</span>
        <span class="dim-sc">${score}<span class="dim-wt">%</span></span>
      </div>
      <div class="bar-track"><div class="bar-fill ${lv}" id="bar-${d.id}" style="width:0%"></div></div>
      <div class="dim-reason">${data.reason}</div>
    `;
    el.addEventListener('click', () => el.classList.toggle('open'));
    dimList.appendChild(el);
    setTimeout(() => { const b = document.getElementById('bar-' + d.id); if (b) b.style.width = score + '%'; }, 80 + i * 70);
  });

  // Warnings
  const wc = document.getElementById('warn-card');
  if (r.warnings?.length) {
    document.getElementById('warn-text').innerHTML =
      '<strong>以下 must-have 要求可能不满足：</strong><br>' + r.warnings.map(w => '· ' + w).join('<br>');
    wc.style.display = 'flex';
  } else {
    wc.style.display = 'none';
  }

  // AI summary
  document.getElementById('ai-body').textContent = r.aiSummary || '—';
  const recoList = document.getElementById('reco-list');
  recoList.innerHTML = '';
  (r.recommendations || []).forEach((rec, i) => {
    const cls = ['a','b','c'][i % 3];
    const icons = ['🎯','📋','✍️'];
    const el = document.createElement('div');
    el.className = 'reco-item';
    el.innerHTML = `<div class="reco-dot ${cls}">${icons[i % 3]}</div><span>${rec}</span>`;
    recoList.appendChild(el);
  });

  // Company
  document.getElementById('co-logo').textContent  = (r.companyName || company || '?')[0].toUpperCase();
  document.getElementById('co-name').textContent  = r.companyName  || company || '—';
  document.getElementById('co-sub').textContent   = r.companyType  || '—';
  const pillsEl = document.getElementById('co-pills');
  pillsEl.innerHTML = '';
  (r.companyPills || []).forEach(p => {
    const span = document.createElement('span');
    span.className = 'cpill';
    span.textContent = p;
    pillsEl.appendChild(span);
  });
  document.getElementById('co-desc').textContent = r.companyDesc || '—';

  // JD Summary sections
  const sumCard = document.getElementById('summary-card');
  sumCard.innerHTML = '';
  const sections = [
    { key: 'sumResponsibilities', label: '核心职责' },
    { key: 'sumRequirements',     label: '硬性要求' },
    { key: 'sumBonuses',          label: '加分项'   },
    { key: 'sumCulture',          label: '团队文化' },
    { key: 'sumSalary',           label: '薪资参考' },
  ];
  sections.forEach(s => {
    if (!r[s.key]) return;
    const sec = document.createElement('div');
    sec.className = 'sum-sec';
    sec.innerHTML = `<div class="sum-sec-title">${s.label}</div>${r[s.key]}`;
    sumCard.appendChild(sec);
  });

  // Job nature card (after JD summary)
  const sumCard2 = document.getElementById('summary-card');
  // Prepend job nature section if available
  if (r.jobNature || r.topRequirements?.length) {
    const natureDiv = document.createElement('div');
    natureDiv.className = 'sum-sec';
    natureDiv.style.cssText = 'background:var(--purple-l);border:1px solid var(--purple-b);border-radius:6px;padding:10px;margin-bottom:10px';
    let natureHTML = '';
    if (r.jobLevel) {
      natureHTML += `<div style="font-size:10px;font-weight:600;color:var(--purple);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">岗位性质 · ${r.jobLevel}</div>`;
    } else {
      natureHTML += `<div style="font-size:10px;font-weight:600;color:var(--purple);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">岗位性质</div>`;
    }
    if (r.jobNature) {
      natureHTML += `<div style="font-size:11px;color:var(--text2);line-height:1.65;margin-bottom:8px">${r.jobNature}</div>`;
    }
    if (r.topRequirements?.length) {
      natureHTML += `<div style="font-size:10px;font-weight:600;color:var(--purple);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">核心门槛要求</div>`;
      natureHTML += r.topRequirements.map(req =>
        `<div style="display:flex;align-items:flex-start;gap:6px;font-size:11px;color:var(--text2);margin-bottom:4px;line-height:1.5">
          <span style="color:var(--purple);flex-shrink:0;margin-top:1px">▸</span><span>${req}</span>
        </div>`
      ).join('');
    }
    natureDiv.innerHTML = natureHTML;
    sumCard2.insertBefore(natureDiv, sumCard2.firstChild);
  }

  // Feedback button — lets user tell AI what's wrong and re-analyze
  const feedbackWrap = document.getElementById('feedback-wrap');
  if (feedbackWrap) feedbackWrap.remove();
  const fb = document.createElement('div');
  fb.id = 'feedback-wrap';
  fb.style.cssText = 'margin-top:8px';
  fb.innerHTML = `
    <button id="feedback-toggle" style="width:100%;display:flex;align-items:center;justify-content:space-between;padding:9px 12px;background:var(--surface);border:1px solid var(--border);border-radius:6px;cursor:pointer;font-size:12px;font-weight:500;color:var(--text2);font-family:inherit;transition:all .15s">
      <span>💬 &nbsp;分析结果不准确？告诉 AI</span><span style="font-size:11px;color:var(--muted)">▾</span>
    </button>
    <div id="feedback-body" style="display:none;padding:10px 12px;background:var(--amber-l);border:1px solid var(--amber-b);border-top:none;border-radius:0 0 6px 6px">
      <div style="font-size:11px;color:var(--text2);margin-bottom:7px;line-height:1.5">描述哪里不对，AI 会根据你的反馈重新修正分析：</div>
      <textarea id="feedback-text" style="width:100%;padding:7px 9px;background:var(--bg);border:1px solid var(--amber-b);border-radius:6px;font-size:11px;font-family:inherit;color:var(--text);outline:none;resize:vertical;line-height:1.5" rows="3" placeholder="例如：我有 3 年相关经验，经历维度分太低了；或：职业发展方向评估有误，我其实想转行..."></textarea>
      <button id="feedback-submit" style="margin-top:7px;padding:6px 14px;background:var(--amber);color:#fff;border:none;border-radius:6px;font-size:11px;font-weight:500;font-family:inherit;cursor:pointer">重新分析（含反馈）</button>
    </div>
  `;
  document.getElementById('result-state').insertBefore(fb, document.getElementById('reanalyze-btn'));

  document.getElementById('feedback-toggle').addEventListener('click', () => {
    const body = document.getElementById('feedback-body');
    const isOpen = body.style.display !== 'none';
    body.style.display = isOpen ? 'none' : 'block';
    document.getElementById('feedback-toggle').style.borderRadius = isOpen ? '6px' : '6px 6px 0 0';
  });
  document.getElementById('feedback-submit').addEventListener('click', () => {
    const feedback = document.getElementById('feedback-text').value.trim();
    if (!feedback) { alert('请先描述哪里不准确'); return; }
    runAnalysisWithFeedback(feedback);
  });

  // Store for cover letter / resume opt generation
  window._lastResult  = r;
  window._lastTitle   = title;
  window._lastCompany = company;
}

function animateScore(target) {
  let cur = 0;
  const el = document.getElementById('score-num');
  const iv = setInterval(() => {
    cur = Math.min(cur + target / 28, target);
    el.innerHTML = Math.round(cur) + '<span>%</span>';
    if (cur >= target) clearInterval(iv);
  }, 28);
}

// ═══════════════════════════════════
// TOOLS (lazy)
// ═══════════════════════════════════
function toggleTool(id) {
  document.getElementById(id + '-toggle').classList.toggle('open');
  document.getElementById(id + '-body').classList.toggle('open');
}

async function generateCoverLetter() {
  const btn = document.getElementById('cl-gen-btn');
  if (!state.apiKey) { openProfile(); return; }
  btn.textContent = '生成中...'; btn.disabled = true;

  const jd      = state.currentJob?.description || document.getElementById('m-jd').value.trim();
  const title   = window._lastTitle   || '';
  const company = window._lastCompany || '';

  try {
    const letter = await callGeminiRaw(buildCoverLetterPrompt(jd, title, company));
    document.getElementById('cl-text').textContent = letter;
    document.getElementById('cl-label').textContent = `Cover Letter · ${title || 'Role'}${company ? ' @ ' + company : ''}`;
    document.getElementById('cl-output').style.display = 'block';
    btn.style.display = 'none';
  } catch (err) {
    btn.textContent = '生成失败，请重试';
    btn.disabled = false;
    alert('生成失败：' + err.message);
  }
}

async function generateResumeOptimization() {
  const btn = document.getElementById('ro-gen-btn');
  if (!state.apiKey) { openProfile(); return; }
  btn.textContent = '生成中...'; btn.disabled = true;

  const jd = state.currentJob?.description || document.getElementById('m-jd').value.trim();

  try {
    const result = await callGemini(buildResumeOptPrompt(jd));
    const pts = document.getElementById('ro-points');
    pts.innerHTML = '';
    (result.suggestions || []).forEach(s => {
      const el = document.createElement('div');
      el.className = 'tool-point';
      el.innerHTML = s;
      pts.appendChild(el);
    });
    pts.style.display = 'flex';
    btn.style.display = 'none';
  } catch (err) {
    btn.textContent = '生成失败，请重试';
    btn.disabled = false;
  }
}

function copyCoverLetter() {
  const text = document.getElementById('cl-text').textContent;
  navigator.clipboard.writeText(text).then(() => {
    const btn = document.getElementById('cl-copy-btn');
    btn.textContent = '已复制 ✓';
    setTimeout(() => btn.textContent = '复制全文', 2000);
  });
}

// ═══════════════════════════════════
// PROMPTS
// ═══════════════════════════════════
function buildAnalysisPrompt(jd, title, company) {
  const p = state.profile;
  const w = state.weights;
  const skillsList = p.skills.length ? p.skills.join(', ') : '（未填写）';
  const expText = p.experiences.length
    ? p.experiences.map(e => `• ${e.role}${e.company ? ' @ ' + e.company : ''} (${e.start}–${e.end})`).join('\n')
    : '（未填写）';
  const projText = p.projects.length
    ? p.projects.map(pr => `• ${pr.name}: ${pr.desc}`).join('\n')
    : '（未填写）';
  const goalText = p.goal?.trim() || '（未填写，请根据经历自行推断职业方向）';

  return `你是一位专业职业顾问，请分析求职者简历与职位描述的匹配程度。

═══ 求职者简历 ═══
姓名：${p.name || '未填写'}
学历：${p.edu  || '未填写'}
工作年限：${p.years || '未填写'}
技能：${skillsList}
工作/实习经历：
${expText}
项目经历：
${projText}
职业目标：${goalText}
偏好：${p.preferences || '未填写'}

═══ 目标职位 ═══
职位：${title || '未知'}
公司：${company || '未知'}
JD：
${jd}

═══ 输出要求 ═══
只输出以下 JSON，不要有任何多余文字或 markdown 代码块：
{
  "total": 0,
  "dims": {
    "skills":  { "score": 0, "reason": "" },
    "exp":     { "score": 0, "reason": "" },
    "reqs":    { "score": 0, "reason": "" },
    "career":  { "score": 0, "reason": "" },
    "soft":    { "score": 0, "reason": "" },
    "edu":     { "score": 0, "reason": "" }
  },
  "sponsor": "unknown",
  "sponsorDetail": "",
  "warnings": [],
  "aiSummary": "",
  "recommendations": ["", "", ""],
  "companyName": "",
  "companyType": "",
  "companyPills": ["", "", "", ""],
  "companyDesc": "",
  "sumResponsibilities": "",
  "sumRequirements": "",
  "sumBonuses": "",
  "sumCulture": "",
  "sumSalary": "",
  "jobLevel": "",
  "jobNature": "",
  "topRequirements": ["", "", ""]
}

字段填写说明（请按此填充上方 JSON，不要改变结构）：
- total: 按各维度score乘以权重的加权总分，0-100整数
- dims每个维度: score为0-100整数，reason为1-2句中文说明
- sponsor: 只能填 yes / no / unknown 三个值之一
- sponsorDetail: 一句话说明sponsor情况
- warnings: 数组，列出候选人不满足的must-have要求，没有则为空数组[]
- aiSummary: 2-3句中文，总结整体匹配情况
- recommendations: 3条补强建议，每条格式为"【标题】具体建议内容"，纯文字不含markdown符号
- companyName: 公司全名
- companyType: 行业类型和成立年份，如"B2B SaaS / 成立2016年"
- companyPills: 4个简短标签，如["旧金山","500人","估值10亿","全球用户"]，不要加emoji
- companyDesc: 2-3句公司介绍
- sumResponsibilities: 核心职责，2-3句
- sumRequirements: 硬性要求，2-3句
- sumBonuses: 加分项，1-2句，没有就填空字符串
- sumCulture: 团队文化，1-2句，没有就填空字符串
- sumSalary: 薪资范围，JD未提及就填空字符串
- jobLevel: 岗位级别，如"初级"、"中级"、"高级"、"管理层"
- jobNature: 2-3句，描述这个岗位的日常工作重心和适合人群
- topRequirements: 3个最关键的硬性要求，简短文字，不要加符号

评分侧重说明（权重越高代表用户越看重该维度，请在评分和reason中体现此侧重）：
- 技能匹配 ${w.skills}%${w.skills >= 25 ? '（重点维度，严格评估）' : w.skills <= 10 ? '（次要维度，宽松评估）' : ''}
- 经历相关度 ${w.exp}%${w.exp >= 25 ? '（重点维度，严格评估）' : w.exp <= 10 ? '（次要维度，宽松评估）' : ''}
- 基础要求达标 ${w.reqs}%${w.reqs >= 25 ? '（重点维度，严格评估）' : w.reqs <= 10 ? '（次要维度，宽松评估）' : ''}
- 职业发展契合 ${w.career}%${w.career >= 25 ? '（重点维度，严格评估）' : w.career <= 10 ? '（次要维度，宽松评估）' : ''}
- 软技能匹配 ${w.soft}%${w.soft >= 20 ? '（重点维度，严格评估）' : w.soft <= 5 ? '（次要维度，宽松评估）' : ''}
- 教育背景 ${w.edu}%${w.edu >= 20 ? '（重点维度，严格评估）' : w.edu <= 5 ? '（次要维度，宽松评估）' : ''}

total 字段请按以下公式计算：
total = round(skills分×${w.skills/100} + exp分×${w.exp/100} + reqs分×${w.reqs/100} + career分×${w.career/100} + soft分×${w.soft/100} + edu分×${w.edu/100})`;
}

function buildCoverLetterPrompt(jd, title, company) {
  const p = state.profile;
  const expText = p.experiences.map(e => `${e.role}${e.company ? ' @ ' + e.company : ''} (${e.start}–${e.end})`).join('; ') || '（未填写）';
  const skills  = p.skills.join(', ') || '（未填写）';

  return `你是一位专业求职顾问，请根据求职者简历和目标职位，写一封专业、真诚、有说服力的英文 Cover Letter。

求职者信息：
- 姓名：${p.name || '求职者'}
- 学历：${p.edu  || '未知'}
- 工作年限：${p.years || '未知'}
- 技能：${skills}
- 经历：${expText}
- 职业目标：${p.goal || '未填写'}

目标职位：${title || '目标职位'}
公司：${company || '目标公司'}
JD 摘要（前1500字）：
${jd.substring(0, 1500)}

要求：
1. 用英文撰写，3-4段，每段3-5句
2. 开头段表达热情和动机
3. 中间段结合具体经历说明匹配点，至少引用1-2个量化成果
4. 最后段表达期待并礼貌收尾
5. 语气专业但不过分正式，避免套话
6. 直接输出 Cover Letter 正文，不要加任何前言或说明`;
}

function buildResumeOptPrompt(jd) {
  const p = state.profile;
  const expText = p.experiences.map(e => `${e.role}${e.company ? ' @ ' + e.company : ''}`).join(', ') || '（未填写）';
  const skills  = p.skills.join(', ') || '（未填写）';

  return `你是一位简历优化专家，请对比求职者简历和 JD，给出具体的简历改进建议。

求职者简历概要：
- 技能：${skills}
- 经历：${expText}
- 学历：${p.edu || '未填写'}

JD（前2000字）：
${jd.substring(0, 2000)}

请输出以下 JSON，不要任何多余文字：
{
  "suggestions": [
    "<建议1，格式：将「原描述」改为「改进描述」— 原因>",
    "<建议2>",
    "<建议3>",
    "<建议4>"
  ]
}`;
}

// ═══════════════════════════════════
// GEMINI API
// ═══════════════════════════════════
// ── Unified API caller (supports both Gemini and OpenAI) ──
async function detectProvider() {
  // OpenAI keys start with "sk-", Gemini keys start with "AIza"
  return state.apiKey.startsWith('sk-') ? 'openai' : 'gemini';
}

async function callGemini(prompt) {
  const provider = await detectProvider();
  if (provider === 'openai') return callOpenAIJSON(prompt);

  const BASE_URL = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${state.apiKey}`;

  // ── Step 1: thinking-enabled call for quality analysis ──
  const resp1 = await fetch(BASE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 1, maxOutputTokens: 5000 },
    }),
  });
  if (!resp1.ok) {
    const err = await resp1.json().catch(() => ({}));
    throw new Error(err?.error?.message || `HTTP ${resp1.status}`);
  }
  const data1 = await resp1.json();

  // Extract only answer parts (skip thought parts)
  const allParts = data1?.candidates?.[0]?.content?.parts || [];
  const answerParts = allParts.filter(p => p.text && p.thought !== true);
  const analysis = (answerParts.length ? answerParts : allParts.filter(p => p.text))
    .map(p => p.text).join('').trim();

  if (!analysis) throw new Error('AI 分析内容为空，请重试');

  // ── Step 2: no-thinking call to format the analysis as clean JSON ──
  const formatPrompt = [
    '你收到了一份职位匹配分析结果，请将其转换为 JSON 格式，只输出 JSON，不要有任何其他文字。',
    '',
    '分析内容：',
    analysis,
    '',
    '请严格按以下结构输出 JSON，所有字段必须存在：',
    '{"total":0,"dims":{"skills":{"score":0,"reason":""},"exp":{"score":0,"reason":""},"reqs":{"score":0,"reason":""},"career":{"score":0,"reason":""},"soft":{"score":0,"reason":""},"edu":{"score":0,"reason":""}},"sponsor":"unknown","sponsorDetail":"","warnings":[],"aiSummary":"","recommendations":["","",""],"companyName":"","companyType":"","companyPills":["","","",""],"companyDesc":"","sumResponsibilities":"","sumRequirements":"","sumBonuses":"","sumCulture":"","sumSalary":"","jobLevel":"","jobNature":"","topRequirements":["","",""]}',
    '',
    '字段说明：total为加权总分0-100整数; dims各score为0-100整数reason为1-2句中文; sponsor只能是yes/no/unknown; recommendations为3条纯文字建议格式为【标题】内容; companyPills为4个简短标签不含emoji; 没有内容的字段填空字符串'
  ].join('\n');

  const resp2 = await fetch(BASE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: formatPrompt }] }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 3000,
        thinkingConfig: { thinkingBudget: 0 },  // no thinking needed for formatting
        responseMimeType: 'application/json',
      },
    }),
  });
  if (!resp2.ok) {
    const err = await resp2.json().catch(() => ({}));
    throw new Error(err?.error?.message || `HTTP ${resp2.status}`);
  }
  const data2 = await resp2.json();
  const raw2  = (data2?.candidates?.[0]?.content?.parts || [])
    .filter(p => p.text && p.thought !== true).map(p => p.text).join('').trim();

  if (!raw2) throw new Error('格式化步骤返回为空，请重试');

  // Parse — responseMimeType ensures clean JSON, but still handle edge cases
  const cleaned = raw2.replace(/```json/gi,'').replace(/```/g,'').trim();
  const si = cleaned.indexOf('{');
  const ei = cleaned.lastIndexOf('}');
  if (si === -1 || ei === -1) throw new Error('AI 返回格式异常，请重试');

  try {
    return JSON.parse(cleaned.substring(si, ei + 1));
  } catch(e) {
    const fixed = cleaned.substring(si, ei + 1)
      .replace(/,(\s*[}\]])/g,'$1')
      .replace(/[ -]/g,' ');
    try { return JSON.parse(fixed); }
    catch { throw new Error('AI 返回格式异常，请重试'); }
  }
}


async function callGeminiRaw(prompt) {
  const provider = await detectProvider();
  if (provider === 'openai') return callOpenAIRaw(prompt);

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${state.apiKey}`;
  const body = {
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 1,
      maxOutputTokens: 3000,
    },
  };
  const resp = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err?.error?.message || `HTTP ${resp.status}`);
  }
  const data = await resp.json();
  const allParts = data?.candidates?.[0]?.content?.parts || [];
  const answerParts2 = allParts.filter(p => p.text && p.thought !== true);
  return (answerParts2.length ? answerParts2 : allParts.filter(p => p.text)).map(p => p.text).join('').trim();
}
async function parsePdfWithGemini(base64, mimeType) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${state.apiKey}`;

  // Use a very explicit prompt to minimize extra text output
  const prompt = `Parse this resume. Output ONLY a valid JSON object with NO explanation, NO markdown, NO code fences. Just the raw JSON.

Required format:
{"name":"string","edu":"string","years":"string","skills":["string"],"experiences":[{"role":"string","company":"string","start":"string","end":"string"}],"projects":[{"name":"string","desc":"string"}],"goal":"string","preferences":"string"}`;

  const body = {
    contents: [{ parts: [
      { inline_data: { mime_type: mimeType, data: base64 } },
      { text: prompt }
    ]}],
    generationConfig: {
      temperature: 1,
      maxOutputTokens: 3000,
    },
  };

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const e = await resp.json().catch(() => ({}));
    throw new Error(e?.error?.message || `HTTP ${resp.status}`);
  }

  const data = await resp.json();

  // Gemini 2.5 may return multiple parts (thinking + answer) — grab all text
  const parts = data?.candidates?.[0]?.content?.parts || [];
  // Keep only final answer parts (thought:true = internal reasoning, skip those)
  const answerParts3 = parts.filter(p => p.text && p.thought !== true);
  const raw = (answerParts3.length ? answerParts3 : parts.filter(p => p.text)).map(p => p.text).join('').trim();

  if (!raw) throw new Error('AI 返回内容为空，请重试');

  // Use brace-depth matching — avoids greedy regex grabbing wrong closing brace
  const cleaned = raw.replace(/```json/gi,'').replace(/```/g,'').trim();
  const startIdx = cleaned.indexOf('{');
  if (startIdx === -1) {
    console.error('No JSON found, raw:', raw.substring(0, 300));
    throw new Error('未找到 JSON 内容，请重试');
  }
  let depth = 0, endIdx = -1;
  for (let i = startIdx; i < cleaned.length; i++) {
    if (cleaned[i] === '{') depth++;
    else if (cleaned[i] === '}') { depth--; if (depth === 0) { endIdx = i; break; } }
  }
  if (endIdx === -1) throw new Error('JSON 结构不完整，请重试');

  const jsonStr = cleaned.substring(startIdx, endIdx + 1);
  try {
    return JSON.parse(jsonStr);
  } catch (e1) {
    // Try fixing common issues: trailing commas, control chars
    const fixed = jsonStr.replace(/,(\s*[}\]])/g,'$1').replace(/[ -]/g,' ');
    try { return JSON.parse(fixed); }
    catch (e2) {
      console.error('PDF JSON parse failed:', e2, jsonStr.substring(0,300));
      throw new Error('JSON 解析失败，请重试或手动填写');
    }
  }
}

// ═══════════════════════════════════
// PROFILE PANEL
// ═══════════════════════════════════
function setupProfilePanel() {
  // Accordion headers
  document.getElementById('acc-resume').addEventListener('click',  function() { toggleAcc(this); });
  document.getElementById('acc-weights').addEventListener('click', function() { toggleAcc(this); });
  document.getElementById('acc-prefs').addEventListener('click',   function() { toggleAcc(this); });

  // Tool toggles
  document.getElementById('cl-toggle').addEventListener('click', () => toggleTool('cl'));
  document.getElementById('ro-toggle').addEventListener('click', () => toggleTool('ro'));

  // PDF upload
  document.getElementById('upload-zone').addEventListener('click', () => document.getElementById('pdf-input').click());
  document.getElementById('pdf-input').addEventListener('change', handlePdfUpload);

  // Skills
  document.getElementById('skill-input').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const v = e.target.value.trim();
      if (v && !state.profile.skills.includes(v)) {
        state.profile.skills.push(v);
        renderSkills();
      }
      e.target.value = '';
    }
  });

  // Experience
  document.getElementById('add-exp-btn').addEventListener('click', () => document.getElementById('exp-form').classList.toggle('open'));
  document.getElementById('exp-save').addEventListener('click', saveExp);
  document.getElementById('exp-cancel').addEventListener('click', () => document.getElementById('exp-form').classList.remove('open'));

  // Projects
  document.getElementById('add-proj-btn').addEventListener('click', () => document.getElementById('proj-form').classList.toggle('open'));
  document.getElementById('proj-save').addEventListener('click', saveProj);
  document.getElementById('proj-cancel').addEventListener('click', () => document.getElementById('proj-form').classList.remove('open'));

  // API Key visibility toggle
  document.getElementById('api-vis').addEventListener('click', function() {
    const inp = document.getElementById('api-key');
    inp.type = inp.type === 'password' ? 'text' : 'password';
    this.textContent = inp.type === 'password' ? '显示' : '隐藏';
  });

  // Toggles
  ['tog-auto','tog-sponsor','tog-salary'].forEach(id => {
    document.getElementById(id).addEventListener('click', function() { this.classList.toggle('on'); });
  });

  // Save
  document.getElementById('save-all-btn').addEventListener('click', saveAll);

  // Populate fields and render lists
  populateProfileFields();
  renderSkills();
  renderExpList();
  renderProjList();
}

function populateProfileFields() {
  const p = state.profile;
  document.getElementById('p-name').value  = p.name  || '';
  document.getElementById('p-edu').value   = p.edu   || '';
  document.getElementById('p-years').value = p.years || '';
  document.getElementById('p-goal').value  = p.goal  || '';
  document.getElementById('p-pref').value  = p.preferences || '';
  document.getElementById('api-key').value = state.apiKey  || '';
  // Toggles
  document.getElementById('tog-auto').classList.toggle('on',    state.autoAnalyze);
  document.getElementById('tog-sponsor').classList.toggle('on', state.sponsorHighlight);
  document.getElementById('tog-salary').classList.toggle('on',  state.showSalary);
  updateAvatarInitials();
}

async function handlePdfUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (!state.apiKey) {
    alert('请先在「功能偏好 & API Key」中填写并保存 Gemini API Key，再上传简历');
    return;
  }

  // File size check: warn if > 4MB (base64 bloats ~33%)
  if (file.size > 4 * 1024 * 1024) {
    alert('PDF 文件过大（超过 4MB），建议压缩后再上传，或手动填写简历信息');
    return;
  }

  const zone = document.getElementById('upload-zone');
  document.getElementById('upload-text').textContent = '⏳ 解析中，请稍候...';
  document.getElementById('upload-sub').textContent  = file.name;

  // Make sure the resume accordion is open so user can see results
  const accBody = document.getElementById('acc-resume')?.nextElementSibling;
  if (accBody && !accBody.classList.contains('open')) {
    document.getElementById('acc-resume').classList.add('open');
    accBody.classList.add('open');
  }

  try {
    const base64 = await fileToBase64(file);
    const parsed = await parsePdfWithGemini(base64, file.type || 'application/pdf');
    applyParsedProfile(parsed);
    zone.classList.add('done');
    document.getElementById('upload-text').textContent = '✅ 解析完成，已自动填充';
    document.getElementById('upload-sub').textContent  = file.name;
  } catch (err) {
    zone.classList.remove('done');
    document.getElementById('upload-text').textContent = '❌ 解析失败';
    document.getElementById('upload-sub').textContent  = err.message;
    alert('简历解析失败：' + err.message + '\n\n请确认：\n1. API Key 已保存\n2. PDF 文件可正常打开\n3. 可尝试重新上传或手动填写');
  }
  // Reset file input so same file can be re-uploaded
  e.target.value = '';
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(new Error('文件读取失败'));
    reader.readAsDataURL(file);
  });
}

function applyParsedProfile(parsed) {
  const p = state.profile;
  if (parsed.name)  p.name  = parsed.name;
  if (parsed.edu)   p.edu   = parsed.edu;
  if (parsed.years) p.years = parsed.years;
  if (parsed.goal)  p.goal  = parsed.goal;
  if (parsed.preferences) p.preferences = parsed.preferences;
  if (parsed.skills?.length)      p.skills      = [...new Set([...p.skills, ...parsed.skills])];
  if (parsed.experiences?.length) p.experiences = [...p.experiences, ...parsed.experiences];
  if (parsed.projects?.length)    p.projects    = [...p.projects, ...parsed.projects];
  populateProfileFields();
  renderSkills();
  renderExpList();
  renderProjList();
}

// Skills
function renderSkills() {
  const wrap  = document.getElementById('skills-wrap');
  const input = document.getElementById('skill-input');
  wrap.innerHTML = '';
  state.profile.skills.forEach((s, i) => {
    const tag = document.createElement('div');
    tag.className = 'skill-tag';
    tag.innerHTML = `${s} <span class="skill-x" data-i="${i}">×</span>`;
    tag.querySelector('.skill-x').addEventListener('click', ev => {
      state.profile.skills.splice(+ev.target.dataset.i, 1);
      renderSkills();
    });
    wrap.appendChild(tag);
  });
  wrap.appendChild(input);
}

// Experience
function saveExp() {
  const role = document.getElementById('ef-role').value.trim();
  if (!role) return;
  state.profile.experiences.push({
    role,
    company: document.getElementById('ef-co').value.trim(),
    start:   document.getElementById('ef-s').value.trim(),
    end:     document.getElementById('ef-e').value.trim(),
  });
  ['ef-role','ef-co','ef-s','ef-e'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('exp-form').classList.remove('open');
  renderExpList();
}
function renderExpList() {
  const list = document.getElementById('exp-list');
  list.innerHTML = '';
  state.profile.experiences.forEach((ex, i) => {
    const el = document.createElement('div');
    el.className = 'exp-item';
    el.innerHTML = `
      <div>
        <div class="exp-title">${ex.role}${ex.company ? ' · ' + ex.company : ''}</div>
        <div class="exp-meta">${[ex.start, ex.end].filter(Boolean).join(' – ')}</div>
      </div>
      <span class="exp-del" data-i="${i}">✕</span>`;
    el.querySelector('.exp-del').addEventListener('click', ev => {
      state.profile.experiences.splice(+ev.target.dataset.i, 1);
      renderExpList();
    });
    list.appendChild(el);
  });
}

// Projects
function saveProj() {
  const name = document.getElementById('pf-name').value.trim();
  if (!name) return;
  state.profile.projects.push({ name, desc: document.getElementById('pf-desc').value.trim() });
  document.getElementById('pf-name').value = '';
  document.getElementById('pf-desc').value = '';
  document.getElementById('proj-form').classList.remove('open');
  renderProjList();
}
function renderProjList() {
  const list = document.getElementById('proj-list');
  list.innerHTML = '';
  state.profile.projects.forEach((pr, i) => {
    const el = document.createElement('div');
    el.className = 'exp-item';
    el.innerHTML = `
      <div>
        <div class="exp-title">${pr.name}</div>
        ${pr.desc ? `<div class="exp-meta">${pr.desc}</div>` : ''}
      </div>
      <span class="exp-del" data-i="${i}">✕</span>`;
    el.querySelector('.exp-del').addEventListener('click', ev => {
      state.profile.projects.splice(+ev.target.dataset.i, 1);
      renderProjList();
    });
    list.appendChild(el);
  });
}

function saveAll() {
  state.profile.name         = document.getElementById('p-name').value.trim();
  state.profile.edu          = document.getElementById('p-edu').value.trim();
  state.profile.years        = document.getElementById('p-years').value.trim();
  state.profile.goal         = document.getElementById('p-goal').value.trim();
  state.profile.preferences  = document.getElementById('p-pref').value.trim();
  state.apiKey               = document.getElementById('api-key').value.trim();
  state.autoAnalyze          = document.getElementById('tog-auto').classList.contains('on');
  state.sponsorHighlight     = document.getElementById('tog-sponsor').classList.contains('on');
  state.showSalary           = document.getElementById('tog-salary').classList.contains('on');
  saveStorage();
  checkWarnings();
  updateAvatarInitials();
  const btn = document.getElementById('save-all-btn');
  btn.textContent = '✅ 已保存！';
  setTimeout(() => { btn.textContent = '💾 保存所有设置'; }, 1800);
}

// Accordion
function toggleAcc(hdr) {
  hdr.classList.toggle('open');
  hdr.nextElementSibling.classList.toggle('open');
}

// ═══════════════════════════════════
// WEIGHTS
// ═══════════════════════════════════
function setupWeights() {
  renderWeightSliders();
  document.getElementById('preset-sel').addEventListener('change', e => applyPreset(e.target.value));
}

function renderWeightSliders() {
  const list = document.getElementById('weight-list');
  list.innerHTML = '';
  DIMS.forEach(d => {
    const row = document.createElement('div');
    row.className = 'weight-item';
    row.innerHTML = `
      <span class="w-icon">${d.icon}</span>
      <span class="w-name">${d.name}</span>
      <input type="range" class="w-slider" min="0" max="60" step="5"
        value="${state.weights[d.id]}" data-id="${d.id}">
      <span class="w-val" id="wv-${d.id}">${state.weights[d.id]}%</span>`;
    list.appendChild(row);
    row.querySelector('.w-slider').addEventListener('input', e => {
      state.weights[e.target.dataset.id] = +e.target.value;
      document.getElementById('wv-' + e.target.dataset.id).textContent = e.target.value + '%';
      updateWeightTotal();
      document.getElementById('preset-sel').value = 'custom';
    });
  });
  updateWeightTotal();
}

function updateWeightTotal() {
  const total = Object.values(state.weights).reduce((a, b) => a + b, 0);
  document.getElementById('wt-val').textContent = total === 100 ? '100% ✓' : total + '% ✗ 请调至 100%';
  document.getElementById('wt-total').className = 'wt-total ' + (total === 100 ? 'ok' : 'err');
}

function applyPreset(val) {
  if (val === 'custom') return;
  state.weights = { ...PRESETS[val] };
  DIMS.forEach(d => {
    const s = document.querySelector(`.w-slider[data-id="${d.id}"]`);
    const l = document.getElementById('wv-' + d.id);
    if (s) s.value = state.weights[d.id];
    if (l) l.textContent = state.weights[d.id] + '%';
  });
  updateWeightTotal();
}

// ═══════════════════════════════════
// HISTORY
// ═══════════════════════════════════
function saveToHistory(result, title, company) {
  const entry = {
    id:      Date.now(),
    title:   title   || '未知职位',
    company: company || '未知公司',
    score:   Math.round(
      DIMS.reduce((sum, d) => sum + (result.dims?.[d.id]?.score ?? 0) * (state.weights[d.id] / 100), 0)
    ),
    date:    new Date().toLocaleDateString('zh-CN', { month:'numeric', day:'numeric' }),
    status:  'consider',
  };
  state.history.unshift(entry);
  if (state.history.length > 50) state.history.pop();

  // Cache the result so it survives popup close/reopen
  state.cachedResult  = result;
  state.cachedTitle   = title   || '';
  state.cachedCompany = company || '';
  // Store the current tab URL as cache key (trimmed to base path)
  chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
    const url = tabs[0]?.url || '';
    // Extract just the job ID part of the URL as a stable key
    // Store full URL for exact matching
    state.cachedJobUrl = url;
    saveStorage();
  });
  renderHistory();
}

function renderHistory() {
  const list = document.getElementById('hist-list');
  if (!state.history.length) {
    list.innerHTML = '<div class="hist-empty">还没有分析记录<br>去分析一个职位吧 ✨</div>';
    return;
  }
  list.innerHTML = '';
  state.history.forEach(item => {
    const lv   = item.score >= 75 ? 'hi' : item.score >= 55 ? 'md' : 'lo';
    const statusMap = { apply:'已申请', consider:'考虑中', pass:'不申请' };
    const statusCls = { apply:'s-apply', consider:'s-consider', pass:'s-pass' };
    const el   = document.createElement('div');
    el.className = 'hist-item';
    el.innerHTML = `
      <div class="hist-sc ${lv}">${item.score}</div>
      <div class="hist-info">
        <div class="hist-title">${item.title} · ${item.company}</div>
        <div class="hist-meta">${item.date}</div>
      </div>
      <select class="hist-status ${statusCls[item.status]}" data-id="${item.id}">
        <option value="consider" ${item.status==='consider'?'selected':''}>考虑中</option>
        <option value="apply"    ${item.status==='apply'   ?'selected':''}>已申请</option>
        <option value="pass"     ${item.status==='pass'    ?'selected':''}>不申请</option>
      </select>`;
    el.querySelector('select').addEventListener('change', ev => {
      const entry = state.history.find(h => h.id === item.id);
      if (entry) {
        entry.status = ev.target.value;
        ev.target.className = 'hist-status ' + statusCls[ev.target.value];
        saveStorage();
      }
      ev.stopPropagation();
    });
    list.appendChild(el);
  });
  const total   = state.history.length;
  const applied = state.history.filter(h => h.status === 'apply').length;
  const summary = document.createElement('div');
  summary.style.cssText = 'text-align:center;font-size:11px;color:var(--muted);margin-top:8px';
  summary.textContent = `共分析 ${total} 个职位 · 已申请 ${applied} 个`;
  list.appendChild(summary);
}

// ═══════════════════════════════════
// UTILS
// ═══════════════════════════════════
function show(id) { document.getElementById(id).style.display = 'block'; }
function hide(id) { document.getElementById(id).style.display = 'none'; }
