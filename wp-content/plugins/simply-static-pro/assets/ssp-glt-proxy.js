/* Google Language Translator calls doGLTTranslate from its paid dropdown. */
(function () {
	var settings = document.currentScript.dataset;
	var targets = JSON.parse(settings.targets || '{}');
	var source = settings.source;
	var directory = settings.mode === 'sub_directory';
	var path = settings.path || window.location.pathname;

	function hasLanguage(code) {
		return Object.prototype.hasOwnProperty.call(targets, code);
	}

	// Portable exports learn their public host and mount point in the browser.
	var current = new URL(window.location.href);
	var prefix = current.pathname.split('/')[1];
	if (!settings.path && directory && prefix !== source && hasLanguage(prefix)) {
		path = current.pathname.substring(prefix.length + 1) || '/';
	}

	function target(language) {
		if (targets[language]) {
			return targets[language];
		}
		var url = new URL(current.origin);
		if (!directory) {
			var label = url.hostname.split('.')[0];
			if (Object.keys(targets).some(function (code) { return code.toLowerCase() === label; }) ||
				(label === 'www' && language !== source)) {
				url.hostname = url.hostname.slice(label.length + 1);
			}
			if (language !== source) {
				url.hostname = language + '.' + url.hostname;
			}
		}
		url.pathname = (directory && language !== source ? '/' + language : '') + path;
		return url.href;
	}

	window.glt_url_structure = settings.mode;
	window.glt_default_lang = source;
	window.glt_request_uri = path;
	window.doGLTTranslate = function (selection) {
		var language = String(selection.value || selection).split('|')[1];
		if (hasLanguage(language)) {
			var url = new URL(target(language));
			url.search = current.search;
			url.hash = current.hash;
			if (window._gaq) {
				window._gaq.push(['_trackEvent', 'GTranslate', language, current.pathname + current.search]);
			} else if (typeof window.ga === 'function') {
				window.ga('send', 'event', 'GTranslate', language, current.pathname + current.search);
			}
			window.location.assign(url.href);
		}
	};
	document.addEventListener('DOMContentLoaded', function () {
		document.querySelectorAll('a[data-ssp-glt-language]').forEach(function (link) {
			var language = link.dataset.sspGltLanguage;
			if (hasLanguage(language)) {
				link.href = target(language);
			}
		});
	});
})();
