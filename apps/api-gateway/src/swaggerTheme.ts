export const INFLIQ_LOGO_SVG = `<svg viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect width="40" height="40" rx="11" fill="#5F03FF"/>
  <circle cx="17" cy="22.5" r="8.5" stroke="#FFFFFF" stroke-width="3.4"/>
  <path d="M23.5 29L18.8 28.5L23 23.8L23.5 29Z" fill="#FFFFFF"/>
  <path d="M23.5 11.5C27.1 11.5 28.7 9.9 28.7 5.8C28.7 9.9 30.3 11.5 33.9 11.5C30.3 11.5 28.7 13.1 28.7 17.2C28.7 13.1 27.1 11.5 23.5 11.5Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="1.1" stroke-linejoin="round"/>
</svg>`;

export const INFLIQ_SWAGGER_CSS = `
  :root {
    --infliq-accent: #5B21B6;
    --infliq-accent-soft: #F3F0FF;
    --infliq-bg: #F8FAFC;
    --infliq-card: #FFFFFF;
    --infliq-border: #E2E8F0;
    --infliq-border-hover: #CBD5E1;
    --infliq-text: #0F172A;
    --infliq-muted: #64748B;
  }

  body {
    margin: 0;
    background: var(--infliq-bg);
    font-family: 'Inter', 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    color: var(--infliq-text);
    -webkit-font-smoothing: antialiased;
  }

  /* Hide default SmartBear green topbar */
  .swagger-ui .topbar {
    display: none !important;
  }

  /* Hide version & OAS 3.0 pills next to title */
  .swagger-ui .info .title small,
  .swagger-ui .info .title small.version-stamp {
    display: none !important;
  }

  /* Calm, Clean Sticky INFLIQ Header + Global Search */
  #infliq-docs-header {
    position: sticky;
    top: 0;
    z-index: 1000;
    background: rgba(255, 255, 255, 0.96);
    backdrop-filter: blur(10px);
    -webkit-backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--infliq-border);
    padding: 12px 24px;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
  }
  .infliq-header-inner {
    max-width: 1180px;
    margin: 0 auto;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .infliq-brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .infliq-logo-icon {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    box-shadow: 0 2px 6px rgba(95, 3, 255, 0.16);
  }
  .infliq-logo-icon img {
    width: 36px;
    height: 36px;
    display: block;
    border-radius: 10px;
  }
  .infliq-brand-title {
    font-size: 17px;
    font-weight: 700;
    letter-spacing: -0.2px;
    color: var(--infliq-text);
    line-height: 1.2;
  }
  .infliq-brand-sub {
    font-size: 12px;
    color: var(--infliq-muted);
    font-weight: 500;
  }

  .infliq-search-wrap {
    flex: 1;
    min-width: 260px;
    max-width: 500px;
    position: relative;
    display: flex;
    align-items: center;
  }
  #infliq-api-search {
    width: 100%;
    height: 40px;
    padding: 0 104px 0 38px;
    border-radius: 10px;
    border: 1px solid var(--infliq-border);
    background: #F8FAFC;
    color: var(--infliq-text);
    font-size: 13.5px;
    font-weight: 500;
    outline: none;
    transition: background 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease;
  }
  #infliq-api-search:focus {
    background: #FFFFFF;
    border-color: #94A3B8;
    box-shadow: 0 0 0 3px rgba(148, 163, 184, 0.18);
  }
  #infliq-api-search::placeholder {
    color: #94A3B8;
  }
  .infliq-search-icon {
    position: absolute;
    left: 12px;
    width: 16px;
    height: 16px;
    color: #94A3B8;
    pointer-events: none;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  #infliq-search-count {
    position: absolute;
    right: 8px;
    font-size: 11.5px;
    font-weight: 600;
    color: #475569;
    background: #EEF2F6;
    padding: 3px 9px;
    border-radius: 999px;
    pointer-events: none;
  }
  #infliq-no-results {
    display: none;
    max-width: 1132px;
    margin: 20px auto 0;
    padding: 28px 24px;
    border-radius: 14px;
    background: #FFFFFF;
    border: 1px dashed var(--infliq-border-hover);
    text-align: center;
    color: var(--infliq-muted);
    font-size: 14.5px;
  }
  #infliq-no-results strong {
    color: var(--infliq-text);
  }

  /* Clean Main Container */
  .swagger-ui .wrapper {
    max-width: 1180px;
    padding: 0 24px;
  }
  .swagger-ui .info {
    margin: 22px 0 16px;
  }
  .swagger-ui .info .title {
    font-size: 24px;
    font-weight: 700;
    letter-spacing: -0.3px;
    color: var(--infliq-text);
  }
  .swagger-ui .info p {
    color: var(--infliq-muted);
    font-size: 14px;
    margin-top: 6px;
  }
  .swagger-ui .scheme-container {
    background: var(--infliq-card);
    border: 1px solid var(--infliq-border);
    border-radius: 12px;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03);
    padding: 12px 18px;
    margin: 0 auto 18px;
    max-width: 1132px;
  }
  .swagger-ui .servers-title {
    font-size: 12px !important;
    font-weight: 600 !important;
    color: var(--infliq-muted) !important;
    text-transform: uppercase;
    letter-spacing: 0.4px;
  }
  .swagger-ui select {
    border-radius: 8px !important;
    border: 1px solid var(--infliq-border) !important;
    background: #F8FAFC !important;
    color: var(--infliq-text) !important;
    font-weight: 600 !important;
    padding: 6px 28px 6px 12px !important;
    box-shadow: none !important;
  }

  /* Module Cards (Calm Accordion Cards) */
  .swagger-ui .opblock-tag-section {
    background: var(--infliq-card);
    border: 1px solid var(--infliq-border);
    border-radius: 14px;
    margin-bottom: 10px;
    padding: 2px 16px;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.025);
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .swagger-ui .opblock-tag-section:hover {
    border-color: var(--infliq-border-hover);
    box-shadow: 0 3px 10px rgba(15, 23, 42, 0.04);
  }
  .swagger-ui .opblock-tag {
    border-bottom: none !important;
    padding: 13px 4px !important;
    margin: 0 !important;
    font-size: 16px !important;
    font-weight: 700 !important;
    color: var(--infliq-text) !important;
    display: flex !important;
    align-items: center !important;
    gap: 10px !important;
  }
  .swagger-ui .opblock-tag:hover {
    background: transparent !important;
  }
  .swagger-ui .opblock-tag small {
    font-size: 13px !important;
    color: var(--infliq-muted) !important;
    font-weight: 400 !important;
    flex: 1 !important;
  }
  .infliq-module-count {
    display: inline-flex;
    align-items: center;
    padding: 3px 10px;
    border-radius: 999px;
    background: #F1F5F9;
    border: 1px solid #E2E8F0;
    color: #334155;
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
    margin-right: 6px;
  }
  .infliq-module-new-count {
    display: inline-flex;
    align-items: center;
    padding: 3px 10px;
    border-radius: 999px;
    background: #F5F3FF;
    border: 1px solid #DDD6FE;
    color: #5B21B6;
    font-size: 11.5px;
    font-weight: 700;
    white-space: nowrap;
    margin-right: 4px;
  }

  /* Internal Module Search Bar */
  .infliq-module-search-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 4px 0 12px;
    padding: 8px 12px;
    background: #F8FAFC;
    border: 1px solid var(--infliq-border);
    border-radius: 10px;
  }
  .infliq-module-search-icon {
    color: #94A3B8;
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }
  .infliq-module-search-input {
    flex: 1;
    border: none;
    background: transparent;
    color: var(--infliq-text);
    font-size: 13px;
    font-weight: 500;
    outline: none;
  }
  .infliq-module-search-input::placeholder {
    color: #94A3B8;
  }
  .infliq-module-search-status {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--infliq-muted);
    white-space: nowrap;
  }
  .infliq-module-empty {
    display: none;
    padding: 14px;
    margin-bottom: 10px;
    border-radius: 10px;
    background: #F8FAFC;
    border: 1px dashed var(--infliq-border-hover);
    color: var(--infliq-muted);
    font-size: 13px;
    text-align: center;
  }

  /* Endpoint Rows Inside Expanded Module */
  .swagger-ui .opblock {
    border-radius: 10px !important;
    margin: 0 0 8px !important;
    box-shadow: none !important;
  }
  .swagger-ui .opblock .opblock-summary {
    padding: 7px 12px !important;
  }
  .swagger-ui .opblock .opblock-summary-method {
    border-radius: 7px !important;
    min-width: 68px !important;
    font-weight: 700 !important;
    font-size: 12px !important;
  }
  .swagger-ui .btn.authorize {
    border-color: #CBD5E1 !important;
    background: #FFFFFF !important;
    color: #0F172A !important;
    border-radius: 9px !important;
    font-weight: 600 !important;
    padding: 6px 14px !important;
  }
  .swagger-ui .btn.authorize:hover {
    background: #F8FAFC !important;
    border-color: #94A3B8 !important;
  }
  .swagger-ui .btn.authorize svg {
    fill: #16A34A !important;
  }
  .swagger-ui .btn.execute {
    background-color: #0F172A !important;
    border-color: #0F172A !important;
    border-radius: 9px !important;
  }

  /* NEW tag & Read Web / Read App implementation tracker pills */
  .infliq-new-filter-group {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }
  .infliq-new-filter-btn {
    height: 36px;
    padding: 0 12px;
    border-radius: 10px;
    border: 1px solid #DDD6FE;
    background: #F5F3FF;
    color: #5B21B6;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    white-space: nowrap;
    transition: all 0.15s ease;
  }
  .infliq-new-filter-btn:hover {
    background: #EDE9FE;
  }
  .infliq-new-filter-btn.active {
    background: #5B21B6;
    color: #FFFFFF;
    border-color: #5B21B6;
  }
  .infliq-row-badges {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-left: auto;
    margin-right: 10px;
    flex-shrink: 0;
  }
  .infliq-badge-new {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 999px;
    background: #EDE9FE;
    border: 1px solid #C4B5FD;
    color: #5B21B6;
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 0.4px;
    text-transform: uppercase;
  }
  .infliq-read-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 9px;
    border-radius: 999px;
    border: 1px solid #CBD5E1;
    background: #FFFFFF;
    color: #475569;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.15s ease;
  }
  .infliq-read-btn:hover {
    border-color: #94A3B8;
    background: #F8FAFC;
  }
  .infliq-read-btn.done {
    background: #DCFCE7;
    border-color: #86EFAC;
    color: #166534;
  }
  .infliq-copy-prompt-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border-radius: 8px;
    border: 1px solid #E2E8F0;
    background: #FFFFFF;
    color: #5B21B6;
    cursor: pointer;
    flex-shrink: 0;
    transition: all 0.15s ease;
  }
  .infliq-copy-prompt-btn:hover {
    background: #F5F3FF;
    border-color: #C4B5FD;
  }
  .infliq-copy-prompt-btn.copied {
    background: #DCFCE7;
    border-color: #86EFAC;
    color: #166534;
  }
  .infliq-section-prompt-btn {
    width: 30px;
    height: 30px;
    margin-right: 6px;
  }
`;

