// GTranslate builds its controls in deferred widget scripts, after the static crawl.
( function () {
	const script = document.currentScript;
	const links = JSON.parse( script.dataset.gtLinks || '{}' );
	const source = script.dataset.gtSource;
	const target = document.documentElement.dataset.sspGtranslateLanguage;

	// Initialize the same preference the free widget reads before drawing its controls.
	let preferenceSaved = false;
	if ( source && target ) {
		try {
			if ( source === target ) {
				localStorage.removeItem( '__GT_TRANSLATE_LANGS' );
			} else {
				localStorage.setItem( '__GT_TRANSLATE_LANGS', JSON.stringify( { srcLang: source, tgtLang: target } ) );
			}
			preferenceSaved = true;
		} catch ( error ) {
			// Translation can still run when the visitor blocks local storage.
		}
	}

	function destination( language ) {
		return Object.prototype.hasOwnProperty.call( links, language )
			? links[ language ] + location.search + location.hash
			: '';
	}

	function updateLink( link ) {
		const href = destination( link.dataset.gtLang );
		if ( href ) {
			link.href = href;
		}
		return href;
	}

	function updateControls() {
		document.querySelectorAll( 'a[data-gt-lang]' ).forEach( updateLink );
		document.querySelectorAll( 'select.gt_selector option' ).forEach( ( option ) => {
			const href = destination( option.value.split( '|' )[ 1 ] );
			if ( href ) {
				option.dataset.gtHref = href;
			}
		} );
	}

	document.addEventListener( 'click', ( event ) => {
		const link = event.target.closest( 'a[data-gt-lang]' );
		if ( link && updateLink( link ) ) {
			// Keep native link navigation, including opening a language in a new tab.
			event.stopPropagation();
		}
	}, true );

	document.addEventListener( 'change', ( event ) => {
		if ( event.target.matches( 'select.gt_selector' ) ) {
			const href = destination( event.target.value.split( '|' )[ 1 ] );
			if ( href ) {
				event.stopPropagation();
				location.assign( href );
			}
		}
	}, true );

	window.addEventListener( 'hashchange', updateControls );
	document.addEventListener( 'DOMContentLoaded', () => {
		updateControls();
		if ( ! source || ! target || source === target || window.gt_translate_script ) {
			return;
		}
		if ( typeof window.doGTranslate === 'function' ) {
			window.doGTranslate( source + '|' + target );
			return;
		}

		// A page can belong to a language environment even if its template has no switcher.
		const library = document.createElement( 'script' );
		library.src = 'https://cdn.gtranslate.net/widgets/latest/lib.min.js';
		if ( ! preferenceSaved ) {
			library.addEventListener( 'load', () => window.__GT.translator.translate( source, target ) );
		}
		document.body.appendChild( library );
	} );
} )();
