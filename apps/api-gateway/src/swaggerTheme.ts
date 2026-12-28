export const INFLIQ_SWAGGER_CSS = `
  :root {
    --infliq-primary: #5F03FF;
    --infliq-deep: #13197D;
    --infliq-bg: #F6F7FB;
    --infliq-card: #FFFFFF;
    --infliq-border: #E6E8F0;
    --infliq-text: #14162B;
    --infliq-muted: #667085;
  }

  body {
    margin: 0;
    background: var(--infliq-bg);
    font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    color: var(--infliq-text);
  }

  /* Hide default SmartBear green topbar */
  .swagger-ui .topbar {
    display: none !important;
  }

  /* Sticky INFLIQ Branded Header + Global Search */
  #infliq-docs-header {
    position: sticky;
    top: 0;
    z-index: 1000;
    background: linear-gradient(135deg, #13197D 0%, #5F03FF 100%);
    color: #FFFFFF;
    padding: 14px 24px;
    box-shadow: 0 6px 24px rgba(19, 25, 125, 0.22);
  }
  .infliq-header-inner {
    max-width: 1200px;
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
  .infliq-logo-badge {
    width: 38px;
    height: 38px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.16);
    border: 1px solid rgba(255, 255, 255, 0.28);
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 800;
    font-size: 18px;
    letter-spacing: -0.5px;
    color: #FFFFFF;
  }
  .infliq-brand-title {
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 0.4px;
    line-height: 1.15;
  }
  .infliq-brand-sub {
    font-size: 12px;
    opacity: 0.85;
  }

  .infliq-search-wrap {
    flex: 1;
    min-width: 260px;
    max-width: 520px;
    position: relative;
    display: flex;
    align-items: center;
  }
  #infliq-api-search {
    width: 100%;
    height: 42px;
    padding: 0 110px 0 40px;
    border-radius: 12px;
    border: 1px solid rgba(255, 255, 255, 0.28);
    background: rgba(255, 255, 255, 0.96);
    color: #14162B;
    font-size: 14px;
    font-weight: 500;
    outline: none;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.12);
    transition: box-shadow 0.15s ease, border-color 0.15s ease;
  }
  #infliq-api-search:focus {
    border-color: #FFFFFF;
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.35);
  }
  #infliq-api-search::placeholder {
    color: #667085;
  }
  .infliq-search-icon {
    position: absolute;
    left: 13px;
    color: #5F03FF;
    font-size: 15px;
    pointer-events: none;
  }
  #infliq-search-count {
    position: absolute;
    right: 10px;
    font-size: 11.5px;
    font-weight: 700;
    color: #5F03FF;
    background: #EFE9FF;
    padding: 4px 10px;
    border-radius: 999px;
    pointer-events: none;
  }
  #infliq-no-results {
    display: none;
    max-width: 1200px;
    margin: 24px auto 0;
    padding: 28px 24px;
    border-radius: 16px;
    background: #FFFFFF;
    border: 1px dashed #C7B2FF;
    text-align: center;
    color: #475467;
    font-size: 15px;
  }
  #infliq-no-results strong {
    color: #5F03FF;
  }

  /* Clean Main Container */
  .swagger-ui .wrapper {
    max-width: 1200px;
    padding: 0 24px;
  }
  .swagger-ui .info {
    margin: 24px 0 18px;
  }
  .swagger-ui .info .title {
    font-size: 26px;
    font-weight: 800;
    color: var(--infliq-text);
  }
  .swagger-ui .info .title small {
    background: #EFE9FF !important;
    color: #5F03FF !important;
    border-radius: 999px;
    padding: 2px 10px;
    font-weight: 700;
  }
  .swagger-ui .info .title small.version-stamp {
    background: #13197D !important;
    color: #FFFFFF !important;
  }
  .swagger-ui .scheme-container {
    background: var(--infliq-card);
    border: 1px solid var(--infliq-border);
    border-radius: 14px;
    box-shadow: 0 2px 8px rgba(16, 24, 40, 0.04);
    padding: 14px 20px;
    margin: 0 auto 20px;
    max-width: 1152px;
  }

  /* Module Cards (Clean Collapsed Accordion) */
  .swagger-ui .opblock-tag-section {
    background: var(--infliq-card);
    border: 1px solid var(--infliq-border);
    border-radius: 16px;
    margin-bottom: 12px;
    padding: 4px 16px;
    box-shadow: 0 2px 6px rgba(16, 24, 40, 0.03);
    transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .swagger-ui .opblock-tag-section:hover {
    border-color: #C7B2FF;
    box-shadow: 0 4px 14px rgba(95, 3, 255, 0.07);
  }
  .swagger-ui .opblock-tag {
    border-bottom: none !important;
    padding: 12px 4px !important;
    margin: 0 !important;
    font-size: 17px !important;
    font-weight: 700 !important;
    color: var(--infliq-text) !important;
  }
  .swagger-ui .opblock-tag:hover {
    background: transparent !important;
  }
  .swagger-ui .opblock-tag small {
    font-size: 13px !important;
    color: var(--infliq-muted) !important;
    font-weight: 500 !important;
  }

  /* Endpoint Rows Inside Expanded Module */
  .swagger-ui .opblock {
    border-radius: 12px !important;
    margin: 0 0 10px !important;
    box-shadow: none !important;
  }
  .swagger-ui .opblock .opblock-summary {
    padding: 8px 12px !important;
  }
  .swagger-ui .opblock .opblock-summary-method {
    border-radius: 8px !important;
    min-width: 72px !important;
    font-weight: 700 !important;
  }
  .swagger-ui .btn.authorize {
    border-color: #5F03FF !important;
    color: #5F03FF !important;
    border-radius: 10px !important;
    font-weight: 700 !important;
  }
  .swagger-ui .btn.authorize svg {
    fill: #5F03FF !important;
  }
  .swagger-ui .btn.execute {
    background-color: #5F03FF !important;
    border-color: #5F03FF !important;
    border-radius: 10px !important;
  }
  .swagger-ui select {
    border-radius: 10px !important;
    border-color: var(--infliq-border) !important;
  }
`;

