const statusElement = document.getElementById('status');
const resultsElement = document.getElementById('results');
const countElement = document.getElementById('count');
const viewsElement = document.getElementById('views');
const typeFiltersElement = document.getElementById('type-filters');
const typeListElement = document.getElementById('type-list');
const searchElement = document.getElementById('search');
const ownHostElement = document.getElementById('own-host');
const hostLabelElement = document.getElementById('host-label');
const copyButton = document.getElementById('copy');
const downloadButton = document.getElementById('download');

let allResults = [];
let scopedResults = []; // after the own-host switch and the search box
let visibleResults = []; // after the type tick boxes as well
let groups = {}; // built from scopedResults
let activeView = 'ALL';
let currentResults = []; // used by Copy/Download
let pageHost = '';

// Choices are remembered between popup openings
function loadSetting(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch (error) {
    return fallback;
  }
}

function saveSetting(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {}
}

const hiddenTypes = new Set(loadSetting('hiddenTypes', []));
ownHostElement.checked = loadSetting('ownHostOnly', false);

// Suffixes where the site name is the label before them (not a full public suffix list)
const TWO_PART_SUFFIXES = /\.((com|net|org|edu|gov|ac|co)\.[a-z]{2}|github\.io|vercel\.app|netlify\.app|pages\.dev|herokuapp\.com|web\.app|cloudfront\.net|appspot\.com|azurewebsites\.net)$/;

function getSiteDomain(hostname) {
  if (/^[\d.]+$/.test(hostname) || hostname.startsWith('[')) return hostname; // IP address
  const labels = hostname.split('.');
  return labels.slice(TWO_PART_SUFFIXES.test(hostname) ? -3 : -2).join('.');
}

// Same website = same domain, including its subdomains
function isOwnHost(url) {
  try {
    return getSiteDomain(new URL(url).hostname) === getSiteDomain(pageHost);
  } catch (error) {
    return false;
  }
}

