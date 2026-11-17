const statusEl = document.getElementById('status');
const resultsEl = document.getElementById('results');
const countEl = document.getElementById('count');
const filtersEl = document.getElementById('filters');
let allResults = [];
let groups = {};
let activeGroup = 'ALL';
let currentResults = []; // what is currently visible (used by Copy/Download)

function esc(s) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function getGroup(url) {
  try {
    const path = new URL(url).pathname;
    const m = path.match(/\.([a-zA-Z0-9]{1,6})$/);
    return m ? m[1].toUpperCase() : 'NO EXT';
  } catch (e) {
    return 'NO EXT';
  }
}

function buildGroups(list) {
  const g = {};
  for (const u of list) (g[getGroup(u)] = g[getGroup(u)] || []).push(u);
  return g;
}

// Page-type extensions: URLs ending in these count as "page" params, not "file" params
const PAGE_EXT = new Set(['PHP', 'ASP', 'ASPX', 'JSP', 'JSPX', 'CFM', 'DO', 'ACTION', 'HTML', 'HTM', 'PHTML', 'CGI', 'PL']);
let params = { FILE: {}, PAGE: {} }; // type -> name -> { count, example }
let paramUrls = { FILE: [], PAGE: [] }; // type -> full URLs having a query string

function paramType(u) {
  const g = getGroup(u);
  return (g === 'NO EXT' || PAGE_EXT.has(g)) ? 'PAGE' : 'FILE';
}

function buildParams(list) {
  const p = { FILE: {}, PAGE: {} };
  const urls = { FILE: [], PAGE: [] };
  for (const u of list) {
    try {
      const parsed = new URL(u);
      if (parsed.search.length <= 1) continue;
      const t = paramType(u);
      urls[t].push(u);
      for (const k of parsed.searchParams.keys()) {
        if (!k) continue;
        (p[t][k] = p[t][k] || { count: 0, example: u }).count++;
      }
    } catch (e) {}
  }
  return { p, urls };
}

function render(list) {
  allResults = list;
  groups = buildGroups(list);
  const built = buildParams(list);
  params = built.p;
  paramUrls = built.urls;
  if (activeGroup === 'PARAMS_FILE' && !Object.keys(params.FILE).length) activeGroup = 'ALL';
  if (activeGroup === 'PARAMS_PAGE' && !Object.keys(params.PAGE).length) activeGroup = 'ALL';
  if (!['ALL', 'PARAMS_FILE', 'PARAMS_PAGE'].includes(activeGroup) && !groups[activeGroup]) activeGroup = 'ALL';
  renderFilters();
  renderResults();
}

function renderFilters() {
  const names = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
  const chip = (key, label, n) =>
    `<button class="chip${key === activeGroup ? ' active' : ''}" data-g="${esc(key)}">${esc(label)} (${n})</button>`;
  filtersEl.innerHTML = names.length
    ? chip('ALL', 'ALL', allResults.length) +
      (Object.keys(params.PAGE).length ? chip('PARAMS_PAGE', 'PAGE PARAMS', Object.keys(params.PAGE).length) : '') +
      (Object.keys(params.FILE).length ? chip('PARAMS_FILE', 'FILE PARAMS', Object.keys(params.FILE).length) : '') +
      names.map(n => chip(n, n, groups[n].length)).join('')
    : '';
}

function renderResults() {
  if (activeGroup === 'PARAMS_FILE' || activeGroup === 'PARAMS_PAGE') {
    const t = activeGroup === 'PARAMS_FILE' ? 'FILE' : 'PAGE';
    const p = params[t];
    const names = Object.keys(p).sort((a, b) => p[b].count - p[a].count || a.localeCompare(b));
    currentResults = paramUrls[t]; // export full URLs
    resultsEl.innerHTML = names.map(n =>
      `<div><b>${esc(n)}</b> (${p[n].count})<div class="ex">${esc(p[n].example)}</div></div>`
    ).join('');
  } else if (activeGroup === 'ALL') {
    currentResults = allResults;
    const names = Object.keys(groups).sort((a, b) => groups[b].length - groups[a].length);
    resultsEl.innerHTML = names.map(n =>
      `<div class="gh">${esc(n)} (${groups[n].length})</div>` +
      groups[n].map(u => `<div>${esc(u)}</div>`).join('')
    ).join('');
  } else {
    currentResults = groups[activeGroup] || [];
    resultsEl.innerHTML = currentResults.map(u => `<div>${esc(u)}</div>`).join('');
  }
  countEl.textContent = activeGroup === 'PARAMS_FILE' ? Object.keys(params.FILE).length
    : activeGroup === 'PARAMS_PAGE' ? Object.keys(params.PAGE).length
    : currentResults.length;
}

filtersEl.addEventListener('click', (e) => {
  const b = e.target.closest('.chip');
  if (!b) return;
  activeGroup = b.dataset.g;
  renderFilters();
  renderResults();
});

// This function is injected into the page itself, so fetch() uses the
// page's own origin/cookies and same-origin script files can be read.
function extractFromPage() {
  return new Promise((resolve) => {
    const regex = /(?<=("|%27|`))\/[a-zA-Z0-9_?&=\/\-#.]*(?=("|'|%60))/g;
    const results = new Set();

    function makeFullUrl(path) {
      try {
        return new URL(path, location.origin).href;
      } catch (e) {
        return path;
      }
    }

    const scripts = Array.from(document.getElementsByTagName('script'))
      .map(s => s.src)
      .filter(Boolean);

    const fetches = scripts.map(src =>
      fetch(src)
        .then(res => res.text())
        .then(text => {
          for (const m of text.matchAll(regex)) results.add(makeFullUrl(m[0]));
        })
        .catch(() => {})
    );

    const pageContent = document.documentElement.outerHTML;
    for (const m of pageContent.matchAll(regex)) results.add(makeFullUrl(m[0]));

    Promise.allSettled(fetches).then(() => {
      resolve(Array.from(results).sort());
    });
  });
}

async function runScan() {
  statusEl.textContent = 'Scanning...';
  render([]);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    statusEl.textContent = 'No active tab.';
    return;
  }
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: extractFromPage
    });
    const list = injection.result || [];
    render(list);
    statusEl.textContent = `Done. Scanned ${document.title ? '' : ''}page.`;
  } catch (err) {
    statusEl.textContent = 'Error: ' + err.message;
  }
}

document.getElementById('run').addEventListener('click', runScan);

document.getElementById('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText(currentResults.join('\n'));
  statusEl.textContent = 'Copied to clipboard.';
});

document.getElementById('download').addEventListener('click', () => {
  const blob = new Blob([currentResults.join('\n')], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const name = activeGroup === 'ALL' ? 'extracted-urls.txt'
    : `extracted-urls-${activeGroup.toLowerCase().replace(/_/g, '-').replace(/\s+/g, '')}.txt`;
  chrome.downloads.download({ url, filename: name });
});

// Auto-run on open
runScan();