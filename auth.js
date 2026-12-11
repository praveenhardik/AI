/**
 * IPD_AI login gate, demo session and demo search history.
 *
 * Everything is stored in this browser only (localStorage / sessionStorage).
 * Passwords are stored as salted SHA-256 hashes, never in plain text.
 */
(function () {
  'use strict';

  const ACCOUNTS_KEY = 'nexusai_accounts_v1';
  const SESSION_KEY = 'nexusai_session_v1';
  const PENDING_SEARCH_KEY = 'nexusai_pending_search_v1';
  const HISTORY_KEY = 'nexusai_demo_search_history_v1';
  const MAX_HISTORY = 50;
  const MIN_PASSWORD = 6;
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const $ = (id) => document.getElementById(id);
  const body = document.body;

  // ---------- Safe storage helpers (storage can be blocked or full) ----------
  function readStore(store, key, fallback) {
    try {
      const raw = store.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function writeStore(store, key, value) {
    try {
      store.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }
  function removeStore(store, key) {
    try {
      store.removeItem(key);
    } catch (e) { /* ignore */ }
  }
  const persist = {
    get: (k, f) => readStore(localStorage, k, f),
    set: (k, v) => writeStore(localStorage, k, v),
  };
  const tab = {
    get: (k, f) => readStore(sessionStorage, k, f),
    set: (k, v) => writeStore(sessionStorage, k, v),
    del: (k) => removeStore(sessionStorage, k),
  };

  // ---------- Element refs ----------
  const authScreen = $('auth-screen');
  const searchInput = $('chat-search-input');
  const searchMenu = $('search-history-menu');
  const searchStatus = $('search-status');
  const chatHistoryList = $('chat-history-list');
  const authHistory = $('auth-history');
  const authHistoryList = $('auth-history-list');
  const searchBackBtn = $('search-back-btn');
  const searchForwardBtn = $('search-forward-btn');

  // ---------- Accounts & hashing ----------
  function normEmail(value) {
    return String(value || '').trim().toLowerCase();
  }
  function getAccounts() {
    const list = persist.get(ACCOUNTS_KEY, []);
    return Array.isArray(list) ? list : [];
  }
  function findAccount(email) {
    const e = normEmail(email);
    return getAccounts().find((a) => a.email === e) || null;
  }
  function toHex(buffer) {
    return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  function randomSalt() {
    const bytes = new Uint8Array(16);
    if (window.crypto && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return toHex(bytes);
  }
  async function hashPassword(password, salt) {
    const text = salt + ':' + password;
    if (window.crypto && crypto.subtle) {
      try {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return toHex(digest);
      } catch (e) { /* fall through */ }
    }
    // Fallback for browsers without Web Crypto (rare; non-secure contexts only)
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return 'fnv-' + h.toString(16);
  }

  // ---------- Demo session state ----------
  function getSession() {
    return tab.get(SESSION_KEY, null);
  }
  function isDemo() {
    const s = getSession();
    return !!(s && s.type === 'demo');
  }

  // ---------- Small DOM helpers ----------
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function setMessage(node, text, ok) {
    node.textContent = text || '';
    node.classList.toggle('ok', !!ok);
  }
  function formatTime(iso) {
    try {
      return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
    } catch (e) {
      return '';
    }
  }
  function resultLabel(n) {
    return n === 1 ? '1 result' : n + ' results';
  }

  // ---------- Login screen views ----------
  const views = {
    signin: { form: $('signin-form'), title: 'Sign in', subtitle: 'Welcome back. Sign in to continue to IPD_AI.' },
    create: { form: $('create-form'), title: 'Create account', subtitle: 'Create an IPD_AI account on this device.' },
    forgot: { form: $('forgot-form'), title: 'Reset password', subtitle: 'Enter your account email and choose a new password.' },
  };

  function showView(name) {
    Object.keys(views).forEach((key) => {
      views[key].form.hidden = key !== name;
    });
    $('auth-title').textContent = views[name].title;
    $('auth-subtitle').textContent = views[name].subtitle;
    $('auth-links-row').hidden = name !== 'signin';
    $('auth-message').textContent = '';
    $('auth-message').classList.remove('ok');
  }

  function clearErrors() {
    document.querySelectorAll('.auth-error').forEach((n) => setMessage(n, ''));
  }

  // ---------- Sign in / create / reset ----------
  async function handleSignIn(e) {
    e.preventDefault();
    const msg = $('signin-error');
    clearErrors();
    const email = normEmail($('signin-email').value);
    const password = $('signin-password').value;
    if (!email || !password) return setMessage(msg, 'Enter your email and password.');

    const account = findAccount(email);
    if (!account) return setMessage(msg, 'No account found for this email. Create an account first.');

    const hash = await hashPassword(password, account.salt);
    if (hash !== account.hash) return setMessage(msg, 'Incorrect password. Try again or use Forgot password.');

    $('signin-password').value = '';
    startAccountSession(email);
  }

  async function handleCreate(e) {
    e.preventDefault();
    const msg = $('create-error');
    clearErrors();
    const email = normEmail($('create-email').value);
    const password = $('create-password').value;
    const confirm = $('create-confirm').value;

    if (!EMAIL_RE.test(email)) return setMessage(msg, 'Enter a valid email address.');
    if (password.length < MIN_PASSWORD) return setMessage(msg, 'Password must be at least ' + MIN_PASSWORD + ' characters.');
    if (password !== confirm) return setMessage(msg, 'Passwords do not match.');
    if (findAccount(email)) return setMessage(msg, 'An account with this email already exists. Sign in instead.');

    const salt = randomSalt();
    const hash = await hashPassword(password, salt);
    const accounts = getAccounts();
    accounts.push({ email, salt, hash, createdAt: new Date().toISOString() });
    if (!persist.set(ACCOUNTS_KEY, accounts)) {
      return setMessage(msg, 'Browser storage is blocked, so the account could not be saved.');
    }
    startAccountSession(email);
  }

  async function handleReset(e) {
    e.preventDefault();
    const msg = $('forgot-error');
    clearErrors();
    const email = normEmail($('forgot-email').value);
    const password = $('forgot-password').value;
    const confirm = $('forgot-confirm').value;

    const accounts = getAccounts();
    const index = accounts.findIndex((a) => a.email === email);
    if (index === -1) return setMessage(msg, 'No account found for this email on this device.');
    if (password.length < MIN_PASSWORD) return setMessage(msg, 'Password must be at least ' + MIN_PASSWORD + ' characters.');
    if (password !== confirm) return setMessage(msg, 'Passwords do not match.');

    const salt = randomSalt();
    accounts[index] = Object.assign({}, accounts[index], { salt, hash: await hashPassword(password, salt) });
    if (!persist.set(ACCOUNTS_KEY, accounts)) {
      return setMessage(msg, 'Browser storage is blocked, so the password could not be changed.');
    }

    $('forgot-form').reset();
    $('signin-email').value = email;
    showView('signin');
    setMessage($('auth-message'), 'Password updated. Sign in with your new password.', true);
  }

  // ---------- Entering / leaving the app ----------
  function enterApp() {
    body.classList.remove('auth-locked');
    authScreen.setAttribute('aria-hidden', 'true');
    const pending = tab.get(PENDING_SEARCH_KEY, null);
    if (pending) {
      tab.del(PENDING_SEARCH_KEY);
      // run after app.js has bound its listeners
      setTimeout(() => { runSearch(pending); commitNavStep(pending); }, 0);
    }
  }

  function startAccountSession(email) {
    tab.set(SESSION_KEY, { type: 'account', email, startedAt: new Date().toISOString() });
    enterApp();
  }

  function startDemoSession(initialQuery) {
    tab.set(SESSION_KEY, { type: 'demo', startedAt: new Date().toISOString() });
    if (initialQuery) tab.set(PENDING_SEARCH_KEY, initialQuery);
    enterApp();
  }

  function signOut() {
    // Closing a demo session deletes its search history
    if (isDemo()) persist.set(HISTORY_KEY, []);
    hideMenu();
    tab.del(SESSION_KEY);
    searchInput.value = '';
    navCurrent = '';
    updateNavButtons();
    updateStatus();
    body.classList.add('auth-locked');
    authScreen.setAttribute('aria-hidden', 'false');
    ['signin-password', 'create-password', 'create-confirm', 'forgot-password', 'forgot-confirm'].forEach((id) => {
      $(id).value = '';
    });
    clearErrors();
    showView('signin');
    renderLoginHistory();
  }

  // ---------- Search back / forward (browser history) ----------
  // Each committed search (Enter, leaving the box, or picking a recent search) is pushed
  // onto the browser history, so the browser's own back/forward buttons and the in-app
  // arrows both move between searches. A new search drops any forward steps.
  let navIndex = 0;      // position of the current search in the history
  let navMax = 0;        // furthest position that forward navigation can reach
  let navCurrent = '';   // search text at the current position

  function commitNavStep(query) {
    const q = String(query || '').trim();
    if (!q || q === navCurrent) return;
    navIndex += 1;
    navCurrent = q;
    navMax = navIndex;
    history.pushState({ nexusSearch: true, i: navIndex, q: q }, '', location.href);
    updateNavButtons();
  }

  function updateNavButtons() {
    searchBackBtn.disabled = navIndex <= 0;
    searchForwardBtn.disabled = navIndex >= navMax;
  }

  function applyNavState(index, query) {
    navIndex = index;
    navCurrent = query;
    navMax = Math.max(navMax, navIndex);
    searchInput.value = query;
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    hideMenu();
    updateNavButtons();
  }

  function goBackSearch() {
    if (navIndex > 0) history.back();
  }
  function goForwardSearch() {
    if (navIndex < navMax) history.forward();
  }

  window.addEventListener('popstate', (e) => {
    const s = e.state;
    if (!s || !s.nexusSearch) return;
    applyNavState(s.i, s.q || '');
  });

  // ---------- Demo search history ----------
  function getHistory() {
    const list = persist.get(HISTORY_KEY, []);
    return Array.isArray(list) ? list : [];
  }

  function currentResultCount() {
    return chatHistoryList.querySelectorAll('.chat-history-item').length;
  }

  // Saved only when the user leaves the search (blur, Enter, sign out, closing the page).
  function recordSearch(query) {
    const q = String(query || '').trim();
    if (!q || !isDemo()) return;
    const entry = { q, matches: currentResultCount(), at: new Date().toISOString() };
    const rest = getHistory().filter((h) => String(h.q).toLowerCase() !== q.toLowerCase());
    persist.set(HISTORY_KEY, [entry].concat(rest).slice(0, MAX_HISTORY));
    renderLoginHistory();
  }

  function clearHistory() {
    persist.set(HISTORY_KEY, []);
    renderSearchMenu();
    renderLoginHistory();
  }

  function runSearch(query) {
    searchInput.value = query;
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
    hideMenu();
  }

  // Live result line under the sidebar search, always matching the list below it.
  function updateStatus() {
    const q = searchInput.value.trim();
    if (!q) {
      searchStatus.hidden = true;
      return;
    }
    const n = currentResultCount();
    searchStatus.hidden = false;
    searchStatus.textContent = n === 0
      ? 'No results for "' + q + '"'
      : resultLabel(n) + ' for "' + q + '"';
  }

  function showMenu() {
    renderSearchMenu();
    if (!searchMenu.hidden) return;
    if (!getHistory().length) return;
    searchMenu.hidden = false;
  }
  function hideMenu() {
    searchMenu.hidden = true;
  }

  function renderSearchMenu() {
    searchMenu.textContent = '';
    const history = getHistory();
    if (!history.length) {
      searchMenu.hidden = true;
      return;
    }
    const title = el('div', 'search-history-title', 'Recent demo searches');
    searchMenu.appendChild(title);
    history.slice(0, 8).forEach((h) => {
      const item = el('button', 'search-history-item');
      item.type = 'button';
      item.appendChild(el('span', 'search-history-q', h.q));
      item.appendChild(el('small', '', resultLabel(h.matches)));
      // mousedown keeps the search box focused, so the menu does not close first
      item.addEventListener('mousedown', (e) => e.preventDefault());
      item.addEventListener('click', () => { commitNavStep(h.q); runSearch(h.q); });
      searchMenu.appendChild(item);
    });
    const clear = el('button', 'search-history-clear', 'Clear history');
    clear.type = 'button';
    clear.addEventListener('mousedown', (e) => e.preventDefault());
    clear.addEventListener('click', clearHistory);
    searchMenu.appendChild(clear);
  }

  function renderLoginHistory() {
    const history = getHistory();
    authHistoryList.textContent = '';
    authHistory.hidden = !history.length;
    if (!history.length) return;
    history.slice(0, 5).forEach((h) => {
      const item = el('button', 'auth-history-item');
      item.type = 'button';
      const text = el('span', 'auth-history-q', h.q);
      const meta = el('small', '', resultLabel(h.matches) + ' · ' + formatTime(h.at));
      item.appendChild(text);
      item.appendChild(meta);
      item.addEventListener('click', () => startDemoSession(h.q));
      authHistoryList.appendChild(item);
    });
  }

  // ---------- Wiring ----------
  function bind() {
    $('signin-form').addEventListener('submit', handleSignIn);
    $('create-form').addEventListener('submit', handleCreate);
    $('forgot-form').addEventListener('submit', handleReset);

    $('link-forgot').addEventListener('click', () => showView('forgot'));
    $('link-create').addEventListener('click', () => showView('create'));
    document.querySelectorAll('[data-back-to-signin]').forEach((b) => {
      b.addEventListener('click', () => showView('signin'));
    });

    $('demo-session-btn').addEventListener('click', () => startDemoSession(''));
    $('sign-out-btn').addEventListener('click', signOut);
    // Top bar Sign In: leave the app and show the sign-in page
    $('top-sign-in-btn').addEventListener('click', signOut);

    searchInput.addEventListener('focus', () => {
      if (isDemo() && !searchInput.value.trim()) showMenu();
    });
    searchInput.addEventListener('input', () => {
      if (searchInput.value.trim()) hideMenu();
      else if (isDemo()) showMenu();
      // wait one tick so the app has re-rendered the list first
      setTimeout(updateStatus, 0);
    });
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        recordSearch(searchInput.value);
        commitNavStep(searchInput.value);
        hideMenu();
      } else if (e.key === 'Escape') {
        hideMenu();
      }
    });
    searchInput.addEventListener('blur', () => {
      recordSearch(searchInput.value);
      commitNavStep(searchInput.value);
      hideMenu();
    });
    // Mousedown is cancelled so the search box keeps focus and does not commit a step first
    [searchBackBtn, searchForwardBtn].forEach((b) => b.addEventListener('mousedown', (e) => e.preventDefault()));
    searchBackBtn.addEventListener('click', goBackSearch);
    searchForwardBtn.addEventListener('click', goForwardSearch);
    // Keep the result line in step with the list, including after IndexedDB chats load
    new MutationObserver(updateStatus).observe(chatHistoryList, { childList: true });
    window.addEventListener('pagehide', () => recordSearch(searchInput.value));
  }

  function init() {
    // Mark the page's own entry as the starting point of the search history
    history.replaceState({ nexusSearch: true, i: 0, q: '' }, '', location.href);
    bind();
    showView('signin');
    renderLoginHistory();
    if (getSession()) {
      enterApp();
    } else {
      body.classList.add('auth-locked');
      authScreen.setAttribute('aria-hidden', 'false');
    }
  }

  // Lets app.js check whether the current session is a demo session
  window.NexusAuth = { isDemo: isDemo };

  init();
})();
