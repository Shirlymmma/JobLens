// content.js — JobLens v2
// Scrapes fresh every time popup asks — no async caching issues

function getText(selectors) {
  for (const sel of (Array.isArray(selectors) ? selectors : [selectors])) {
    try {
      const el = document.querySelector(sel);
      const t = (el?.innerText || el?.textContent || '').trim();
      if (t.length > 0) return t;
    } catch(e) {}
  }
  return '';
}

function scrapeNow() {
  const url = location.href;
  const job = { site:'', title:'', company:'', location:'', description:'' };

  // ── LinkedIn ──
  if (url.includes('linkedin.com')) {
    job.site = 'LinkedIn';

    job.title = getText([
      '.job-details-jobs-unified-top-card__job-title h1',
      '.job-details-jobs-unified-top-card__job-title',
      '.jobs-unified-top-card__job-title h2',
      '.jobs-unified-top-card__job-title h1',
      '.jobs-unified-top-card__job-title',
      '.t-24.t-bold',
      'h1',
    ]);

    job.company = getText([
      '.job-details-jobs-unified-top-card__company-name a',
      '.job-details-jobs-unified-top-card__company-name',
      '.jobs-unified-top-card__company-name a',
      '.jobs-unified-top-card__company-name',
    ]);

    job.location = getText([
      '.job-details-jobs-unified-top-card__primary-description-without-tagline .tvm__text',
      '.job-details-jobs-unified-top-card__bullet',
      '.jobs-unified-top-card__bullet',
    ]);

    // Try every known LinkedIn description container
    const descSelectors = [
      '#job-details',
      '.jobs-description__content .jobs-box__html-content',
      '.jobs-description__content',
      '.jobs-description-content__text',
      '.show-more-less-html__markup',
      '.jobs-box__html-content',
      '[class*="jobs-description__content"]',
      '[class*="job-description"]',
      '.description__text',
    ];
    for (const sel of descSelectors) {
      try {
        const el = document.querySelector(sel);
        const t = (el?.innerText || '').trim();
        if (t.length > 100) { job.description = t; break; }
      } catch(e) {}
    }
  }

  // ── Glassdoor ──
  else if (url.includes('glassdoor.com')) {
    job.site = 'Glassdoor';
    job.title       = getText(['[data-test="job-title"]', '.JobDetails_jobTitle__Rw_gn', 'h1']);
    job.company     = getText(['[data-test="employer-name"]', '.JobDetails_companyName__t_Afc']);
    job.location    = getText(['[data-test="location"]', '.JobDetails_location__mSg5h']);
    job.description = getText(['[data-test="jobDescriptionContent"]', '.JobDetails_jobDescription__uW_fK']);
  }

  // ── Handshake ──
  else if (url.includes('handshake.com') || url.includes('joinhandshake.com')) {
    job.site = 'Handshake';
    job.title       = getText(['[data-hook="job-name"]', 'h1[class*="title"]', 'h1']);
    job.company     = getText(['[data-hook="employer-name"]', 'a[data-hook="employer-name"]', '[class*="employer-name"]']);
    job.location    = getText(['[data-hook="job-location"]', '[class*="location"]']);
    job.description = getText(['[data-hook="job-description"]', '[class*="job-description"]', '[class*="JobDescription"]', 'article']);
  }

  // ── Fallback: find element that looks like a JD ──
  if (!job.description || job.description.length < 100) {
    const JD_WORDS = ['responsibilities','requirements','qualifications','you will','about the role',
                      'what you','we are looking','minimum qualifications','what we'];
    const SKIP     = ['nav','menu','sidebar','footer','header','notification','messaging',
                      'chat','feed','advertisement','global-nav','search','toolbar'];
    let best = { score: 0, text: '' };

    document.querySelectorAll('div,section,article,main').forEach(el => {
      const cls = (el.className||'').toLowerCase();
      const id  = (el.id||'').toLowerCase();
      if (SKIP.some(k => cls.includes(k) || id.includes(k))) return;
      const text  = (el.innerText||'').trim();
      if (text.length < 150) return;
      const lower = text.toLowerCase();
      const score = JD_WORDS.filter(w => lower.includes(w)).length * 1000 + Math.min(text.length, 5000);
      if (score > best.score) best = { score, text };
    });

    if (best.score > 0) job.description = best.text;
  }

  if (!job.title) job.title = document.title.split('|')[0].split(' - ')[0].split(' at ')[0].trim();
  if (!job.site)  job.site  = location.hostname.replace('www.','');
  if (job.description.length > 4000) job.description = job.description.substring(0, 4000) + '...';

  return job;
}

// Respond to popup — scrape fresh each time (no stale cache)
chrome.runtime.onMessage.addListener((req, _sender, sendResponse) => {
  if (req.action === 'getJobData') {
    sendResponse(scrapeNow());
  }
  return true;
});
