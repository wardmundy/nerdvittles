(function(){
    'use strict';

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

    // Utility: create or return an error container for an input
    function getErrorEl(input){
        let el = input.closest('[data-ssp-field]') || input.parentElement;
        let msg = el && el.querySelector('.ssp-field-error');
        if(!msg){
            msg = document.createElement('div');
            msg.className = 'ssp-field-error';
            msg.style.cssText = 'color:#b30000;font-size:12px;line-height:1.4;margin-top:4px;display:none;';
            (el || input.parentElement || input).appendChild(msg);
        }
        return msg;
    }

    function setFieldError(input, message){
        const msg = getErrorEl(input);
        if(message){
            msg.textContent = message;
            msg.style.display = 'block';
            input.setAttribute('aria-invalid','true');
        } else {
            msg.textContent = '';
            msg.style.display = 'none';
            input.removeAttribute('aria-invalid');
        }
    }

    function isRadioOrCheckbox(el){
        return el.type === 'radio' || el.type === 'checkbox';
    }

    function gravityChoiceField(input){
        if(!input || !isRadioOrCheckbox(input) || typeof input.closest !== 'function') return null;
        const field = input.closest('.gfield');
        return field && field.closest('.gform_wrapper') ? field : null;
    }

    function requiredChoiceGroup(input){
        const gravityField = gravityChoiceField(input);
        if(gravityField){
            return Array.prototype.slice.call(
                gravityField.querySelectorAll('input[type="'+input.type+'"]')
            ).filter(candidate => !candidate.disabled);
        }

        const form = input.form || document;
        return Array.prototype.slice.call(
            form.querySelectorAll('input[type="'+input.type+'"]')
        ).filter(candidate => !candidate.disabled && candidate.name === input.name);
    }

    function isRequiredChoice(input){
        if(input.required || input.getAttribute('aria-required') === 'true') return true;
        const gravityField = gravityChoiceField(input);
        return !!gravityField && (
            gravityField.classList.contains('gfield_contains_required') ||
            gravityField.getAttribute('aria-required') === 'true'
        );
    }

    function isContentEditable(el){
        return !!el && (el.isContentEditable || el.getAttribute && el.getAttribute('contenteditable') === 'true');
    }

    function getFieldValue(el){
        if(isContentEditable(el)){
            return (el.textContent || '').trim();
        }
        return (el.value || '').trim();
    }

    function getValidationMessage(key, fallback, values){
        const translations = window.sspFormI18n || {};
        const translated = typeof translations[key] === 'string' && translations[key]
            ? translations[key]
            : fallback;
        const replacements = Array.isArray(values) ? values : [];
        let nextReplacement = 0;

        return translated.replace(/%(?:(\d+)\$)?s/g, function(match, position){
            const index = position ? Number(position) - 1 : nextReplacement++;
            return typeof replacements[index] === 'undefined' ? match : String(replacements[index]);
        });
    }

    function preparePatternCompatibility(input){
        if(!input || !input.getAttribute) return;
        const pattern = input.getAttribute('pattern');
        if(!pattern) return;

        // Modern HTML patterns use the stricter RegExp `v` flag. Older form
        // builders commonly emitted character classes that remain meaningful
        // under legacy JavaScript rules but are rejected by `v` (for example,
        // an unescaped hyphen). Let our validator preserve those semantics
        // without leaving a broken native constraint on the field.
        try{ new RegExp('', 'v'); }catch(e){ return; }
        try{ new RegExp('^(?:'+pattern+')$', 'v'); return; }catch(e){ /* legacy pattern */ }

        try{
            new RegExp('^(?:'+pattern+')$');
            input.setAttribute('data-ssp-legacy-pattern', pattern);
        }catch(e){ /* invalid patterns provide no native constraint */ }

        input.removeAttribute('pattern');
    }

    function validateField(input){
        // Skip disabled or hidden (display:none) fields except contenteditable
        if(input.disabled) return {valid:true};
        const rect = input.getBoundingClientRect();
        if(!isContentEditable(input) && rect.width === 0 && rect.height === 0 && input.type !== 'hidden'){
            // Gravity Forms 3.x can visually replace the choice control while
            // leaving the containing .gfield visible. Validate that logical
            // field, but continue to ignore genuinely hidden conditional rows.
            const gravityField = gravityChoiceField(input);
            const fieldRect = gravityField && gravityField.getBoundingClientRect
                ? gravityField.getBoundingClientRect()
                : null;
            if(!gravityField || !fieldRect || (fieldRect.width === 0 && fieldRect.height === 0)){
                return {valid:true};
            }
        }

        // Prefer browser validation API where possible
        // But we want to provide our own messages and styling
        let customMessage = '';

        // Required handling (including radio/checkbox groups)
        if(input.required || (isRadioOrCheckbox(input) && isRequiredChoice(input))){
            if(isRadioOrCheckbox(input)){
                const group = requiredChoiceGroup(input);
                let anyChecked = false;
                group.forEach(i=>{ if(i.checked) anyChecked=true; });
                if(!anyChecked){
                    customMessage = customMessage || getValidationMessage('required', 'This field is required.');
                }
            } else if(input.type === 'file') {
                if(!input.files || input.files.length === 0){
                    customMessage = customMessage || getValidationMessage('fileRequired', 'Please select a file.');
                }
            } else if(!input.value || input.value.trim() === ''){
                customMessage = customMessage || getValidationMessage('required', 'This field is required.');
            }
        }

        // Pattern
        const fieldPattern = input.getAttribute && (input.getAttribute('data-ssp-legacy-pattern') || input.getAttribute('pattern'));
        if(!customMessage && fieldPattern){
            try{
                const re = new RegExp('^(?:'+fieldPattern+')$');
                if(input.value && !re.test(input.value)){
                    customMessage = getValidationMessage('patternMismatch', 'Please match the requested format.');
                }
            }catch(e){/* ignore invalid pattern */}
        }

        // Type-specific
        if(!customMessage && input.value){
            switch(input.type){
                case 'email':
                    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.value)){
                        customMessage = getValidationMessage('emailInvalid', 'Please enter a valid email address.');
                    }
                    break;
                case 'url':
                    try{ new URL(input.value); } catch(e){ customMessage = getValidationMessage('urlInvalid', 'Please enter a valid URL.'); }
                    break;
                case 'number':
                    const val = Number(input.value);
                    if(Number.isNaN(val)){
                        customMessage = getValidationMessage('numberInvalid', 'Please enter a number.');
                    } else {
                        if(input.min !== '' && val < Number(input.min)){
                            customMessage = getValidationMessage('numberMin', 'Value must be greater than or equal to %s.', [input.min]);
                        }
                        if(!customMessage && input.max !== '' && val > Number(input.max)){
                            customMessage = getValidationMessage('numberMax', 'Value must be less than or equal to %s.', [input.max]);
                        }
                        if(!customMessage && input.step && input.step !== 'any'){
                            const step = Number(input.step);
                            if(step>0){
                                const base = input.min !== '' ? Number(input.min) : 0;
                                const diff = (val - base) / step;
                                if(Math.abs(diff - Math.round(diff)) > 1e-8){
                                    customMessage = getValidationMessage('stepMismatch', 'Please enter a valid value.');
                                }
                            }
                        }
                    }
                    break;
            }
        }

        // Length constraints
        if(!customMessage && input.value){
            if(input.maxLength && input.maxLength > 0 && input.value.length > input.maxLength){
                customMessage = getValidationMessage('tooLong', 'Please shorten this text to %s characters or less.', [input.maxLength]);
            }
            if(!customMessage && input.minLength && input.value.length < input.minLength){
                customMessage = getValidationMessage('tooShort', 'Please lengthen this text to at least %s characters.', [input.minLength]);
            }
        }

        // File accept
        if(!customMessage && input.type === 'file' && input.accept && input.files && input.files.length){
            const accepts = input.accept.split(',').map(a=>a.trim().toLowerCase());
            for(const f of input.files){
                const name = f.name.toLowerCase();
                const type = (f.type||'').toLowerCase();
                const ok = accepts.some(acc => {
                    if(acc.startsWith('.')) return name.endsWith(acc);
                    if(acc.endsWith('/*')) return type.startsWith(acc.slice(0,-1));
                    return type === acc;
                });
                if(!ok){ customMessage = getValidationMessage('fileTypeInvalid', 'Selected file type is not allowed.'); break; }
            }
        }

        if(customMessage){
            setFieldError(input, customMessage);
            return {valid:false, message:customMessage};
        } else {
            setFieldError(input, '');
            return {valid:true};
        }
    }

    function markRequiredFromAria(form){
        try{
            const inputs = form.querySelectorAll('input');
            const textareas = form.querySelectorAll('textarea');
            const selects = form.querySelectorAll('select');
            inputs.forEach(el => { if(el.getAttribute('aria-required') === 'true'){ el.required = true; } });
            textareas.forEach(el => { if(el.getAttribute('aria-required') === 'true'){ el.required = true; } });
            selects.forEach(el => { if(el.getAttribute('aria-required') === 'true'){ el.required = true; } });
        }catch(e){ /* noop */ }
    }

    function validationFields(form){
        if(!form || typeof form.querySelectorAll !== 'function') return [];
        return Array.prototype.slice.call(
            form.querySelectorAll('input, select, textarea, [contenteditable]')
        );
    }

    function bindValidationField(field){
        if(!field || field.__sspValidationBound || typeof field.addEventListener !== 'function') return;
        field.__sspValidationBound = true;
        preparePatternCompatibility(field);
        const handler = () => validateField(field);
        field.addEventListener('blur', handler);
        field.addEventListener('input', handler);
        if(isRadioOrCheckbox(field)){
            field.addEventListener('change', () => {
                requiredChoiceGroup(field).forEach(validateField);
            });
        }
    }

    function renderValidationSummary(form, firstInvalid, shouldFocus){
        let top = form.querySelector('.ssp-form-error-summary');
        if(firstInvalid){
            if(!top){
                top = document.createElement('div');
                top.className = 'ssp-form-error-summary';
                top.style.cssText = 'width:100%;background:#ffe0e0;color:#7a0000;padding:10px;margin:0 0 12px;border:1px solid #f5b5b5;';
                form.insertBefore(top, form.firstChild);
            }
            top.textContent = getValidationMessage(
                'validationSummary',
                'Please fix the errors highlighted below and try again.'
            );
            if(shouldFocus && typeof firstInvalid.focus === 'function'){
                firstInvalid.focus({preventScroll:false});
            }
            return;
        }

        if(top){
            top.textContent = '';
            if(top.parentElement){ top.parentElement.removeChild(top); }
        }
    }

    function validateForm(form, options){
        if(!form) return false;
        // Oxygen's Breakdance Form Builder owns its multi-step validation and
        // the managed transport only intercepts the final provider request.
        if(form.classList && form.classList.contains('breakdance-form')) return true;

        markRequiredFromAria(form);
        const fields = validationFields(form);
        let firstInvalid = null;
        fields.forEach(field => {
            bindValidationField(field);
            const result = validateField(field);
            if(!result.valid && !firstInvalid){ firstInvalid = field; }
        });
        renderValidationSummary(
            form,
            firstInvalid,
            !options || options.focus !== false
        );
        return !firstInvalid;
    }

    // The transport calls this before every managed submission, including
    // Gravity Forms' gform_submit_form XHR path which does not reliably emit a
    // native submit event in current Gravity Forms versions.
    window.__SSP_VALIDATE_FORM__ = validateForm;

    function attachValidationToForm(form){
        if(!form) return;
        // Oxygen's Breakdance Form Builder owns validation, multi-step state,
        // and its submission UI. The managed transport intercepts only its
        // final fetch, so this generic validator must not alter the form.
        if(form.classList && form.classList.contains('breakdance-form')) return;
        markRequiredFromAria(form);
        validationFields(form).forEach(bindValidationField);
        if(form.__sspValidationAttached) return;
        form.__sspValidationAttached = true;
        // Avoid native tooltip popups; we render our own messages
        form.setAttribute('novalidate','novalidate');

        form.addEventListener('submit', function(e){
            if(!validateForm(form, {focus:true})){
                e.preventDefault();
                e.stopPropagation();
            }
        }, true);
    }

    function findFormBySettings(settings){
        // We try multiple strategies depending on plugin type
        // 0) Hidden input name (for "Other Plugin" or generic setups): prefer matching by value first
        if (settings.form_hidden_name) {
            try {
                const baseSel = 'form input[name="' + CSS.escape(settings.form_hidden_name) + '"]';
                if (settings.form_id) {
                    const byVal = document.querySelector(baseSel + '[value="' + CSS.escape(settings.form_id) + '"]');
                    if (byVal) { return byVal.closest('form'); }
                }
                const any = document.querySelector(baseSel);
                if (any) { return any.closest('form'); }
            } catch(e) { /* noop */ }
        }
        // 1) Kadence Forms: match by hidden field value `_kb_form_id`
        if (settings.form_id) {
            const kadHidden = document.querySelector('form input[name="_kb_form_id"][value="' + CSS.escape(settings.form_id) + '"]');
            if (kadHidden) { return kadHidden.closest('form'); }
        }
        // 2) Direct by id (covers many builders if DOM id matches config)
        if(settings.form_id){
            const byId = document.getElementById(settings.form_id);
            if(byId && byId.tagName && byId.tagName.toLowerCase() === 'form'){
                return byId;
            }
            // In case someone configured an element id at the wrapper, still try to find a child form.
            const maybeWrap = document.getElementById(settings.form_id);
            if(maybeWrap && maybeWrap.querySelector){
                const innerForm = maybeWrap.querySelector('form');
                if(innerForm){ return innerForm; }
            }
        }
        // 3) Elementor: hidden input name="form_id" equals settings.form_id
        const elHidden = document.querySelector('form input[name="form_id"][value="'+CSS.escape(settings.form_id)+'"]');
        if(elHidden){ return elHidden.closest('form'); }
        // 4) CF7: hidden _wpcf7 equals id
        const cf7Hidden = document.querySelector('form input[name="_wpcf7"][value="'+CSS.escape(settings.form_id)+'"]');
        if(cf7Hidden){ return cf7Hidden.closest('form'); }
        // 5) Gravity Forms: hidden gform_submit equals id
        const gfHidden = document.querySelector('form input[name="gform_submit"][value="'+CSS.escape(settings.form_id)+'"]');
        if(gfHidden){ return gfHidden.closest('form'); }
        // 6) Fluent Forms: hidden _fluentform_id equals id or data-form-id attribute
        const ffHidden = document.querySelector('form.frm-fluent-form input[name="_fluentform_id"][value="'+CSS.escape(settings.form_id)+'"]');
        if(ffHidden){ return ffHidden.closest('form'); }
        const ffData = document.querySelector('form.frm-fluent-form[data-form-id="'+CSS.escape(settings.form_id)+'"]');
        if(ffData){ return ffData; }
        // 7) Forminator: hidden input name="form_id", data-form-id, or wrappers/ids matching forminator-module-<id> / forminator-form-<id>
        const foHidden = document.querySelector('form.forminator-custom-form input[name="form_id"][value="'+CSS.escape(settings.form_id)+'"]');
        if(foHidden){ return foHidden.closest('form'); }
        // Match by data-form-id on the <form>
        const foData = document.querySelector('form.forminator-custom-form[data-form-id="'+CSS.escape(settings.form_id)+'"]');
        if(foData){ return foData; }
        // If form_id is numeric string, prefer forminator-module-<id> as the form element id
        try {
            if(/^\d+$/.test(String(settings.form_id))){
                const byModuleId = document.getElementById('forminator-module-' + settings.form_id);
                if(byModuleId && byModuleId.tagName && byModuleId.tagName.toLowerCase() === 'form'){ return byModuleId; }
                const byFormId = document.getElementById('forminator-form-' + settings.form_id);
                if(byFormId && byFormId.tagName && byFormId.tagName.toLowerCase() === 'form'){ return byFormId; }
                // Wrapper with id forminator-module-<id>, find inner form
                const moduleWrap = document.getElementById('forminator-module-' + settings.form_id);
                if(moduleWrap && moduleWrap.querySelector){
                    const inner = moduleWrap.querySelector('form.forminator-custom-form');
                    if(inner){ return inner; }
                }
            }
        } catch(e){ /* noop */ }
        return null;
    }

    function init(){
        const contextMeta = document.querySelector("meta[name='ssp-render-context']");
        if(contextMeta && contextMeta.getAttribute('content') !== 'static'){ return; }
        const configMeta = document.querySelector("meta[name='ssp-config-path']");
        if(!configMeta){ return; }
        const versionMeta = document.querySelector("meta[name='ssp-config-version']");
        let version_suffix = '';
        if(versionMeta){
            const v = versionMeta.getAttribute('content');
            if(v){ version_suffix = '?ver=' + encodeURIComponent(v); }
        }
        const configPath = configMeta.getAttribute('content');
        const configUrl = sspBuildConfigUrl(configPath, 'forms.json', version_suffix);

        function markWrappers(form){
            try{
                form.querySelectorAll('input,select,textarea').forEach(inp => {
                    if(!inp.closest('[data-ssp-field]')){
                        const wrappers = [
                            inp.closest('.elementor-field-group'),
                            inp.closest('.wpcf7-form-control-wrap'),
                            inp.closest('.gfield'),
                            inp.closest('.forminator-field'),
                        ].filter(Boolean);
                        if(wrappers[0]) wrappers[0].setAttribute('data-ssp-field','1');
                    }
                });
            }catch(e){ /* noop */ }
        }

        let currentConfig = [];
        let rescanScheduled = false;

        function attachFromConfig(json){
            if(!Array.isArray(json)) return;
            json.forEach(settings => {
                const form = findFormBySettings(settings);
                if(form){
                    markWrappers(form);
                    attachValidationToForm(form);
                }
            });
        }

        function attachFallbackAll(){
            // Fallback: attach to any known form selector on the page to ensure validation even if config lookup fails
            const forms = document.querySelectorAll(
                ".wpcf7 form, .wpcf7-form, .gform_wrapper form, .wpforms-container form, .elementor-form, .wsf-form, .frm-fluent-form, .brxe-form, .brxe-brf-pro-forms, .wp-block-kadence-form form, .forminator-custom-form"
            );
            forms.forEach(form => {
                markWrappers(form);
                attachValidationToForm(form);
            });
        }

        function rescan(){
            rescanScheduled = false;
            attachFromConfig(currentConfig);
            attachFallbackAll();
        }

        function scheduleRescan(){
            if(rescanScheduled) return;
            rescanScheduled = true;
            Promise.resolve().then(rescan);
        }

        // Gravity Forms replaces the form DOM after AJAX pagination and
        // submission. Observe replacements and also subscribe to both its
        // legacy jQuery event and current CustomEvent contract.
        if(typeof MutationObserver !== 'undefined' && document.body){
            new MutationObserver(scheduleRescan).observe(document.body, {
                childList: true,
                subtree: true
            });
        }
        document.addEventListener('gform/post_render', scheduleRescan);
        if(window.jQuery){
            window.jQuery(document).on('gform_post_render.sspValidation', scheduleRescan);
        }

        fetch(configUrl)
            .then(r=>{ if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); })
            .then(json => {
                currentConfig = Array.isArray(json) ? json : [];
                rescan();
            })
            .catch(()=>{
                // If config can't be loaded, still try to attach validation to known forms
                rescan();
            });
    }

    if(document.readyState === 'loading'){
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
