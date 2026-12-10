'use strict';

function sspAlgoliaEscapeHTML(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function(character) {
        return {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        }[character];
    });
}

function sspAlgoliaSafeResultUrl(value) {
    try {
        value = String(value || '').trim();
        if ('' === value || '#' === value) {
            return '#';
        }

        const url = new URL(value, window.location.origin + '/');

        if (!/^https?:$/.test(url.protocol) || url.origin !== window.location.origin || url.username || url.password) {
            return '#';
        }

        return url.toString();
    } catch (_) {
        return '#';
    }
}

// Helper: render excerpt conditionally based on localized flag and presence (parity with Fuse)
function sspAlgoliaRenderExcerpt(item) {
    try {
        if (window.ssp_search && ssp_search.show_excerpt && item && item.excerpt) {
            return `<small>${sspAlgoliaEscapeHTML(item.excerpt)}</small>`;
        }
    } catch (_) {}
    return '';
}

function sspAlgoliaRenderResultItem(item, index, selected) {
    item = item || {};
    const href = sspAlgoliaEscapeHTML(sspAlgoliaSafeResultUrl(item.url));

    return `
                  <a href="${href}">
                    <li class='auto-complete-item${index === selected ? ' selected' : ''}'>
                      ${sspAlgoliaEscapeHTML(item.title)}</br>
                        ${sspAlgoliaRenderExcerpt(item)}
                    </li>
                  </a>
                `;
}