export const INFLIQ_SWAGGER_JS = `
(function () {
  function mountInfliqHeader() {
    if (document.getElementById('infliq-docs-header')) return;
    var root = document.getElementById('swagger-ui');
    if (!root) return;

    var header = document.createElement('div');
    header.id = 'infliq-docs-header';
    header.innerHTML =
      '<div class="infliq-header-inner">' +
        '<div class="infliq-brand">' +
          '<div class="infliq-logo-badge">IQ</div>' +
          '<div>' +
            '<div class="infliq-brand-title">INFLIQ API Docs</div>' +
            '<div class="infliq-brand-sub">Click any module to expand &bull; Live Production Gateway</div>' +
          '</div>' +
        '</div>' +
        '<div class="infliq-search-wrap">' +
          '<span class="infliq-search-icon">&#128269;</span>' +
          '<input id="infliq-api-search" type="search" placeholder="Search any API (e.g. login, story, viewers, upload, notifications)..." autocomplete="off" />' +
          '<span id="infliq-search-count">Loading...</span>' +
        '</div>' +
      '</div>';

    var noResults = document.createElement('div');
    noResults.id = 'infliq-no-results';
    noResults.innerHTML = 'No API found matching <strong id="infliq-search-term"></strong> &mdash; not implemented yet (ready to build later).';

    document.body.insertBefore(header, document.body.firstChild);
    root.parentNode.insertBefore(noResults, root.nextSibling);

    var input = document.getElementById('infliq-api-search');
    var countBadge = document.getElementById('infliq-search-count');
    var termEl = document.getElementById('infliq-search-term');

    var cachedSpec = null;
    fetch('/docs/openapi.json')
      .then(function (r) { return r.json(); })
      .then(function (spec) {
        cachedSpec = spec;
        var total = 0;
        Object.keys(spec.paths || {}).forEach(function (p) {
          total += Object.keys(spec.paths[p] || {}).length;
        });
        countBadge.textContent = total + ' APIs';
      })
      .catch(function () {
        countBadge.textContent = 'Ready';
      });

    function runSearch() {
      var q = (input.value || '').trim().toLowerCase();
      var sections = Array.from(document.querySelectorAll('.opblock-tag-section'));
      if (!sections.length) return;

      if (!q) {
        noResults.style.display = 'none';
        sections.forEach(function (sec) {
          sec.style.display = '';
          sec.querySelectorAll('.opblock').forEach(function (op) { op.style.display = ''; });
        });
        if (cachedSpec) {
          var total = 0;
          Object.keys(cachedSpec.paths || {}).forEach(function (p) {
            total += Object.keys(cachedSpec.paths[p] || {}).length;
          });
          countBadge.textContent = total + ' APIs';
        }
        return;
      }

      // Use OpenAPI spec to know which modules match even when collapsed!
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
              tags.forEach(function (t) { matchingTags[t.toLowerCase()] = true; });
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
          // Auto-expand collapsed module so matching endpoints are immediately visible
          var isOpen = sec.classList.contains('is-open');
          if (!isOpen && tagBtn) {
            tagBtn.click();
          }
          // Filter individual operations inside the expanded module
          setTimeout(function () {
            sec.querySelectorAll('.opblock').forEach(function (op) {
              var text = (op.textContent || '').toLowerCase();
              op.style.display = text.indexOf(q) !== -1 || tagName.indexOf(q) !== -1 ? '' : 'none';
            });
          }, 40);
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

    input.addEventListener('input', runSearch);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(mountInfliqHeader, 200); });
  } else {
    setTimeout(mountInfliqHeader, 200);
  }
})();
`;
