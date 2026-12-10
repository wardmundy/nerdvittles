'use strict';

// Page helpers for the static search results page and global search redirects.
// The active search provider renders matches into the dedicated page form.

// --- Small utilities ---
function sspGetQueryParam(name) {
  try {
    const params = new URLSearchParams(window.location.search);
    const val = params.get(name);
    return val ? val : '';
  } catch (_) { return ''; }
}

function sspSafeNavigationUrl(value) {
  try {
    const url = new URL(String(value || ''), window.location.origin + '/');
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return null;

    const trustedOrigins = [window.location.origin];
    if (window.ssp_search && Array.isArray(ssp_search.trusted_navigation_origins)) {
      ssp_search.trusted_navigation_origins.forEach(function(origin) {
        try {
          const trusted = new URL(String(origin));
          if (/^https?:$/.test(trusted.protocol) && !trusted.username && !trusted.password) {
            trustedOrigins.push(trusted.origin);
          }
        } catch (_) {}
      });
    }

    if (trustedOrigins.indexOf(url.origin) === -1) return null;
    return url.toString();
  } catch (_) {
    return null;
  }
}

// Derive the static export base path (e.g., '/static/') from the ssp-config-path meta tag only.
// Falls back to '/'. Always returns a leading and trailing slash.
function sspGetExportBase() {
  const marker = '/wp-content/';
  const norm = (b) => {
    if (!b) return '/';
    if (b.charAt(0) !== '/') b = '/' + b;
    b = b.replace(/\/+/g, '/');
    if (!b.endsWith('/')) b += '/';
    return b;
  };
  try {
    const meta = document.querySelector("meta[name='ssp-config-path']");
    if (meta) {
      let raw = meta.getAttribute('content') || '/';
      raw = String(raw).trim().replace(/^(https?)\/\//i, '$1://');
      const p = new URL(raw, window.location.origin + '/').pathname || '/';
      const idx = p.indexOf(marker);
      if (idx !== -1) {
        const base = p.substring(0, idx + 1);
        return norm(base || '/');
      }
    }
  } catch (_) {}
  return '/';
}

function sspNormalizeSearchPath(path) {
  return path.replace(/\/index\.html$/, '/').replace(/\/+$/, '');
}

// Keep the results route on the same export and language as the current page.
function sspStaticSearchPath() {
  const base = sspGetExportBase();
  const path = window.location.pathname;
  const relative = path.startsWith(base) ? path.slice(base.length) : path;
  const first = relative.split('/').filter(Boolean)[0] || '';
  const configured = (window.ssp_search && ssp_search.static_search_path) || '/__qs/index.html';
  const route = configured.replace(/^\/+/, '');
  const plain = base + route;
  if (!/^[a-z]{2,3}(?:[-_][a-z0-9]{2,4}){0,2}$/i.test(first) || sspNormalizeSearchPath(path) === sspNormalizeSearchPath(plain)) return plain;
  const prefix = base + first + '/';
  const localized = prefix + route;
  if (sspNormalizeSearchPath(path) === sspNormalizeSearchPath(localized)) return localized;
  if (route.split('/')[0] === first) return plain;

  const language = document.documentElement.lang.toLowerCase().split(/[-_]/)[0];
  if (!language || first.toLowerCase().split(/[-_]/)[0] === language) return localized;
  // Language plugins can put the native search URL under a custom language slug.
  if (window.ssp_search && ssp_search.search_url) {
    try {
      const nativePath = new URL(ssp_search.search_url, window.location.origin).pathname;
      if (nativePath.startsWith(prefix) || nativePath.startsWith('/' + first + '/')) return localized;
    } catch (_) {}
  }
  return plain;
}

function sspIsStaticExport() {
  const context = document.querySelector("meta[name='ssp-render-context']");
  if (context) return context.content === 'static';
  // Older exports do not have the render-context marker.
  if (document.querySelector("meta[name='ssp-config-path']")) return true;
  try {
    return !!window.ssp_search && new URL(ssp_search.search_url || '/', window.location.origin).host !== window.location.host;
  } catch (_) { return false; }
}

function sspIsOnStaticSearchPage() {
  if (!sspIsStaticExport()) return false;
  return sspNormalizeSearchPath(window.location.pathname) === sspNormalizeSearchPath(sspStaticSearchPath());
}

// Use the existing translated theme heading when it contains the exported seed term.
function sspEnsureHeadingPlaceholder(search, target, native) {
  if (document.getElementById('ssp-term')) return;
  const span = document.createElement('span');
  span.id = 'ssp-term';
  const selector = 'h1, h2, h3, .page-title, .archive-title, .search-title, .wp-block-query-title';
  const outside = document.querySelectorAll('.page-title, .archive-title, .search-title, .wp-block-query-title');
  const headings = new Set([...target.querySelectorAll(selector), ...outside]);
  for (const heading of headings) {
    if (native.some(node => node.contains(heading))) continue;
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const match = /\btest\b/i.exec(node.data);
      if (match) {
        const token = node.splitText(match.index);
        token.splitText(match[0].length);
        token.replaceWith(span);
        return;
      }
    }
  }
  const title = document.createElement('h1');
  title.className = 'ssp-search-heading';
  const heading = window.ssp_search?.results_heading || 'Searched for:';
  title.append(document.createTextNode(heading + ' '), span);
  search.before(title);
}