function escapeHtml(text) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return text.replace(/[&<>"']/g, character => entities[character]);
}

function getGroup(url) {
  try {
    const path = new URL(url).pathname;
    const extensionMatch = path.match(/\.([a-zA-Z0-9]{1,6})$/);
    return extensionMatch ? extensionMatch[1].toUpperCase() : 'NO EXT';
  } catch (error) {
    return 'NO EXT';
  }
}

function buildGroups(urlList) {
  const groupedUrls = {};
  for (const url of urlList) {
    const groupName = getGroup(url);
    (groupedUrls[groupName] = groupedUrls[groupName] || []).push(url);
  }
  return groupedUrls;
}

function sortedGroupNames() {
  return Object.keys(groups).sort((first, second) => groups[second].length - groups[first].length);
}

// Page-type extensions: URLs ending in these count as "page" params, not "file" params
const PAGE_EXT = new Set(['PHP', 'ASP', 'ASPX', 'JSP', 'JSPX', 'CFM', 'DO', 'ACTION', 'HTML', 'HTM', 'PHTML', 'CGI', 'PL']);
let params = { FILE: {}, PAGE: {} }; // type -> name -> { count, example }
let paramUrls = { FILE: [], PAGE: [] }; // type -> full URLs having a query string

function paramType(url) {
  const groupName = getGroup(url);
  return (groupName === 'NO EXT' || PAGE_EXT.has(groupName)) ? 'PAGE' : 'FILE';
}

function buildParams(urlList) {
  const parameters = { FILE: {}, PAGE: {} };
  const urls = { FILE: [], PAGE: [] };
  for (const url of urlList) {
    try {
      const parsedUrl = new URL(url);
      if (parsedUrl.search.length <= 1) continue;
      const type = paramType(url);
      urls[type].push(url);
      for (const parameterName of parsedUrl.searchParams.keys()) {
        if (!parameterName) continue;
        const entry = parameters[type][parameterName] =
          parameters[type][parameterName] || { count: 0, example: url };
        entry.count++;
      }
    } catch (error) {}
  }
  return { parameters, urls };
}

function render(urlList) {
  allResults = urlList;
  refresh();
}

// Applies every filter, then redraws everything
function refresh() {
  const searchQuery = searchElement.value.trim().toLowerCase();
  scopedResults = allResults.filter(url =>
    (!ownHostElement.checked || isOwnHost(url)) && url.toLowerCase().includes(searchQuery));
  groups = buildGroups(scopedResults);
  visibleResults = scopedResults.filter(url => !hiddenTypes.has(getGroup(url)));
  const built = buildParams(visibleResults);
  params = built.parameters;
  paramUrls = built.urls;
  if (activeView === 'PARAMS_FILE' && !Object.keys(params.FILE).length) activeView = 'ALL';
  if (activeView === 'PARAMS_PAGE' && !Object.keys(params.PAGE).length) activeView = 'ALL';

  const hiddenCount = allResults.filter(url => !isOwnHost(url)).length;
  hostLabelElement.textContent = !pageHost ? 'Hide third-party URLs'
    : ownHostElement.checked ? `${getSiteDomain(pageHost)}: ${hiddenCount} third-party hidden`
    : `${getSiteDomain(pageHost)}: ${hiddenCount} third-party URLs`;

  renderViews();
  renderTypeFilters();
  renderResults();
}

function renderViews() {
  const tab = (key, label, total) =>
    `<button class="${key === activeView ? 'active' : ''}" data-view="${key}">${label} (${total})</button>`;
  viewsElement.innerHTML =
    tab('ALL', 'URLs', visibleResults.length) +
    tab('PARAMS_PAGE', 'Page params', Object.keys(params.PAGE).length) +
    tab('PARAMS_FILE', 'File params', Object.keys(params.FILE).length);
  for (const button of viewsElement.querySelectorAll('button')) {
    const view = button.dataset.view;
    button.disabled = view !== 'ALL' && !Object.keys(params[view.replace('PARAMS_', '')]).length;
  }
}

function renderTypeFilters() {
  const groupNames = sortedGroupNames();
  typeFiltersElement.hidden = !groupNames.length;
  typeListElement.innerHTML = groupNames.map(groupName =>
    `<label><input type="checkbox" value="${escapeHtml(groupName)}"${hiddenTypes.has(groupName) ? '' : ' checked'}>` +
    `${escapeHtml(groupName)} (${groups[groupName].length})</label>`
  ).join('');
}

function linkTo(url) {
  return `<a href="${escapeHtml(url)}" target="_blank" rel="noreferrer">${escapeHtml(url)}</a>`;
}

function emptyMessage() {
  if (!allResults.length) return 'No URLs found yet.';
  return 'Nothing matches. Check the search box, the own-host switch and the ticked types.';
}

function renderResults() {
  let markup;
  if (activeView === 'PARAMS_FILE' || activeView === 'PARAMS_PAGE') {
    const type = activeView === 'PARAMS_FILE' ? 'FILE' : 'PAGE';
    const parameters = params[type];
    const parameterNames = Object.keys(parameters).sort((first, second) =>
      parameters[second].count - parameters[first].count || first.localeCompare(second));
    currentResults = paramUrls[type]; // export full URLs
    markup = parameterNames.map(parameterName =>
      `<div class="row"><b>${escapeHtml(parameterName)}</b> (${parameters[parameterName].count})` +
      `<div class="example">${linkTo(parameters[parameterName].example)}</div></div>`
    ).join('');
    countElement.textContent = `${parameterNames.length} parameters`;
  } else {
    currentResults = visibleResults;
    markup = sortedGroupNames().filter(groupName => !hiddenTypes.has(groupName)).map(groupName =>
      `<div class="group-title">${escapeHtml(groupName)} (${groups[groupName].length})</div>` +
      groups[groupName].map(url => `<div class="row">${linkTo(url)}</div>`).join('')
    ).join('');
    countElement.textContent = `${currentResults.length} of ${allResults.length} URLs`;
  }
  resultsElement.innerHTML = markup || `<div class="empty">${emptyMessage()}</div>`;
  copyButton.disabled = downloadButton.disabled = !currentResults.length;
}

viewsElement.addEventListener('click', (event) => {
  const tabButton = event.target.closest('button');
  if (!tabButton) return;
  activeView = tabButton.dataset.view;
  renderViews();
  renderResults();
});

searchElement.addEventListener('input', refresh);

ownHostElement.addEventListener('change', () => {
  saveSetting('ownHostOnly', ownHostElement.checked);
  refresh();
});

typeListElement.addEventListener('change', (event) => {
  const checkbox = event.target;
  if (checkbox.checked) hiddenTypes.delete(checkbox.value);
  else hiddenTypes.add(checkbox.value);
  saveSetting('hiddenTypes', [...hiddenTypes]);
  refresh();
});

function setAllTypes(isTicked) {
  for (const groupName of Object.keys(groups)) {
    if (isTicked) hiddenTypes.delete(groupName);
    else hiddenTypes.add(groupName);
  }
  saveSetting('hiddenTypes', [...hiddenTypes]);
  refresh();
}

document.getElementById('tick-all').addEventListener('click', () => setAllTypes(true));
document.getElementById('tick-none').addEventListener('click', () => setAllTypes(false));

// This function is injected into the page itself, so fetch() uses the
// page's own origin/cookies and same-origin script files can be read.
function extractFromPage() {
  return new Promise((resolve) => {
    const pathRegex = /(?<=("|'|%27|`))\/[a-zA-Z0-9_?&=\/\-#.]*(?=("|'|`|%27|%60))/g;
    const absoluteRegex = /https?:\/\/[^\s"'`<>\\{}|^]+/gi;
    const results = new Set();

    function addUrl(candidate) {
      try {
        const parsedUrl = new URL(candidate, location.origin);
        if (/^https?:$/.test(parsedUrl.protocol)) results.add(parsedUrl.href);
      } catch (error) {}
    }

    // Drop punctuation that belongs to the surrounding text, not the URL
    function trimUrl(url) {
      let trimmed = url.replace(/(&gt;|&lt;).*$/, '');
      while (true) {
        const lastCharacter = trimmed.slice(-1);
        const isUnmatchedBracket =
          (lastCharacter === ')' && trimmed.split(')').length > trimmed.split('(').length) ||
          (lastCharacter === ']' && trimmed.split(']').length > trimmed.split('[').length);
        if (!isUnmatchedBracket && !'.,;:!$*'.includes(lastCharacter || ' ')) return trimmed;
        trimmed = trimmed.slice(0, -1);
      }
    }

    function scanText(text) {
      for (const match of text.matchAll(pathRegex)) addUrl(match[0]);
      // Undo JSON and HTML escaping so https:\/\/ and &amp; are read correctly
      const decodedText = text
        .replace(/\\\/|\\u002f/gi, '/')
        .replace(/\\u0026|&amp;/gi, '&')
        .replace(/&quot;|&#39;/g, '"');
      for (const match of decodedText.matchAll(absoluteRegex)) addUrl(trimUrl(match[0]));
    }

    scanText(document.documentElement.outerHTML);

    // Links and resources written as relative addresses in the HTML
    for (const element of document.querySelectorAll('[href], [src], [action]')) {
      for (const attributeName of ['href', 'src', 'action']) {
        const value = (element.getAttribute(attributeName) || '').trim();
        if (value && !value.startsWith('#')) {
          try {
            addUrl(new URL(value, document.baseURI).href);
          } catch (error) {}
        }
      }
    }

    const fetches = Array.from(document.scripts)
      .map(script => script.src)
      .filter(Boolean)
      .map(scriptUrl =>
        fetch(scriptUrl)
          .then(response => response.text())
          .then(scanText)
          .catch(() => {})
      );

    Promise.allSettled(fetches).then(() => {
      resolve(Array.from(results).sort());
    });
  });
}

async function runScan() {
  statusElement.textContent = 'Scanning...';
  render([]);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    statusElement.textContent = 'No active tab.';
    return;
  }
  try {
    pageHost = new URL(tab.url).hostname;
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: extractFromPage
    });
    render(injection.result || []);
    statusElement.textContent = `Scan complete: ${pageHost}`;
  } catch (error) {
    statusElement.textContent = 'Error: ' + error.message;
  }
}

document.getElementById('run').addEventListener('click', runScan);

copyButton.addEventListener('click', async () => {
  await navigator.clipboard.writeText(currentResults.join('\n'));
  copyButton.textContent = 'Copied ✓';
  setTimeout(() => { copyButton.textContent = 'Copy all'; }, 1200);
});

downloadButton.addEventListener('click', () => {
  const blob = new Blob([currentResults.join('\n')], { type: 'text/plain' });
  const downloadUrl = URL.createObjectURL(blob);
  const fileName = activeView === 'ALL' ? 'extracted-urls.txt'
    : `extracted-urls-${activeView.toLowerCase().replace(/_/g, '-')}.txt`;
  chrome.downloads.download({ url: downloadUrl, filename: fileName });
});

// Auto-run on open
runScan();