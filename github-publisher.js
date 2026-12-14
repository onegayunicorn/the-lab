(() => {
  const t = (key, values) => window.miniappI18n?.t(key, values) ?? key;
  const API = 'https://api.github.com';
  const DEFAULT_OWNER = 'onegayunicorn';
  const DEFAULT_REPO = 'the-lab';
  const DEFAULT_BRANCH = 'main';
  const APP_FILES = [
    'icon.svg', 'index.html', 'locales/en.json', 'manifest.webmanifest', 'miniapp.i18n.json',
    'main.js', 'styles.css', 'state-transition.css', 'state-transition.js', 'oscillator.css', 'oscillator.js',
    'sim-brain.css', 'sim-brain.js', 'sim-workbench.css', 'sim-workbench.js', 'nova-spire.css', 'nova-spire.js',
    'settings.css', 'settings.js', 'sw.js', 'ledger.js', 'ledger-ui.js', 'vector_tracker_server.js', 'vector_tracker_server.py', 'github-publisher.css', 'github-publisher.js'
  ];
  const publisher = { token: '', user: null, busy: false, dialog: null, output: null, progress: null, status: null, validated: false };
  const $ = (id) => document.getElementById(id);
  const safeText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

  function loadStyles() {
    if (document.querySelector('link[data-github-publisher-style]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = './github-publisher.css'; link.dataset.githubPublisherStyle = 'true';
    document.head.append(link);
  }

  function makeButton(labelKey, id, extra = '') {
    const button = document.createElement('button');
    button.type = 'button'; button.id = id; button.className = `github-publisher-button${extra ? ` ${extra}` : ''}`;
    button.textContent = t(labelKey); return button;
  }

  function setOutput(message, tone = '') {
    if (!publisher.output) return;
    publisher.output.textContent = message;
    publisher.output.className = `github-publisher-output${tone ? ` ${tone}` : ''}`;
  }

  function setStatus(message, tone = '') {
    if (!publisher.status) return;
    publisher.status.textContent = message;
    publisher.status.classList.remove('is-success', 'is-error', 'is-warning');
    if (tone === 'success') publisher.status.classList.add('is-success');
    else if (tone === 'error') publisher.status.classList.add('is-error');
    else if (tone === 'warning') publisher.status.classList.add('is-warning');
  }

  function setBusy(busy) {
    publisher.busy = busy;
    document.querySelectorAll('[data-github-action]').forEach((button) => { button.disabled = busy; });
    if (publisher.progress) publisher.progress.hidden = !busy;
  }

  function apiHeaders() {
    return { Accept: 'application/vnd.github+json', Authorization: `Bearer ${publisher.token}`, 'X-GitHub-Api-Version': '2022-11-28' };
  }

  async function githubRequest(path, options = {}) {
    if (!publisher.token) throw new Error(t('githubPublisher.loginRequired'));
    const response = await fetch(`${API}${path}`, { ...options, headers: { ...apiHeaders(), ...(options.headers || {}) } });
    let data = null;
    try { data = await response.json(); } catch (error) { data = null; }
    if (!response.ok) {
      const detail = safeText(data?.message);
      const error = new Error(detail || t('githubPublisher.requestFailed', { status: response.status }));
      error.status = response.status; throw error;
    }
    return data;
  }

  function repoParts() {
    const owner = $('github-owner')?.value.trim() || DEFAULT_OWNER;
    const repo = $('github-repo')?.value.trim() || DEFAULT_REPO;
    const branch = $('github-branch')?.value.trim() || DEFAULT_BRANCH;
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo) || !/^[A-Za-z0-9_.-]+$/.test(branch)) throw new Error(t('githubPublisher.invalidRepo'));
    return { owner, repo, branch, base: `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}` };
  }

  async function login() {
    const token = $('github-token')?.value.trim();
    if (!token) { setOutput(t('githubPublisher.enterToken'), 'error'); return; }
    publisher.token = token;
    setBusy(true); setOutput(t('githubPublisher.checkingToken'));
    try {
      const repo = repoParts();
      const user = await githubRequest('/user');
      await githubRequest(`${repo.base}`);
      publisher.user = user;
      setStatus(t('githubPublisher.signedInAs', { user: user.login || 'GitHub user' }), 'success');
      setOutput(t('githubPublisher.loginSuccess', { repo: `${repo.owner}/${repo.repo}` }), 'success');
      $('github-token').value = '';
      $('github-token').setAttribute('placeholder', t('githubPublisher.tokenActive'));
      $('github-login').textContent = t('githubPublisher.recheck');
      $('github-publish').disabled = false; $('github-pages').disabled = false;
    } catch (error) {
      publisher.token = ''; publisher.user = null;
      setStatus(t('githubPublisher.notConnected'), 'error'); setOutput(error.message || t('githubPublisher.loginFailed'), 'error');
    } finally { setBusy(false); }
  }

  function encodeBase64(buffer) {
    const bytes = new Uint8Array(buffer); let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }

  function isLocalAsset(value) {
    return value && !value.startsWith('#') && !/^(https?:|data:|mailto:|javascript:|\/)/i.test(value);
  }

  function referencedAssets(html) {
    const assets = new Set();
    const pattern = /(?:src|href)=["']([^"']+)["']/gi;
    let match;
    while ((match = pattern.exec(html))) if (isLocalAsset(match[1])) assets.add(match[1].split('#')[0].split('?')[0].replace(/^\.\//, ''));
    return [...assets];
  }

  async function validateAppFiles() {
    const paths = [...new Set(APP_FILES)];
    if (paths.some((path) => !/^[A-Za-z0-9._/-]+$/.test(path) || path.includes('..'))) throw new Error(t('githubPublisher.invalidFileList'));
    const responses = await Promise.all(paths.map(async (path) => {
      const response = await fetch(`./${path}`, { cache: 'no-store' });
      return { path, response };
    }));
    const missing = responses.filter(({ response }) => !response.ok).map(({ path }) => path);
    if (missing.length) throw new Error(t('githubPublisher.fileUnavailable', { path: missing.join(', ') }));
    const listed = new Set(paths);
    const htmlReferences = [];
    for (const item of responses.filter(({ path }) => path.endsWith('.html'))) htmlReferences.push(...referencedAssets(await item.response.clone().text()));
    // Ignore platform-managed runtime paths (injected into served HTML under _miniapp/); they are not app files to commit.
    const missingReferences = [...new Set(htmlReferences)].filter((path) => !listed.has(path) && !path.replace(/^\.\//, '').startsWith('_miniapp/'));
    if (missingReferences.length) throw new Error(t('githubPublisher.referenceUnavailable', { path: missingReferences.join(', ') }));
    for (const { path, response } of responses) {
      const text = await response.clone().text();
      if (!text.trim()) throw new Error(t('githubPublisher.emptyFile', { path }));
      if (path.endsWith('.json')) {
        try { JSON.parse(text); } catch (error) { throw new Error(t('githubPublisher.invalidJson', { path })); }
      }
      // Do not eval downloaded JavaScript: restrictive iframe CSPs may block it. Client scripts are parsed at app boot; server assets are checked for availability and non-empty content here.
    }
    publisher.validated = true;
    return paths;
  }

  async function buildI18nRuntimeAssets() {
    const i18nResponse = await fetch('./miniapp.i18n.json', { cache: 'no-store' });
    if (!i18nResponse.ok) throw new Error(t('githubPublisher.fileUnavailable', { path: 'miniapp.i18n.json' }));
    const i18nConfig = JSON.parse(await i18nResponse.text());
    const sourceLocale = i18nConfig.sourceLocale || 'en';
    const catalogResponse = await fetch(`./locales/${sourceLocale}.json`, { cache: 'no-store' });
    if (!catalogResponse.ok) throw new Error(t('githubPublisher.fileUnavailable', { path: `locales/${sourceLocale}.json` }));
    const catalogText = await catalogResponse.text();
    const manifest = { version: 1, sourceLocale, availableLocales: [sourceLocale] };
    const encoder = new TextEncoder();
    return [
      { path: '_miniapp/i18n/manifest.json', content: encodeBase64(encoder.encode(JSON.stringify(manifest, null, 2))) },
      { path: `_miniapp/i18n/${sourceLocale}.json`, content: encodeBase64(encoder.encode(catalogText)) }
    ];
  }

  async function readAppFiles() {
    await validateAppFiles();
    const files = [];
    for (let index = 0; index < APP_FILES.length; index += 1) {
      const path = APP_FILES[index];
      const response = await fetch(`./${path}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(t('githubPublisher.fileUnavailable', { path }));
      files.push({ path, content: encodeBase64(await response.arrayBuffer()) });
      if (publisher.progress) publisher.progress.querySelector('span').style.width = `${Math.round(((index + 1) / APP_FILES.length) * 45)}%`;
    }
    files.push(...await buildI18nRuntimeAssets());
    files.push({ path: '.nojekyll', content: encodeBase64(new TextEncoder().encode('')) });
    return files;
  }

  async function publishCommit() {
    if (!publisher.token) { setOutput(t('githubPublisher.loginRequired'), 'error'); return; }
    setBusy(true); setOutput(t('githubPublisher.collectingFiles'));
    try {
      const repo = repoParts();
      const files = await readAppFiles();
      const ref = await githubRequest(`${repo.base}/git/ref/heads/${encodeURIComponent(repo.branch)}`);
      const parentSha = ref.object?.sha;
      if (!parentSha) throw new Error(t('githubPublisher.branchUnavailable'));
      const parentCommit = await githubRequest(`${repo.base}/git/commits/${parentSha}`);
      const entries = [];
      for (let index = 0; index < files.length; index += 1) {
        const blob = await githubRequest(`${repo.base}/git/blobs`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: files[index].content, encoding: 'base64' }) });
        entries.push({ path: files[index].path, mode: '100644', type: 'blob', sha: blob.sha });
        if (publisher.progress) publisher.progress.querySelector('span').style.width = `${45 + Math.round(((index + 1) / files.length) * 40)}%`;
      }
      const tree = await githubRequest(`${repo.base}/git/trees`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base_tree: parentCommit.tree.sha, tree: entries }) });
      const commit = await githubRequest(`${repo.base}/git/commits`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: t('githubPublisher.commitMessage'), tree: tree.sha, parents: [parentSha] }) });
      await githubRequest(`${repo.base}/git/refs/heads/${encodeURIComponent(repo.branch)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sha: commit.sha, force: false }) });
      const verifiedRef = await githubRequest(`${repo.base}/git/ref/heads/${encodeURIComponent(repo.branch)}`);
      if (verifiedRef.object?.sha !== commit.sha) throw new Error(t('githubPublisher.pushUnverified'));
      if (publisher.progress) publisher.progress.querySelector('span').style.width = '100%';
      setOutput(t('githubPublisher.commitSuccess', { repo: `${repo.owner}/${repo.repo}`, branch: repo.branch }), 'success');
      setStatus(t('githubPublisher.published'), 'success');
    } catch (error) { setOutput(error.message || t('githubPublisher.publishFailed'), 'error'); setStatus(t('githubPublisher.publishFailed'), 'error'); }
    finally { setBusy(false); }
  }

  async function deployPages() {
    if (!publisher.token) { setOutput(t('githubPublisher.loginRequired'), 'error'); return; }
    setBusy(true); setOutput(t('githubPublisher.pagesChecking'));
    try {
      const repo = repoParts();
      await validateAppFiles();
      let pages;
      try { pages = await githubRequest(`${repo.base}/pages`); } catch (error) {
        if (error.status !== 404) throw error;
        pages = await githubRequest(`${repo.base}/pages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: { branch: repo.branch, path: '/' } }) });
      }
      await githubRequest(`${repo.base}/pages/builds`, { method: 'POST', headers: { 'Content-Type': 'application/json' } });
      const url = pages?.html_url || `https://${repo.owner}.github.io/${repo.repo}/`;
      setOutput(t('githubPublisher.pagesSuccess', { url }), 'success'); setStatus(t('githubPublisher.pagesReady'), 'success');
    } catch (error) { setOutput(error.message || t('githubPublisher.pagesFailed'), 'error'); setStatus(t('githubPublisher.pagesFailed'), 'error'); }
    finally { setBusy(false); }
  }

  function buildDialog() {
    if ($('github-publisher-dialog')) return $('github-publisher-dialog');
    const dialog = document.createElement('dialog'); dialog.id = 'github-publisher-dialog'; dialog.className = 'github-publisher-dialog';
    dialog.innerHTML = `<form method="dialog" aria-labelledby="github-publisher-title"><header><div><h3 id="github-publisher-title">${t('githubPublisher.title')}</h3><p>${t('githubPublisher.description')}</p></div><button class="github-publisher-close" id="github-publisher-close" type="button" aria-label="${t('githubPublisher.close')}">×</button></header><div class="github-publisher-grid"><label class="github-publisher-field"><span>${t('githubPublisher.owner')}</span><input id="github-owner" value="${DEFAULT_OWNER}" autocomplete="off"></label><label class="github-publisher-field"><span>${t('githubPublisher.repository')}</span><input id="github-repo" value="${DEFAULT_REPO}" autocomplete="off"></label><label class="github-publisher-field"><span>${t('githubPublisher.branch')}</span><input id="github-branch" value="${DEFAULT_BRANCH}" autocomplete="off"></label><label class="github-publisher-field full"><span>${t('githubPublisher.token')}</span><input id="github-token" type="password" autocomplete="off" spellcheck="false" placeholder="${t('githubPublisher.tokenPlaceholder')}"></label></div><div class="github-publisher-note"><strong>${t('githubPublisher.securityLabel')}</strong> ${t('githubPublisher.securityNote')}</div><div class="github-publisher-progress" id="github-publisher-progress" hidden><span></span></div><p class="github-publisher-output" id="github-publisher-output" role="status" aria-live="polite"></p><div class="github-publisher-toolbar"><button class="github-publisher-button" id="github-login" data-github-action type="button">${t('githubPublisher.login')}</button><button class="github-publisher-button primary" id="github-publish" data-github-action type="button" disabled>${t('githubPublisher.push')}</button><button class="github-publisher-button pages" id="github-pages" data-github-action type="button" disabled>${t('githubPublisher.deployPages')}</button></div></form>`;
    document.body.append(dialog); publisher.dialog = dialog; publisher.output = $('github-publisher-output'); publisher.progress = $('github-publisher-progress');
    $('github-login').addEventListener('click', () => { void login(); }); $('github-publish').addEventListener('click', () => { void publishCommit(); }); $('github-pages').addEventListener('click', () => { void deployPages(); }); $('github-publisher-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
    return dialog;
  }

  function openPublisher(showPages = false) {
    const dialog = buildDialog();
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    if (showPages) setOutput(t('githubPublisher.loginBeforePages'));
  }

  function mountSettings() {
    if (document.documentElement.dataset.githubSettingsEvents === 'ready') return;
    document.documentElement.dataset.githubSettingsEvents = 'ready';
    document.addEventListener('settings:github-action', (event) => {
      if (event.detail === 'pages') { openPublisher(true); return; }
      openPublisher(false);
      if (event.detail === 'push') {
        if (publisher.token) void publishCommit();
        else setOutput(t('githubPublisher.loginRequired'), 'error');
      }
    });
  }

  function buildProfileLink() {
    const link = document.createElement('a');
    link.className = 'github-profile-link';
    link.href = 'https://github.com/onegayunicorn';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('aria-label', t('novaSpire.githubAria'));
    const emblem = document.createElement('span');
    emblem.className = 'github-profile-emblem';
    emblem.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('role', 'presentation');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M12 2.2a9.8 9.8 0 0 0-3.1 19.1c.5.1.7-.2.7-.5v-1.8c-2.8.6-3.4-1.2-3.4-1.2-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 0 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.5-1.1-4.5-4.9 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.7 1a9.3 9.3 0 0 1 4.9 0c1.9-1.3 2.7-1 2.7-1 .5 1.4.2 2.4.1 2.7.7.7 1 1.6 1 2.7 0 3.8-2.3 4.6-4.5 4.9.3.3.6 1 .6 1.9v2.8c0 .3.2.6.7.5A9.8 9.8 0 0 0 12 2.2Z');
    svg.append(path);
    emblem.append(svg);
    const copy = document.createElement('span');
    copy.className = 'github-profile-copy';
    const label = document.createElement('strong');
    label.textContent = t('novaSpire.githubLabel');
    const tag = document.createElement('small');
    tag.textContent = t('novaSpire.githubTag');
    copy.append(label, tag);
    link.append(emblem, copy);
    return link;
  }

  function mountProfileLink() {
    const host = $('settings-github-profile');
    if (!host) return;
    if (host.querySelector('.github-profile-link')) return;
    host.append(buildProfileLink());
  }

  function mount() {
    loadStyles();
    const settingsStatus = $('settings-github-feedback');
    if (settingsStatus && !publisher.status) publisher.status = settingsStatus;
    if (settingsStatus && !settingsStatus.textContent) settingsStatus.textContent = t('githubPublisher.notConnected');
    mountProfileLink();
    mountSettings();
  }

  document.addEventListener('DOMContentLoaded', mount);
  document.addEventListener('miniapp:locale-changed', mount);
})();