// Mount one results widget in the content area. Header and footer forms remain query inputs.
function sspMountResultsForm() {
  const config = window.ssp_search;
  if (!config) return null;
  const complete = node => node && node.querySelector('form.search-form .search-input') &&
    node.querySelector('.search-auto-complete') && node.querySelector('.result');
  const mounted = Array.from(document.querySelectorAll('.ssp-search--page')).find(complete);
  if (mounted) return mounted;

  const candidates = [].concat(config.selectors || [], 'main', '[role="main"]', '#primary', config.custom_selector);
  let target;
  for (const selector of candidates) {
    if (!selector || typeof selector !== 'string') continue;
    try { target = document.querySelector(selector); } catch (_) { continue; }
    if (target) break;
  }
  if (!target) target = document.querySelector('.ssp-search');
  if (!target) return null;
  target = target.closest('.ssp-search') || target;

  const mode = config.inject_mode || 'replace';
  const listings = '.search-results, .hfeed, .posts, .wp-block-query, .no-results, article.entry, article.hentry, article.post';
  // A default selector such as .wp-block-post-content can match inside the first seed result.
  const main = target.closest('main, [role="main"], #primary');
  const listing = target.closest(listings);
  if (mode === 'replace' && target.matches('.entry-content, .wp-block-post-content') &&
      main && listing && main.contains(listing)) target = main;
  const native = mode === 'replace' ? Array.from(target.querySelectorAll(listings +
    ', :scope > article, :scope > .hentry, .navigation.pagination, .posts-navigation')) : [];
  let search = target.matches('.ssp-search') && complete(target) ? target :
    Array.from(target.querySelectorAll('.ssp-search')).find(node => complete(node) && !node.closest('header, nav, aside, footer'));
  if (!search) {
    if (!config.html || target.closest('form, .ssp-search')) return null;
    const wrapper = document.createElement('div');
    wrapper.className = 'ssp-search-container-injected';
    wrapper.innerHTML = ssp_search.html;
    search = wrapper.querySelector('.ssp-search');
    if (!complete(search)) return null;

    const anchor = native[0];
    if (anchor) anchor.before(wrapper);
    else if (mode === 'prepend') target.prepend(wrapper);
    else target.append(wrapper);
  } else {
    // Some themes put their only content form inside the exported "Nothing Found" section.
    const containingListing = native.find(node => node.contains(search));
    if (containingListing) containingListing.before(search);
  }
  native.forEach(node => { if (!search.contains(node)) node.style.display = 'none'; });
  search.classList.add('ssp-search--page');
  sspEnsureHeadingPlaceholder(search, target, native);
  return search;
}