export const INFLIQ_SWAGGER_JS = `
(function () {
  var SEARCH_SVG = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>';
  var COPY_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
  var CHECK_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  var cachedSpec = null;
  var tagCounts = {};
  var tagNewOps = {};
  var tagOpsMap = {};
  var opSpecMap = {};
  var newOpKeys = {};
  var apiStatuses = {};
  var newFilterMode = null; // null | 'web' | 'app'
  var totalApis = 0;
  var domObserver = null;
  var decorateTimer = null;
  var isDecorating = false;

  function copyTextToClipboard(text, btn, defaultHtml) {
    function markCopied() {
      btn.classList.add('copied');
      btn.innerHTML = CHECK_SVG;
      setTimeout(function () {
        btn.classList.remove('copied');
        btn.innerHTML = defaultHtml;
      }, 1800);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(markCopied).catch(function () {
        fallbackCopy(text, markCopied);
      });
    } else {
      fallbackCopy(text, markCopied);
    }
  }

  function fallbackCopy(text, onDone) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch (e) {}
    document.body.removeChild(ta);
    onDone();
  }

  function buildExampleFromSchema(schema) {
    if (!schema || typeof schema !== 'object') return null;
    if (schema.example !== undefined) return schema.example;
    if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
    if (schema.type === 'object' || schema.properties) {
      var obj = {};
      var props = schema.properties || {};
      Object.keys(props).forEach(function (k) {
        var val = buildExampleFromSchema(props[k]);
        if (val !== null && val !== undefined) obj[k] = val;
      });
      return obj;
    }
    if (schema.type === 'array') {
      var item = buildExampleFromSchema(schema.items || { type: 'string' });
      return item !== null ? [item] : [];
    }
    if (schema.type === 'boolean') return true;
    if (schema.type === 'integer' || schema.type === 'number') return 1;
    if (schema.format === 'uuid') return '<uuid>';
    return '<string>';
  }

  function formatOpDetails(method, path, op, compact) {
    var lines = [];
    var requiresAuth = Array.isArray(op.security) && op.security.length > 0;
    lines.push((compact ? '' : 'Endpoint: ') + method + ' ' + path);
    if (op.summary) lines.push((compact ? '  Summary: ' : 'Summary: ') + op.summary);
    lines.push((compact ? '  Auth: ' : 'Auth: ') + (requiresAuth ? 'Requires Authorization: Bearer <accessToken>' : 'Public (no Bearer token required)'));

    if (Array.isArray(op.parameters) && op.parameters.length > 0) {
      var pStr = op.parameters.map(function (p) {
        var ex = p.schema && p.schema.example !== undefined ? '=' + p.schema.example : '';
        return p.name + ' (' + p.in + (p.required ? ', required' : '') + ex + ')';
      }).join(', ');
      lines.push((compact ? '  Params: ' : 'Parameters: ') + pStr);
    }

    var bodySchema = op.requestBody && op.requestBody.content && op.requestBody.content['application/json'] && op.requestBody.content['application/json'].schema;
    if (bodySchema) {
      var exObj = buildExampleFromSchema(bodySchema);
      if (exObj && typeof exObj === 'object') {
        if (compact) {
          lines.push('  Body: ' + JSON.stringify(exObj));
        } else {
          lines.push('Request Body (application/json):');
          lines.push(JSON.stringify(exObj, null, 2));
        }
      }
    }
    return lines.join('\\n');
  }

  function buildSingleApiPrompt(method, path) {
    var key = method + ' ' + path;
    var entry = opSpecMap[key];
    var op = (entry && entry.op) || {};
    var moduleName = (Array.isArray(op.tags) && op.tags[0]) || 'General';
    var baseUrl = window.location.origin;

    return [
      'Implement this INFLIQ Backend API in the UI (Web & Mobile App):',
      '',
      'Base URL: ' + baseUrl,
      'Module: ' + moduleName,
      formatOpDetails(method, path, op, false),
      '',
      'Implementation Instructions (Web & Mobile):',
      '1. Integrate this endpoint using the existing API client/service layer with proper TypeScript types.',
      '2. Handle loading, empty, success, and error states (show inline field validation errors and toast/banner messages for server errors).',
      '3. Attach Authorization: Bearer <accessToken> if required and handle 401 token refresh cleanly.',
      '4. Match the existing INFLIQ UI design system and do not hardcode mock/dummy data.',
    ].join('\\n');
  }

  function buildSectionPrompt(rawTag) {
    var key = rawTag.trim().toLowerCase();
    var list = tagOpsMap[key] || [];
    var baseUrl = window.location.origin;
    var lines = [
      'Implement the entire "' + rawTag + '" module in the INFLIQ UI (Web & Mobile App) using the live Production Backend APIs below:',
      '',
      'Base URL: ' + baseUrl,
      'Module: ' + rawTag + ' (' + list.length + ' APIs)',
      'Auth Header (for protected endpoints): Authorization: Bearer <accessToken>',
      '',
      'Endpoints to integrate:',
    ];
    list.forEach(function (item, idx) {
      lines.push((idx + 1) + '. ' + formatOpDetails(item.method, item.path, item.op, true));
    });
    lines.push('');
    lines.push('Implementation Instructions (Web & Mobile):');
    lines.push('1. Wire all endpoints above into the corresponding "' + rawTag + '" screens/components using the existing API service layer.');
    lines.push('2. Handle loading states, empty states, pagination, and clear inline/toast error handling for every API call.');
    lines.push('3. Keep request/response contracts strictly aligned with the endpoints above and maintain feature parity across Web & Mobile.');
    lines.push('4. Do not break existing working flows; verify every screen end-to-end against ' + baseUrl + '.');
    return lines.join('\\n');
  }

  function getPendingNewCountForTag(tagKey) {
    var list = tagNewOps[tagKey] || [];
    var pending = 0;
    for (var i = 0; i < list.length; i++) {
      var st = apiStatuses[list[i]] || {};
      if (!(st.web && st.app)) pending++;
    }
    return pending;
  }

  function refreshNewCountBadges() {
    var pendingWeb = 0;
    var pendingApp = 0;
    Object.keys(newOpKeys).forEach(function (k) {
      var st = apiStatuses[k] || {};
      if (!st.web) pendingWeb++;
      if (!st.app) pendingApp++;
    });
    var webBtn = document.getElementById('infliq-new-web-filter');
    var appBtn = document.getElementById('infliq-new-app-filter');
    if (webBtn) webBtn.textContent = 'Web New (' + pendingWeb + ')';
    if (appBtn) appBtn.textContent = 'App New (' + pendingApp + ')';

    document.querySelectorAll('.opblock-tag-section').forEach(function (sec) {
      var tagBtn = sec.querySelector('.opblock-tag');
      if (!tagBtn) return;
      var key = (tagBtn.getAttribute('data-tag') || '').trim().toLowerCase();
      var pending = getPendingNewCountForTag(key);
      var newBadge = tagBtn.querySelector('.infliq-module-new-count');
      if (pending > 0) {
        if (!newBadge) {
          newBadge = document.createElement('span');
          newBadge.className = 'infliq-module-new-count';
          var countBadge = tagBtn.querySelector('.infliq-module-count');
          var arrowBtn = tagBtn.querySelector('button.expand-operation');
          if (countBadge) tagBtn.insertBefore(newBadge, countBadge);
          else if (arrowBtn) tagBtn.insertBefore(newBadge, arrowBtn);
          else tagBtn.appendChild(newBadge);
        }
        var desiredText = pending + ' New';
        if (newBadge.textContent !== desiredText) newBadge.textContent = desiredText;
        if (newBadge.style.display !== 'inline-flex') newBadge.style.display = 'inline-flex';
      } else if (newBadge && newBadge.style.display !== 'none') {
        newBadge.style.display = 'none';
      }
    });
  }

  function fetchApiStatuses() {
    return fetch('/docs/api-status')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        apiStatuses = (data && data.statuses) || {};
      })
      .catch(function () {});
  }

  function saveApiStatus(key, target, done) {
    if (!apiStatuses[key]) apiStatuses[key] = { web: false, app: false };
    apiStatuses[key][target] = done;
    return fetch('/docs/api-status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: key, target: target, done: done }),
    }).catch(function () {});
  }

  function decorateOperationRows() {
    var ops = document.querySelectorAll('.swagger-ui .opblock');
    ops.forEach(function (op) {
      var summary = op.querySelector('.opblock-summary');
      var methodEl = op.querySelector('.opblock-summary-method');
      var pathEl = op.querySelector('.opblock-summary-path');
      if (!summary || !methodEl || !pathEl) return;

      var method = (methodEl.textContent || '').trim().toUpperCase();
      var path = (pathEl.getAttribute('data-path') || pathEl.textContent || '').trim();
      var opKey = method + ' ' + path;
      var isNew = Boolean(newOpKeys[opKey]);

      var wrap = summary.querySelector('.infliq-row-badges');
      if (!wrap) {
        wrap = document.createElement('span');
        wrap.className = 'infliq-row-badges';
        wrap.addEventListener('click', function (e) { e.stopPropagation(); });

        // Copy Prompt button on EVERY individual API row
        var promptBtn = document.createElement('button');
        promptBtn.type = 'button';
        promptBtn.className = 'infliq-copy-prompt-btn';
        promptBtn.title = 'Copy UI implementation prompt for this API (Web & Mobile)';
        var promptBtnHtml = COPY_SVG;
        promptBtn.innerHTML = promptBtnHtml;
        promptBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          e.preventDefault();
          copyTextToClipboard(buildSingleApiPrompt(method, path), promptBtn, promptBtnHtml);
        });
        wrap.appendChild(promptBtn);

        if (isNew) {
          var newPill = document.createElement('span');
          newPill.className = 'infliq-badge-new';
          newPill.textContent = 'NEW';

          var webBtn = document.createElement('button');
          webBtn.type = 'button';
          webBtn.className = 'infliq-read-btn';
          webBtn.setAttribute('data-target', 'web');

          var appBtn = document.createElement('button');
          appBtn.type = 'button';
          appBtn.className = 'infliq-read-btn';
          appBtn.setAttribute('data-target', 'app');

          function syncBtns() {
            var st = apiStatuses[opKey] || { web: false, app: false };
            webBtn.classList.toggle('done', Boolean(st.web));
            webBtn.textContent = st.web ? '✓ Web Done' : 'Read Web';
            appBtn.classList.toggle('done', Boolean(st.app));
            appBtn.textContent = st.app ? '✓ App Done' : 'Read App';
            newPill.style.display = st.web && st.app ? 'none' : 'inline-flex';
          }

          webBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            e.preventDefault();
            var cur = Boolean((apiStatuses[opKey] || {}).web);
            saveApiStatus(opKey, 'web', !cur);
            syncBtns();
            refreshNewCountBadges();
          });

          appBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            e.preventDefault();
            var cur = Boolean((apiStatuses[opKey] || {}).app);
            saveApiStatus(opKey, 'app', !cur);
            syncBtns();
            refreshNewCountBadges();
          });

          wrap.appendChild(newPill);
          wrap.appendChild(webBtn);
          wrap.appendChild(appBtn);
          syncBtns();
        }

        var arrow = summary.querySelector('.opblock-control-arrow');
        if (arrow) summary.insertBefore(wrap, arrow);
        else summary.appendChild(wrap);
      }
    });
  }

  function formatServerDropdown() {
    var options = document.querySelectorAll('.swagger-ui .servers select option');
    options.forEach(function (opt) {
      if (opt.value === '/' && opt.textContent !== 'Production') {
        opt.textContent = 'Production';
      }
    });
  }

  function decorateModuleCards() {
    if (isDecorating) return;
    isDecorating = true;
    var root = document.getElementById('swagger-ui');
    if (domObserver) domObserver.disconnect();
    try {
      formatServerDropdown();
      decorateOperationRows();
      var sections = document.querySelectorAll('.opblock-tag-section');
    sections.forEach(function (sec) {
      var tagBtn = sec.querySelector('.opblock-tag');
      if (!tagBtn) return;

      var rawTag = (tagBtn.getAttribute('data-tag') || '').trim();
      var key = rawTag.toLowerCase();

      // 1. Inject Copy Prompt button + API count pill on each service card
      if (!tagBtn.querySelector('.infliq-section-prompt-btn') && tagOpsMap[key] && tagOpsMap[key].length > 0) {
        var secPromptBtn = document.createElement('button');
        secPromptBtn.type = 'button';
        secPromptBtn.className = 'infliq-copy-prompt-btn infliq-section-prompt-btn';
        secPromptBtn.title = 'Copy UI implementation prompt for the entire ' + rawTag + ' section (Web & Mobile)';
        var secBtnHtml = COPY_SVG;
        secPromptBtn.innerHTML = secBtnHtml;
        secPromptBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          e.preventDefault();
          copyTextToClipboard(buildSectionPrompt(rawTag), secPromptBtn, secBtnHtml);
        });
        var newElRef = tagBtn.querySelector('.infliq-module-new-count');
        var countElRef = tagBtn.querySelector('.infliq-module-count');
        var arrowBtnRef = tagBtn.querySelector('button.expand-operation');
        if (newElRef) tagBtn.insertBefore(secPromptBtn, newElRef);
        else if (countElRef) tagBtn.insertBefore(secPromptBtn, countElRef);
        else if (arrowBtnRef) tagBtn.insertBefore(secPromptBtn, arrowBtnRef);
        else tagBtn.appendChild(secPromptBtn);
      }

      var badge = tagBtn.querySelector('.infliq-module-count');
      if (!badge && typeof tagCounts[key] === 'number') {
        badge = document.createElement('span');
        badge.className = 'infliq-module-count';
        var count = tagCounts[key];
        badge.textContent = count + (count === 1 ? ' API' : ' APIs');
        var arrowBtn = tagBtn.querySelector('button.expand-operation');
        if (arrowBtn) {
          tagBtn.insertBefore(badge, arrowBtn);
        } else {
          tagBtn.appendChild(badge);
        }
      }
      var pendingNew = getPendingNewCountForTag(key);
      var newBadge = tagBtn.querySelector('.infliq-module-new-count');
      if (pendingNew > 0) {
        if (!newBadge) {
          newBadge = document.createElement('span');
          newBadge.className = 'infliq-module-new-count';
          var countEl = tagBtn.querySelector('.infliq-module-count');
          var arrEl = tagBtn.querySelector('button.expand-operation');
          if (countEl) tagBtn.insertBefore(newBadge, countEl);
          else if (arrEl) tagBtn.insertBefore(newBadge, arrEl);
          else tagBtn.appendChild(newBadge);
        }
        var desiredNewText = pendingNew + ' New';
        if (newBadge.textContent !== desiredNewText) newBadge.textContent = desiredNewText;
        if (newBadge.style.display !== 'inline-flex') newBadge.style.display = 'inline-flex';
      } else if (newBadge && newBadge.style.display !== 'none') {
        newBadge.style.display = 'none';
      }

      // 2. Inject internal search bar inside each expanded service card
      var isOpen = sec.classList.contains('is-open');
      var container = sec.querySelector('.no-margin');
      if (isOpen && container) {
        if (!container.querySelector('.infliq-module-search-bar')) {
          var bar = document.createElement('div');
          bar.className = 'infliq-module-search-bar';
          bar.innerHTML =
            '<span class="infliq-module-search-icon">' + SEARCH_SVG + '</span>' +
            '<input class="infliq-module-search-input" type="search" placeholder="Search inside ' + rawTag.replace(/"/g, '&quot;') + '..." autocomplete="off" />' +
            '<span class="infliq-module-search-status"></span>';

          var emptyMsg = document.createElement('div');
          emptyMsg.className = 'infliq-module-empty';
          emptyMsg.textContent = 'No matching APIs in ' + rawTag + '.';

          var modInput = bar.querySelector('.infliq-module-search-input');
          var modStatus = bar.querySelector('.infliq-module-search-status');
          var allCount = typeof tagCounts[key] === 'number' ? tagCounts[key] : container.querySelectorAll('.opblock').length;
          modStatus.textContent = allCount + (allCount === 1 ? ' API' : ' APIs');

          modInput.addEventListener('click', function (e) { e.stopPropagation(); });
          modInput.addEventListener('input', function () {
            var q = (modInput.value || '').trim().toLowerCase();
            var ops = Array.from(container.querySelectorAll('.opblock'));
            var visible = 0;
            ops.forEach(function (op) {
              var text = (op.textContent || '').toLowerCase();
              var show = !q || text.indexOf(q) !== -1;
              op.style.display = show ? '' : 'none';
              if (show) visible++;
            });
            modStatus.textContent = q
              ? visible + ' / ' + ops.length
              : ops.length + (ops.length === 1 ? ' API' : ' APIs');
            emptyMsg.style.display = visible === 0 && q ? 'block' : 'none';
          });

          container.insertBefore(emptyMsg, container.firstChild);
          container.insertBefore(bar, container.firstChild);
        }
      }
    });
    } finally {
      isDecorating = false;
      if (domObserver && root) {
        domObserver.observe(root, { childList: true, subtree: true });
      }
    }
  }

  function mountInfliqHeader() {
    if (document.getElementById('infliq-docs-header')) return;
    var root = document.getElementById('swagger-ui');
    if (!root) return;

    var header = document.createElement('div');
    header.id = 'infliq-docs-header';
    header.innerHTML =
      '<div class="infliq-header-inner">' +
        '<div class="infliq-brand">' +
          '<div class="infliq-logo-icon">' +
            '<img src="/docs/infliq-logo.svg" alt="INFLIQ" />' +
          '</div>' +
          '<div>' +
            '<div class="infliq-brand-title">INFLIQ API Docs</div>' +
            '<div class="infliq-brand-sub">Production Gateway &bull; Tap any service to expand</div>' +
          '</div>' +
        '</div>' +
        '<div class="infliq-search-wrap">' +
          '<span class="infliq-search-icon">' + SEARCH_SVG + '</span>' +
          '<input id="infliq-api-search" type="search" placeholder="Search all APIs (e.g. login, story, viewers, upload, notifications)..." autocomplete="off" />' +
          '<span id="infliq-search-count">Loading...</span>' +
        '</div>' +
        '<div class="infliq-new-filter-group">' +
          '<button id="infliq-new-web-filter" type="button" class="infliq-new-filter-btn">Web New (0)</button>' +
          '<button id="infliq-new-app-filter" type="button" class="infliq-new-filter-btn">App New (0)</button>' +
        '</div>' +
      '</div>';

    var noResults = document.createElement('div');
    noResults.id = 'infliq-no-results';
    noResults.innerHTML = 'No API found matching <strong id="infliq-search-term"></strong> &mdash; not implemented yet.';

    document.body.insertBefore(header, document.body.firstChild);
    root.parentNode.insertBefore(noResults, root.nextSibling);

    var input = document.getElementById('infliq-api-search');
    var countBadge = document.getElementById('infliq-search-count');
    var termEl = document.getElementById('infliq-search-term');
    var webFilterBtn = document.getElementById('infliq-new-web-filter');
    var appFilterBtn = document.getElementById('infliq-new-app-filter');

    Promise.all([
      fetch('/docs/openapi.json').then(function (r) { return r.json(); }),
      fetchApiStatuses(),
    ])
      .then(function (results) {
        var spec = results[0];
        cachedSpec = spec;
        tagCounts = {};
        tagNewOps = {};
        tagOpsMap = {};
        opSpecMap = {};
        newOpKeys = {};
        totalApis = 0;
        Object.keys(spec.paths || {}).forEach(function (p) {
          var methods = spec.paths[p] || {};
          Object.keys(methods).forEach(function (m) {
            totalApis++;
            var op = methods[m] || {};
            var upperM = m.toUpperCase();
            var opKey = upperM + ' ' + p;
            opSpecMap[opKey] = { method: upperM, path: p, op: op };
            var tags = Array.isArray(op.tags) && op.tags.length ? op.tags : ['System'];
            if (op['x-new']) {
              newOpKeys[opKey] = true;
              tags.forEach(function (t) {
                var k = String(t).trim().toLowerCase();
                if (!tagNewOps[k]) tagNewOps[k] = [];
                tagNewOps[k].push(opKey);
              });
            }
            tags.forEach(function (t) {
              var k = String(t).trim().toLowerCase();
              tagCounts[k] = (tagCounts[k] || 0) + 1;
              if (!tagOpsMap[k]) tagOpsMap[k] = [];
              tagOpsMap[k].push({ method: upperM, path: p, op: op });
            });
          });
        });
        countBadge.textContent = totalApis + ' APIs';
        decorateModuleCards();
        refreshNewCountBadges();
      })
      .catch(function () {
        countBadge.textContent = 'Ready';
      });

    function applyNewFilter(mode) {
      newFilterMode = newFilterMode === mode ? null : mode;
      if (webFilterBtn) webFilterBtn.classList.toggle('active', newFilterMode === 'web');
      if (appFilterBtn) appFilterBtn.classList.toggle('active', newFilterMode === 'app');
      var sections = Array.from(document.querySelectorAll('.opblock-tag-section'));
      if (!newFilterMode) {
        sections.forEach(function (sec) {
          sec.style.display = '';
          sec.querySelectorAll('.opblock').forEach(function (op) { op.style.display = ''; });
        });
        return;
      }
      var targetField = newFilterMode;
      var tagsWithPending = {};
      if (cachedSpec && cachedSpec.paths) {
        Object.keys(cachedSpec.paths).forEach(function (p) {
          var methods = cachedSpec.paths[p] || {};
          Object.keys(methods).forEach(function (m) {
            var op = methods[m] || {};
            var k = m.toUpperCase() + ' ' + p;
            var st = apiStatuses[k] || {};
            if (op['x-new'] && !st[targetField]) {
              (op.tags || ['System']).forEach(function (t) { tagsWithPending[String(t).trim().toLowerCase()] = true; });
            }
          });
        });
      }
      sections.forEach(function (sec) {
        var tagBtn = sec.querySelector('.opblock-tag');
        var tagName = tagBtn ? (tagBtn.getAttribute('data-tag') || '').trim().toLowerCase() : '';
        if (tagsWithPending[tagName]) {
          sec.style.display = '';
          if (!sec.classList.contains('is-open') && tagBtn) tagBtn.click();
          setTimeout(function () {
            decorateModuleCards();
            sec.querySelectorAll('.opblock').forEach(function (op) {
              var mEl = op.querySelector('.opblock-summary-method');
              var pEl = op.querySelector('.opblock-summary-path');
              var k = (mEl ? mEl.textContent.trim().toUpperCase() : '') + ' ' + (pEl ? (pEl.getAttribute('data-path') || pEl.textContent).trim() : '');
              var st = apiStatuses[k] || {};
              op.style.display = newOpKeys[k] && !st[targetField] ? '' : 'none';
            });
          }, 60);
        } else {
          sec.style.display = 'none';
        }
      });
    }

    if (webFilterBtn) webFilterBtn.addEventListener('click', function () { applyNewFilter('web'); });
    if (appFilterBtn) appFilterBtn.addEventListener('click', function () { applyNewFilter('app'); });

    // Lightweight event-driven decoration (zero MutationObserver loop risk)
    root.addEventListener('click', function () {
      setTimeout(decorateModuleCards, 80);
    });
    setTimeout(decorateModuleCards, 500);
    setTimeout(decorateModuleCards, 1500);

    function runGlobalSearch() {
      var q = (input.value || '').trim().toLowerCase();
      var sections = Array.from(document.querySelectorAll('.opblock-tag-section'));
      if (!sections.length) return;

      if (!q) {
        noResults.style.display = 'none';
        sections.forEach(function (sec) {
          sec.style.display = '';
          var modInput = sec.querySelector('.infliq-module-search-input');
          if (modInput) modInput.value = '';
          var emptyMsg = sec.querySelector('.infliq-module-empty');
          if (emptyMsg) emptyMsg.style.display = 'none';
          sec.querySelectorAll('.opblock').forEach(function (op) { op.style.display = ''; });
        });
        countBadge.textContent = totalApis ? totalApis + ' APIs' : 'Ready';
        return;
      }

      var matchingTags = {};
      var totalMatches = 0;
      if (cachedSpec && cachedSpec.paths) {
        Object.keys(cachedSpec.paths).forEach(function (path) {
          var methods = cachedSpec.paths[path] || {};
          Object.keys(methods).forEach(function (method) {
            var op = methods[method] || {};
            var tags = Array.isArray(op.tags) && op.tags.length ? op.tags : ['System'];
            var hay = (method + ' ' + path + ' ' + (op.summary || '') + ' ' + tags.join(' ')).toLowerCase();
            if (hay.indexOf(q) !== -1) {
              totalMatches++;
              tags.forEach(function (t) { matchingTags[String(t).trim().toLowerCase()] = true; });
            }
          });
        });
      }

      var visibleSections = 0;
      sections.forEach(function (sec) {
        var tagBtn = sec.querySelector('.opblock-tag');
        var tagName = tagBtn ? (tagBtn.getAttribute('data-tag') || tagBtn.textContent || '').trim().toLowerCase() : '';
        var tagMatches = Boolean(matchingTags[tagName]);

        if (tagMatches) {
          sec.style.display = '';
          visibleSections++;
          if (!sec.classList.contains('is-open') && tagBtn) {
            tagBtn.click();
          }
          setTimeout(function () {
            decorateModuleCards();
            sec.querySelectorAll('.opblock').forEach(function (op) {
              var text = (op.textContent || '').toLowerCase();
              op.style.display = text.indexOf(q) !== -1 || tagName.indexOf(q) !== -1 ? '' : 'none';
            });
          }, 50);
        } else {
          sec.style.display = 'none';
        }
      });

      countBadge.textContent = totalMatches + (totalMatches === 1 ? ' match' : ' matches');
      if (totalMatches === 0 || visibleSections === 0) {
        termEl.textContent = '"' + input.value.trim() + '"';
        noResults.style.display = 'block';
      } else {
        noResults.style.display = 'none';
      }
    }

    input.addEventListener('input', runGlobalSearch);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(mountInfliqHeader, 200); });
  } else {
    setTimeout(mountInfliqHeader, 200);
  }
})();
`;