function sspBuildConfigUrl(configPath, fileName, versionSuffix) {
    let basePath = String(configPath || '/wp-content/uploads/simply-static/configs/').trim();

    basePath = basePath.replace(/^(https?)\/\//i, '$1://');

    if (!basePath.endsWith('/')) {
        basePath += '/';
    }

    try {
        return new URL(fileName + versionSuffix, new URL(basePath, window.location.origin + '/')).toString();
    } catch (_) {
        if (/^https?:\/\//i.test(basePath)) {
            return basePath + fileName + versionSuffix;
        }

        return window.location.origin + (basePath.charAt(0) === '/' ? '' : '/') + basePath + fileName + versionSuffix;
    }
}

(function(){
    // Helper: derive the static export base (e.g., '/static/') from the meta tag
    function sspGetExportBaseAlgolia() {
        const marker = '/wp-content/';
        const norm = function(b){
            if (!b) return '/';
            if (b.charAt(0) !== '/') b = '/' + b;
            b = b.replace(/\/+/g, '/');
            if (!b.endsWith('/')) b += '/';
            return b;
        };
        try {
            const meta = document.querySelector("meta[name='ssp-config-path']");
            if (meta) {
                let p = meta.getAttribute('content') || '/';
                try {
                    p = new URL(p, window.location.origin + '/').pathname;
                } catch (_) {
                    if (p.charAt(0) !== '/') p = '/' + p;
                }
                const idx = p.indexOf(marker);
                if (idx !== -1) {
                    const base = p.substring(0, idx + 1);
                    return norm(base || '/');
                }
            }
        } catch(_) {}
        return '/';
    }
    let configEl = document.querySelector("meta[name='ssp-config-path']");
    let configPath = '/';
    let configUrl = '';
    if (configEl) {
        configPath = configEl.getAttribute('content') || '/';
        const versionEl = document.querySelector("meta[name='ssp-config-version']");
        let ver = '';
        if (versionEl) {
            const v = versionEl.getAttribute('content');
            if (v) ver = '?ver=' + encodeURIComponent(v);
        }
        configUrl = sspBuildConfigUrl(configPath, 'algolia.json', ver);
    }

    // Multilingual?
    const language = (document.documentElement.lang || '').substring(0, 2);
    let isMultilingual = false;
    try {
        const links = document.getElementsByTagName('link');
        for (const link of links) {
            const tag = link.getAttribute('hreflang');
            if (tag) { isMultilingual = true; break; }
        }
    } catch(_) {}

    async function fetchJSON(url) {
        const res = await fetch(url, { headers: { 'Content-Type': 'application/json' } });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
    }

    async function getConfig() {
        // 1) Try remote config if we have a URL
        if (configUrl) {
            try {
                return await fetchJSON(configUrl);
            } catch (e) {
                console.warn('Algolia config json not available, falling back to localized config:', e);
            }
        }
        // 2) Fallback to localized config
        try {
            if (window.ssp_search && window.ssp_search.algolia_config) {
                return window.ssp_search.algolia_config;
            }
        } catch(_) {}
        return null;
    }

    (async function init(){
        let cfg = await getConfig();
        if (!cfg || !cfg.app_id || !cfg.api_key || !cfg.index) {
            console.error('Algolia configuration missing. Ensure algolia.json or localized config is available.');
            return;
        }
        if (window.ssp_search && ssp_search.use_config_excerpt && typeof cfg.show_excerpt === 'boolean') {
            ssp_search.show_excerpt = cfg.show_excerpt;
        }

        const hitsPerPage = (function(value) {
            const parsed = parseInt(value, 10);
            return parsed > 0 ? parsed : 7;
        })(cfg.hits_per_page || cfg.hitsPerPage || 7);

        let client;
        let index;
        try {
            client = algoliasearch(cfg.app_id, cfg.api_key);
            index = client.initIndex(cfg.index);
        } catch(e) {
            console.error('Algolia init failed:', e);
            return;
        }

        // Build controller similar to FuseSearchForm but powered by Algolia
        window.AlgoliaSearchForm = function AlgoliaSearchForm(container) {
            const self = this;
            let input = '';
            let results = [];
            let selected = -1;
            let showAutoComplete = false;
            let searchFormNode = null;
            let searchInputNode = null;
            let autoCompleteNode = null;
            let resultNode = null;
            let lastQuery = '';
            let lastResultsQuery = null;

            this.renderAutoComplete = function() {
                if (!showAutoComplete || input.length < 3 || results.length === 0) {
                    if (autoCompleteNode) autoCompleteNode.classList.remove('show');
                    return '';
                } else {
                    autoCompleteNode.classList.add('show');
                }
                return `
                <ul>
                  ${results.map((item, index) => sspAlgoliaRenderResultItem(item, index, selected)).join('')}
                </ul>
              `;
            };

            function mapHit(hit) {
                const path = hit.path || hit.url || '';

                return {
                    url: sspAlgoliaSafeResultUrl(path),
                    title: hit.title || '',
                    excerpt: hit.excerpt || ''
                };
            }

            async function performSearch(q, forResults = false) {
                if (forResults) {
                    if (!resultNode || lastResultsQuery === q) return;
                    lastResultsQuery = q;
                    resultNode.innerHTML = '';
                    if (q.length < 3) return;
                } else {
                    lastQuery = q;
                }
                try {
                    const res = await index.search(q, { hitsPerPage: hitsPerPage });
                    // guard against out-of-order responses
                    if ((forResults ? lastResultsQuery : lastQuery) !== q) return;
                    if (!forResults && searchInputNode.value !== q) return;
                    let hits = res && res.hits ? res.hits : [];
                    if (isMultilingual) {
                        hits = hits.filter(h => (h.language || '').substring(0,2) === language);
                    }
                    const matches = hits.map(mapHit).filter(r => r.title);
                    if (forResults) {
                        const heading = window.ssp_search?.results_heading || 'Searched for:';
                        const items = matches.length
                            ? matches.map((item, i) => sspAlgoliaRenderResultItem(item, i, -1)).join('')
                            : "<li>We couldn't find any matching results.</li>";
                        resultNode.innerHTML = `<div class="ssp-results"><h5>${sspAlgoliaEscapeHTML(heading)} <b>${sspAlgoliaEscapeHTML(q)}</b></h5><ul>${items}</ul></div>`;
                    } else {
                        results = matches;
                        autoCompleteNode.innerHTML = self.renderAutoComplete();
                    }
                } catch(e) {
                    if (forResults && lastResultsQuery === q) lastResultsQuery = null;
                    console.error('Algolia search error:', e);
                }
            }

            this.handleSearchInput = function(event) {
                input = (event && event.target ? event.target.value : (searchInputNode ? searchInputNode.value : '') ) || '';
                results = [];
                if (input.length >= 3) {
                    showAutoComplete = true;
                    performSearch(input);
                } else {
                    showAutoComplete = false;
                    autoCompleteNode.innerHTML = '';
                    autoCompleteNode.classList.remove('show');
                }
            };

            this.handleSearchSubmit = function(event) {
                if (event && event.defaultPrevented) return;
                if (event) event.preventDefault();
                input = (searchInputNode ? (searchInputNode.value || '') : '').trim();
                selected = -1;

                // If empty, do nothing
                if (!input) {
                    return;
                }

                // If static results page is enabled, redirect to the static export endpoint under __qs
                var useStaticPage = false;
                try { useStaticPage = !!(window.ssp_search && ssp_search.use_static_results_page); } catch(_) {}

                if (useStaticPage) {
                    // Redirect to static export query endpoint: <exportBase>__qs/?s=<term>
                    try {
                        var base = sspGetExportBaseAlgolia();
                        var staticUrl = window.location.origin + base + '__qs/?s=' + encodeURIComponent(input);
                        window.location.href = staticUrl;
                        return;
                    } catch(_) {}
                }

                // When static results page is disabled: show inline autocomplete results instead of redirecting
                if (input.length >= 3) {
                    showAutoComplete = true;
                    performSearch(input);
                }
            };

            this.init = function(){
                searchFormNode = container.querySelector('.search-form');
                searchInputNode = container.querySelector('.search-input');
                autoCompleteNode = container.querySelector('.search-auto-complete');
                resultNode = container.querySelector('.result');
                if (!searchFormNode || !searchInputNode || !autoCompleteNode) return;

                if (container.dataset.sspAlgoliaInit === '1') return;
                container.dataset.sspAlgoliaInit = '1';
                searchFormNode.addEventListener('submit', this.handleSearchSubmit);
                searchFormNode.addEventListener('ssp:render-results', event => performSearch(event.detail, true));
                searchInputNode.addEventListener('input', this.handleSearchInput);
                searchInputNode.addEventListener('blur', () => { showAutoComplete = false; });

                if (searchInputNode.value.length >= 3 && searchInputNode.value !== searchInputNode.dataset.sspPageTerm) {
                    self.handleSearchInput({ target: searchInputNode });
                }
            };

            this.init();
            return this;
        };

        // Build instances for any rendered shortcode blocks
        function buildInstances() {
            try {
                const nodes = document.querySelectorAll('.ssp-search');
                nodes.forEach(function(n){
                    try { if (n.dataset && (n.dataset.sspAlgoliaInit === '1' || n.dataset.sspFuseInit === '1')) return; } catch(_) {}
                    try { new window.AlgoliaSearchForm(n); } catch(_) {}
                });
            } catch(_) {}
        }

        // Selector-based injection (unified approach):
        // We prefer selectors that point to a <form>. If a selector targets an input or wrapper,
        // we normalize to its closest('form') so both integrations behave consistently.
        function maybeInjectBySelector() {
            try {
                // Prefer selector coming from cfg (algolia.json); fallback to localized one
                const raw = (cfg && cfg.selector) ? cfg.selector : (window.ssp_search && ssp_search.custom_selector ? ssp_search.custom_selector : '');
                if (typeof raw !== 'string' || !window.ssp_search || !ssp_search.html) return;

                // Split on commas, trim whitespace
                const sels = raw.split(',').map(function(s){ return s.trim(); }).filter(Boolean);
                if (!sels.length) return;

                sels.forEach(function(sel){
                    try {
                        const matches = document.querySelectorAll(sel);
                        if (!matches || !matches.length) return;

                        matches.forEach(function(node){
                            try {
                                // Normalize to form element
                                let form = null;
                                if (node.tagName && node.tagName.toLowerCase() === 'form') {
                                    form = node;
                                } else if (node.closest) {
                                    form = node.closest('form');
                                }
                                if (!form || form.closest('.ssp-search')) return;
                                const holder = document.createElement('div');
                                holder.innerHTML = ssp_search.html;
                                form.replaceWith(holder);
                            } catch(_) {}
                        });
                    } catch(_) {}
                });
            } catch(_) {}
        }

        // Helper: on search results page, prefill the input with `s` and trigger suggestions
        function prefillAndTriggerIfSearchPage() {
            try {
                if (!(window.ssp_search && ssp_search.is_search)) return;
                if (typeof sspIsOnStaticSearchPage === 'function' && sspIsOnStaticSearchPage()) return;
                // Read term from query string
                var term = '';
                try {
                    var params = new URLSearchParams(window.location.search);
                    term = params.get('s') || '';
                } catch(_) {}
                term = (term + '').trim();
                if (!term) return;

                // Fill every unified search input and trigger input to render autosuggest
                var inputs = document.querySelectorAll('.ssp-search .search-input');
                if (!inputs || !inputs.length) return;
                inputs.forEach(function(inp){
                    try { inp.value = term; } catch(_) {}
                });
                // Trigger input so Algolia controller performs search (min 3 chars)
                inputs.forEach(function(inp){
                    try { inp.dispatchEvent(new Event('input', { bubbles: true })); } catch(_) {}
                });
            } catch(_) {}
        }

        // Build now and also on DOMContentLoaded
        function bootAll() {
            // If a selector is configured, perform selector-based injection first
            try {
                if (cfg.selector || (window.ssp_search && ssp_search.use_selector)) {
                    maybeInjectBySelector();
                }
            } catch(_) {}
            // Then initialize any already-rendered shortcode instances
            buildInstances();

            // If we are on the static search results page, prefill & trigger autosuggest
            prefillAndTriggerIfSearchPage();
            window.dispatchEvent(new CustomEvent('ssp:fuse-ready'));
        }

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', bootAll);
        } else {
            bootAll();
        }

    })();
})();
