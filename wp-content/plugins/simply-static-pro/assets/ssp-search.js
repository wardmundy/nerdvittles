'use strict';

const searchResults = [];

function sspEscapeHTML(value) {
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

function sspGetExportBaseFromConfig(configPath) {
    try {
        const marker = '/wp-content/';
        const path = new URL(configPath || '/', window.location.origin + '/').pathname;
        const markerIndex = path.indexOf(marker);
        let basePath = markerIndex === -1 ? '/' : path.substring(0, markerIndex + 1);

        if (!basePath.startsWith('/')) {
            basePath = '/' + basePath;
        }

        if (!basePath.endsWith('/')) {
            basePath += '/';
        }

        return basePath;
    } catch (_) {
        return '/';
    }
}

function sspBuildPublicUrl(path, exportBase) {
    const value = String(path || '');

    if (/^https?:\/\//i.test(value)) {
        return value;
    }

    if (exportBase && exportBase !== '/' && value.indexOf(exportBase) === 0) {
        return new URL(value.replace(/^\/+/, ''), window.location.origin + '/').toString();
    }

    const relativePath = value.replace(/^\/+/, '');
    return new URL(relativePath, window.location.origin + exportBase).toString();
}

function sspSafeResultUrl(path, exportBase) {
    try {
        const value = String(path || '').trim();
        if ('' === value || '#' === value) {
            return '#';
        }
        if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^https?:/i.test(value)) {
            return '#';
        }

        const candidate = /^https?:\/\//i.test(value) || /^\/\//.test(value)
            ? value
            : sspBuildPublicUrl(value, exportBase);
        const url = new URL(candidate, window.location.origin + '/');

        if (!/^https?:$/.test(url.protocol) || url.origin !== window.location.origin || url.username || url.password) {
            return '#';
        }

        return url.toString();
    } catch (_) {
        return '#';
    }
}

// Helper: render excerpt conditionally based on localized flag and presence
function renderExcerpt(item) {
    try {
        if (window.ssp_search && ssp_search.show_excerpt && item && item.excerpt) {
            return `<small>${sspEscapeHTML(item.excerpt)}</small>`;
        }
    } catch (_) {}
    return '';
}

function sspRenderResultItem(result, index, selected, exportBase) {
    const item = result && result.item ? result.item : {};
    const href = sspEscapeHTML(sspSafeResultUrl(item.url, exportBase));

    return `
                  <a href="${href}">
                    <li class='auto-complete-item${index === selected ? ' selected' : ''}'>
                      ${sspEscapeHTML(item.title)}</br>
                        ${renderExcerpt(item)}
                    </li>
                  </a>
                `;
}

/**
 * Initialize Fuse.js search functionality.
 * This function is called when DOM is ready to ensure all meta tags are available.
 */
