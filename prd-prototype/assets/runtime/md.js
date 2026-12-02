/* Markdown 渲染：Marked 解析 + DOMPurify 白名单 + 可选 Mermaid。所有需求文字都经过这里。 */
(function () {
  'use strict';
  var W = window.W;
  var SAFE_URI = /^(?:(?:https?|mailto|tel):|data:image\/(?:png|gif|jpe?g|webp);base64,|#|[^:]*$)/i;
  var OPT = {
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'link', 'meta', 'base', 'input', 'button', 'textarea', 'select'],
    FORBID_ATTR: ['style', 'srcset'],
    ALLOWED_URI_REGEXP: SAFE_URI
  };
  var BADGE = [
    [/\[待确认\]/g, '<span class="bdg pending">待确认</span>'],
    [/\[(?:AI\s*假设|AI)\]/g, '<span class="bdg assumed">AI 假设</span>']
  ];
  function badges(s) {
    BADGE.forEach(function (b) { s = s.replace(b[0], b[1]); });
    return s;
  }
  var hooked = false, svgMode = false;
  /* 所有经过清洗的内容共用一组钩子（需求文字和 Mermaid 生成的 SVG 都走 DOMPurify） */
  function hook() {
    if (hooked || !window.DOMPurify) return;
    window.DOMPurify.addHook('afterSanitizeAttributes', function (node) {
      /* 交付文件必须离线可用：图片只接受内嵌的 data URI */
      if (node.tagName === 'IMG' && !/^data:image\//i.test(node.getAttribute('src') || '')) {
        node.removeAttribute('src');
        node.setAttribute('alt', '（图片未内嵌，已忽略）');
      }
      /* 外链统一在新窗口打开 */
      if (node.tagName === 'A' && /^https?:/i.test(node.getAttribute('href') || '')) {
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer');
      }
      /* 需求文字里的 id 只放行文档锚点（d- 开头），避免抢占外壳节点（#right、#stage 等）。
         Mermaid 的 SVG 自带 id（样式选择器、箭头标记要用），不在此限 */
      if (!svgMode && node.hasAttribute && node.hasAttribute('id') && !/^d-/.test(node.getAttribute('id'))) node.removeAttribute('id');
    });
    hooked = true;
  }
  function clean(html) {
    if (!window.DOMPurify) return String(html).replace(/[<>]/g, '');
    hook();
    return window.DOMPurify.sanitize(html, OPT);
  }
  function parse(s, inline) {
    s = badges(String(s == null ? '' : s));
    if (!window.marked) return W.h.esc(s);
    return inline ? window.marked.parseInline(s, { gfm: true, breaks: true }) : window.marked.parse(s, { gfm: true, breaks: true });
  }
  var mid = 0, inited = false;
  /* 标签用 SVG 文字（htmlLabels: false）：默认的 HTML 标签放在 foreignObject 里，会被下面的清洗去掉，方框里就没有字了。
     handDrawnSeed 固定随机种子：胶囊等形状的路径点每次一样，同一份源两次构建得到相同的 SVG */
  function init() {
    if (inited) return;
    window.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', fontFamily: 'inherit', htmlLabels: false, flowchart: { htmlLabels: false }, handDrawnSeed: 1 });
    inited = true;
  }
  function svgClean(svg) {
    if (!window.DOMPurify) return '';
    hook();
    svgMode = true;
    try { return window.DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['script', 'foreignObject'] }); }
    finally { svgMode = false; }
  }
  function mermaidIn(root) {
    var blocks = root.querySelectorAll('pre > code.language-mermaid');
    if (!blocks.length) return;
    if (!window.mermaid) {
      blocks.forEach(function (c) { c.parentNode.insertAdjacentHTML('beforebegin', '<p class="doc-empty">（流程图需要 Mermaid，构建时未内嵌）</p>'); });
      return;
    }
    init();
    blocks.forEach(function (c) {
      var host = c.parentNode, code = c.textContent, id = 'mmd-' + (++mid);
      var box = document.createElement('div');
      box.className = 'mermaid';
      host.replaceWith(box);
      window.mermaid.render(id, code).then(function (r) {
        box.innerHTML = svgClean(r.svg);
      }).catch(function (e) {
        box.innerHTML = '<p class="doc-empty">流程图语法错误：' + W.h.esc(e && e.message || e) + '</p>';
      });
    });
  }
  W.md = {
    inline: function (s) { return clean(parse(s, true)); },
    block: function (s) { return clean(parse(s, false)); },
    into: function (el, s) {
      el.innerHTML = clean(parse(s, false));
      mermaidIn(el);
    },
    clean: clean,
    /* 纯文本（用于 Markdown 导出时去掉徽标 HTML） */
    plainBadges: function (s) {
      return String(s == null ? '' : s).replace(/\[待确认\]/g, '【待确认】').replace(/\[(?:AI\s*假设|AI)\]/g, '【AI 假设】');
    }
  };
})();