function sspSearchDestination(term) {
  try {
    if (sspIsStaticExport()) {
      const url = new URL(sspStaticSearchPath(), window.location.origin);
      url.searchParams.set('s', term);
      return sspSafeNavigationUrl(url.href);
    }

    const placeholder = ssp_search.search_placeholder || 'SSP_PLACEHOLDER';
    const base = ssp_search.search_url || '/?s=' + placeholder;
    if (base.includes(placeholder)) {
      return sspSafeNavigationUrl(base.replace(placeholder, encodeURIComponent(term)));
    }
    const url = new URL(base, window.location.origin);
    url.searchParams.set('s', term);
    return sspSafeNavigationUrl(url.href);
  } catch (_) { return null; }
}

function sspMaybeRedirectForSearch() {
  const term = sspGetQueryParam('s');
  if (!term || !window.ssp_search || !ssp_search.use_static_results_page || sspIsOnStaticSearchPage()) return;
  if (!sspIsStaticExport() && ssp_search.is_search) return;
  const target = sspSearchDestination(term);
  if (target && target !== window.location.href) window.location.replace(target);
}

function sspInitSearchPageIfNeeded(syncInputs = false) {
  if (!window.ssp_search || !ssp_search.use_static_results_page || !sspIsOnStaticSearchPage()) return;
  const search = sspMountResultsForm();
  if (!search) return;
  const term = sspGetQueryParam('s').trim();
  const span = document.getElementById('ssp-term');
  if (span) span.textContent = term;
  if (syncInputs) {
    document.querySelectorAll('.ssp-search .search-auto-complete.show').forEach(node => node.classList.remove('show'));
  }
  document.querySelectorAll('.ssp-search .search-input').forEach(input => {
    // A late index/config response must not overwrite a new query being typed.
    if (syncInputs || input.dataset.sspPageTerm !== term) {
      input.value = term;
      input.dataset.sspPageTerm = term;
    }
  });
  const Controller = ssp_search.search_type === 'algolia' ? window.AlgoliaSearchForm : window.FuseSearchForm;
  if (typeof Controller !== 'function') return;
  if (!search.dataset.sspFuseInit && !search.dataset.sspAlgoliaInit) new Controller(search);
  search.querySelector('.search-form').dispatchEvent(new CustomEvent('ssp:render-results', { detail: term }));
}

function sspSubmitStaticSearch(event) {
  const form = event.target;
  if (event.defaultPrevented || !window.ssp_search || !ssp_search.use_static_results_page ||
      !form.matches || !form.matches('.ssp-search form.search-form')) return;
  const input = form.querySelector('.search-input');
  if (!input) return;
  event.preventDefault();
  const term = input.value.trim();
  if (!term) {
    input.focus();
    return;
  }

  if (!sspIsOnStaticSearchPage()) {
    const target = sspSearchDestination(term);
    if (target) window.location.assign(target);
    return;
  }

  const url = new URL(window.location.href);
  if (url.searchParams.get('s') !== term) {
    url.searchParams.set('s', term);
    window.history.pushState(null, '', url.href);
  }
  input.blur();
  sspInitSearchPageIfNeeded(true);
}

// One delegated listener also covers forms added after configuration finishes loading.
document.addEventListener('submit', sspSubmitStaticSearch, true);
window.addEventListener('popstate', () => sspInitSearchPageIfNeeded(true));
window.addEventListener('ssp:fuse-ready', () => sspInitSearchPageIfNeeded());
window.addEventListener('ssp:index-ready', () => sspInitSearchPageIfNeeded());

function sspInitSearchPage() {
  sspMaybeRedirectForSearch();
  sspInitSearchPageIfNeeded();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', sspInitSearchPage);
} else {
  sspInitSearchPage();
}