function initFuseSearch() {
    // Get index from JSON file - now safely inside DOM-ready
    let fuse_config_element = document.querySelector("meta[name='ssp-config-path']");

    if (null === fuse_config_element) {
        console.log('No Fuse.js config found.');
        return;
    }

    let config_path = fuse_config_element.getAttribute("content");
    let version_element = document.querySelector("meta[name='ssp-config-version']");
    let version_suffix = '';
    if (null !== version_element) {
        let v = version_element.getAttribute('content');
        if (v) {
            version_suffix = '?ver=' + encodeURIComponent(v);
        }
    }
    let index_url = sspBuildConfigUrl(config_path, 'fuse-index.json', version_suffix);
    let config_url = sspBuildConfigUrl(config_path, 'fuse-config.json', version_suffix);
    let export_base = sspGetExportBaseFromConfig(config_path);
    let config;

    // Multilingual?
    const language = document.documentElement.lang.toLowerCase().replace(/_/g, '-');
    const primaryLanguage = language.split('-')[0];
    let is_multilingual = false;

    if (document.getElementsByTagName("link").length) {
        let links = document.getElementsByTagName("link");

        for (const link of links) {
            let language_tag = link.getAttribute("hreflang");

            if ('' !== language_tag && null !== language_tag) {
                is_multilingual = true;
            }
        }
    }


    async function loadConfig(callback) {

        try {
            const response = await fetch(config_url, {
                headers: {
                    "Content-Type": "application/json",
                }
            });
            if (!response.ok) {
                throw new Error(`Response status: ${response.status}`);
            }

            const json = await response.text();
            callback(json);

        } catch (error) {
            console.error(error.message);
        }


    }

    async function loadIndex(callback) {
        try {
            const response = await fetch(index_url, {
                headers: {
                    "Content-Type": "application/json",
                }
            });
            if (!response.ok) {
                throw new Error(`Response status: ${response.status}`);
            }

            const json = await response.text();
            callback(json);

        } catch (error) {
            console.error(error.message);
        }

    }

    // Track loading state to handle race condition between loadIndex and loadConfig
    let indexLoaded = false;

    const indexRequest = loadIndex(function (response) {
        let json = JSON.parse(response);
        const index = Object.values(json);

        // Build search index for Fuse.
        for (const value of index) {
            // Preserve custom fields added via ssp_search_index_item so weighted
            // Fuse keys from ssp_fuse_search_weights can search against them.
            var result = Object.assign({}, value, {
                url: sspSafeResultUrl(value.path, export_base),
                title: value.title,
                excerpt: value.excerpt,
                content: value.content,
                language: value.language
            });

            if (is_multilingual) {
                // Include entry if:
                // 1. Entry has no language set (empty/undefined) - assume it's for all languages
                // 2. Entry's language matches the current document language
                const itemLanguage = String(result.language || '').toLowerCase().replace(/_/g, '-');
                if (!itemLanguage || itemLanguage === language || itemLanguage === primaryLanguage ||
                    (language === primaryLanguage && itemLanguage.split('-')[0] === language)) {
                    searchResults.push(result);
                }
            } else {
                searchResults.push(result);
            }
        }

        indexLoaded = true;

        // If fuse is already initialized (config loaded first), update its collection
        if (null !== fuse) {
            fuse.setCollection(searchResults);
        }
        
        // Notify that index data is now available
        try {
            window.dispatchEvent(new CustomEvent('ssp:index-ready'));
        } catch (_) {}
    });

// Search.

    let fuse = null;

    // Default max results; updated once config loads
    let maxResults = 7;

    const configRequest = loadConfig(function (response) {
        config = JSON.parse(response);
        if (window.ssp_search && ssp_search.use_config_excerpt && typeof config.show_excerpt === 'boolean') {
            ssp_search.show_excerpt = config.show_excerpt;
        }

        // Read configurable max results (fallback to 7)
        if (config.maxResults && parseInt(config.maxResults, 10) > 0) {
            maxResults = parseInt(config.maxResults, 10);
        }

        // Build weighted keys dynamically from config (supports custom fields added via ssp_fuse_search_weights filter)
        var weights = config.weights || {};
        var keys = [];
        for (var field in weights) {
            if (weights.hasOwnProperty(field)) {
                keys.push({ name: field, weight: parseFloat(weights[field]) || 1 });
            }
        }
        // Ensure default keys exist if not provided
        if (!weights.title) keys.push({ name: 'title', weight: 1 });
        if (!weights.content) keys.push({ name: 'content', weight: 1 });
        if (!weights.excerpt) keys.push({ name: 'excerpt', weight: 1 });
        keys.push({ name: 'language', weight: 1 });

        var fuseOptions = {
            keys: keys,
            shouldSort: true,
            threshold: config.threshold ? config.threshold : 0.1,
            maxPatternLength: 50
        };

        // Add extended search if enabled
        if (config.useExtendedSearch) {
            fuseOptions.useExtendedSearch = true;
        }

        // Add ignore location if enabled
        if (config.ignoreLocation) {
            fuseOptions.ignoreLocation = true;
        }

        fuse = new Fuse(
            searchResults,
            fuseOptions
        );

        // If index already loaded (index loaded first), ensure fuse has the data
        if (indexLoaded && searchResults.length > 0) {
            fuse.setCollection(searchResults);
        }

        initSearch();
        window.dispatchEvent(new CustomEvent('ssp:fuse-ready'));
    });
    const ready = Promise.all([configRequest, indexRequest]);

    window.FuseSearchForm = function FuseSearchForm(el) {
        var self = this;
        let input = '';
        let results = [];
        let selected = -1;
        let showAutoComplete = false;
        let container = el;
        let searchFormNode = null;
        let searchInputNode = null;
        let autoCompleteNode = null;
        let resultNode = null;
        let submittedTerm = '';
        this.handleSearchSubmit = function handleSearchSubmit(event) {
            if (event && event.defaultPrevented) return;
            if (event) {
                event.preventDefault()
            }

            input = searchInputNode.value.trim()
            selected = -1

            // If static results page is enabled, redirect to the static search results page (/__qs/)
            // But only if we're NOT already on the static search page
            if (input.length >= 1 && window.ssp_search && ssp_search.use_static_results_page && ssp_search.static_search_path) {
                // Check if we're already on the static search page to avoid redirect loop
                var staticPath = ssp_search.static_search_path;
                var staticUrl = new URL(String(staticPath || '').replace(/^\/+/, ''), window.location.origin + export_base);
                var basePath = staticUrl.pathname.replace(/index\.html$/, '');
                if (basePath.charAt(basePath.length - 1) !== '/') {
                    basePath += '/';
                }
                // Normalize current path for comparison
                var currentPath = window.location.pathname;
                if (currentPath.length > 1 && currentPath.charAt(currentPath.length - 1) !== '/') {
                    currentPath += '/';
                }
                // Only redirect if we're NOT already on the search page
                var isOnSearchPage = currentPath === basePath || currentPath === staticPath || currentPath.endsWith('/__qs/') || currentPath.endsWith('/__qs/index.html');
                if (!isOnSearchPage) {
                    var searchUrl = staticUrl.origin + basePath + '?s=' + encodeURIComponent(input);
                    window.location.href = searchUrl;
                    return;
                }
                // If already on search page, fall through to render results inline
            }

            results = findMatches(input);
            submittedTerm = input;
            showAutoComplete = true;
            document.activeElement.blur();
            autoCompleteNode.innerHTML = self.renderAutoComplete();
            renderResults(input, results);
        }

        function findMatches(term) {
            return term.length >= 3 && fuse ? fuse.search(term).slice(0, maxResults) : [];
        }

        function renderResults(term, matches) {
            if (!resultNode) return;
            resultNode.innerHTML = '';
            if (term.length < 3 || !fuse || !indexLoaded) return;
            const heading = window.ssp_search?.results_heading || 'Searched for:';
            const items = matches.length
                ? matches.map((result, index) => sspRenderResultItem(result, index, -1, export_base)).join('')
                : "<li>We couldn't find any matching results.</li>";
            resultNode.innerHTML = `
                <div class="ssp-results"><h5>${sspEscapeHTML(heading)} <b>${sspEscapeHTML(term)}</b></h5>
                <ul>${items}</ul></div>`;
        }

        this.renderAutoComplete = function renderAutoComplete() {
            if (!showAutoComplete || input.length < 3 || results.length === 0) {
                autoCompleteNode.classList.remove('show')
                return ''
            } else {
                autoCompleteNode.classList.add('show')
            }
            return `
                <ul>
                  ${results.map((result, index) => sspRenderResultItem(result, index, selected, export_base)).join('')}
                </ul>
              `
        }

        this.handleSearchInput = function handleSearchInput(event) {
            input = event.target.value;
            results = findMatches(input);
            showAutoComplete = true
            autoCompleteNode.innerHTML = self.renderAutoComplete()
        }

        this.init = function init() {
            searchFormNode = container.querySelector('.search-form');
            searchInputNode = container.querySelector('.search-input');
            autoCompleteNode = container.querySelector('.search-auto-complete');
            resultNode = container.querySelector('.result');

            if (!searchFormNode || !searchInputNode || !autoCompleteNode) {
                return;
            }

            if (container.dataset.sspFuseInit === '1') return;
            container.dataset.sspFuseInit = '1';
            searchFormNode.addEventListener('submit', this.handleSearchSubmit);
            searchFormNode.addEventListener('ssp:render-results', event => renderResults(event.detail, findMatches(event.detail)));
            searchInputNode.addEventListener('input', this.handleSearchInput);

            if (searchInputNode.value.length >= 3 && searchInputNode.value !== searchInputNode.dataset.sspPageTerm) {
                self.handleSearchInput({ target: searchInputNode });
            }
            if (!fuse || !indexLoaded) {
                ready.then(() => {
                    if (submittedTerm) renderResults(submittedTerm, findMatches(submittedTerm));
                    if (searchInputNode === document.activeElement && searchInputNode.value !== searchInputNode.dataset.sspPageTerm) {
                        self.handleSearchInput({ target: searchInputNode });
                    }
                });
            }
        }

        this.init();

        return this;
    }

    function handleWindowClick(event) {
        let autocompleters = document.querySelectorAll('.search-auto-complete');
        if (autocompleters.length) {
            autocompleters.forEach((autocompleteNode) => autocompleteNode.classList.remove('show'));
        }
    }


    function initSearch() {
        // The exported config may arrive after the settings embedded in the page.
        const source = (config && config.selector) || (window.ssp_search && ssp_search.custom_selector);
        if (typeof source === 'string' && window.ssp_search && ssp_search.html) {
            source.split(',').forEach(selector => {
                let matches;
                try { matches = document.querySelectorAll(selector.trim()); } catch (_) { return; }
                matches.forEach(node => {
                    const form = node.closest('form');
                    if (!form || form.closest('.ssp-search')) return;
                    const holder = document.createElement('div');
                    holder.innerHTML = ssp_search.html;
                    form.replaceWith(holder);
                });
            });
        }
        document.querySelectorAll('.ssp-search').forEach(node => {
            if (!node.dataset.sspFuseInit) new FuseSearchForm(node);
        });
    }

    initSearch();
    window.addEventListener('click', handleWindowClick);
}

// Execute when DOM is ready - this ensures meta tags are available regardless of script position
(function() {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initFuseSearch);
    } else {
        // DOM is already ready
        initFuseSearch();
    }
})();
