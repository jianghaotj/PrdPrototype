/* 下载图片：把画板里当前画面（选定的页面状态、数据场景、角色）导出成 PNG。
   做法：克隆画板 DOM，内联页面样式，放进 SVG 的 foreignObject，用 data: 地址加载成图片再画到 Canvas。
   不用 Blob 地址，避免污染 Canvas；不引入第三方库，交付文件仍然离线可用。
   只导出屏幕内容（#scr 里面），不含设备外框。 */
(function () {
  'use strict';
  var W = window.W;
  var XHTML = 'http://www.w3.org/1999/xhtml', SVGNS = 'http://www.w3.org/2000/svg';
  var MAX_SIDE = 16384;
  /* XML 不允许的控制字符和孤立的代理项，留着会让整张 SVG 解析失败 */
  var BAD_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/g;
  function stripBad(s) {
    return s.replace(BAD_XML, function (m) { return m.length > 1 ? m.charAt(0) : ''; });
  }
  function $(s, r) { return (r || document).querySelector(s); }
  function all(el, sel) { return Array.prototype.slice.call(el.querySelectorAll(sel)); }

  /* 把原节点上的“运行时状态”写到克隆节点上：输入框的值、勾选、下拉选中、滚动偏移、canvas 内容。
     两棵树结构相同，按同样的顺序一一对应。 */
  function syncState(src, dst) {
    var a = [src].concat(all(src, '*')), b = [dst].concat(all(dst, '*'));
    var notes = [], canv = [];
    /* 第一遍：同步值、选中态和滚动偏移。先不动 DOM 结构，两棵树的下标保持一一对应 */
    for (var i = 0; i < a.length && i < b.length; i++) {
      var o = a[i], c = b[i], tag = o.tagName;
      if (tag === 'INPUT') {
        var t = (o.type || '').toLowerCase();
        if (t === 'checkbox' || t === 'radio') { if (o.checked) c.setAttribute('checked', 'checked'); else c.removeAttribute('checked'); }
        else if (t !== 'file') c.setAttribute('value', o.value);
      } else if (tag === 'TEXTAREA') {
        c.textContent = o.value;
      } else if (tag === 'SELECT') {
        var os = o.options, cs = c.options;
        for (var k = 0; k < os.length && k < cs.length; k++) { if (os[k].selected) cs[k].setAttribute('selected', 'selected'); else cs[k].removeAttribute('selected'); }
      } else if (tag === 'CANVAS') {
        canv.push([o, c]);
      }
      /* 滚动容器：克隆没有滚动位置，把偏移用 translate 加到直接子元素上（不改版式，父级的 overflow 照常裁切） */
      if ((o.scrollTop || o.scrollLeft) && o !== src.ownerDocument.documentElement) {
        Array.prototype.forEach.call(c.children, function (kid) { kid.style.translate = (-o.scrollLeft) + 'px ' + (-o.scrollTop) + 'px'; });
      }
    }
    /* 第二遍：<canvas> 换成图片。放在最后，canvas 里的后备子节点不会让前面的下标错位 */
    canv.forEach(function (pair) {
      var o = pair[0], c = pair[1];
      try {
        var img = c.ownerDocument.createElement('img');
        img.setAttribute('src', o.toDataURL('image/png'));
        img.setAttribute('width', o.width);
        img.setAttribute('height', o.height);
        if (c.getAttribute('class')) img.setAttribute('class', c.getAttribute('class'));
        var disp = getComputedStyle(o).display;
        img.setAttribute('style', (c.getAttribute('style') || '') + ';display:' + (disp === 'inline' ? 'inline-block' : disp));
        c.parentNode.replaceChild(img, c);
      } catch (e) { notes.push('有 canvas 画面没能导出（已跳过）'); }
    });
    return notes;
  }

  /* 页面里所有 <style> 的文字（线框样式、查看器样式、项目 theme.css） */
  function pageCss() {
    return all(document, 'style').map(function (s) { return s.textContent; }).join('\n');
  }
  /* 托管原型的样式：逐个样式表读规则；跨域读不了的跳过并记下来 */
  function frameCss(doc) {
    var out = [], skipped = 0;
    Array.prototype.forEach.call(doc.styleSheets, function (ss) {
      try {
        var rules = ss.cssRules, txt = [];
        for (var i = 0; i < rules.length; i++) txt.push(rules[i].cssText);
        out.push(txt.join('\n'));
      } catch (e) { skipped++; }
    });
    return { css: out.join('\n'), skipped: skipped };
  }
  /* 查看器里圆点相关的样式规则（托管导出时圆点要带着自己的样式） */
  function dotCss() {
    var out = [];
    Array.prototype.forEach.call(document.styleSheets, function (ss) {
      var rules;
      try { rules = ss.cssRules; } catch (e) { return; }
      for (var i = 0; i < rules.length; i++) {
        var r = rules[i];
        if (r.selectorText && /(^|[\s,])(#dots|\.fdot|\.xbox)/.test(r.selectorText) && !/no-dots/.test(r.selectorText)) out.push(r.cssText);
      }
    });
    return ':root{' + rootVars() + '}\n' + out.join('\n');
  }
  function rootVars() {
    var cs = getComputedStyle(document.documentElement), s = '';
    ['--v-acc', '--v-accw', '--v-amb', '--v-ok', '--v-ink', '--v-ink2', '--v-ink3', '--v-line'].forEach(function (k) { var v = cs.getPropertyValue(k); if (v) s += k + ':' + v.trim() + ';'; });
    return s;
  }

  function prepDots(root, noDots) {
    var dots = root.querySelector('#dots');
    if (!dots) return;
    if (noDots) { dots.remove(); return; }
    /* 圆点在画板里按画板缩放的倒数放大缩小，导出是原始尺寸，内联缩放要清掉 */
    all(dots, '.fdot,.xbox i').forEach(function (d) { d.style.transform = ''; });
    all(dots, '.fbox').forEach(function (x) { x.remove(); });
  }

  /* 取要导出的画面：返回 { w, h, markup（XHTML 字符串）, notes } */
  function capture() {
    var scr = $('#scr');
    if (!scr) throw new Error('当前不是页面画板（需求文档和流程列表没有画面可导）');
    var w = scr.offsetWidth, h = scr.offsetHeight;
    if (!w || !h) throw new Error('画板尺寸为 0，请等页面显示出来再导出');
    var noDots = document.body.classList.contains('no-dots');
    var hot = document.body.classList.contains('hot');
    var frame = $('#hostf');
    var notes = [], css, root, svgInner;
    var ser = new XMLSerializer();
    if (!frame) {
      var clone = scr.cloneNode(true);
      notes = syncState(scr, clone);
      clone.id = '';
      clone.setAttribute('style', 'position:relative;overflow:hidden;border-radius:0;width:' + w + 'px;height:' + h + 'px;background:#fff');
      var ab = clone.querySelector('#ab');
      if (ab) ab.classList.remove('flash');
      prepDots(clone, noDots);
      css = pageCss();
      var wrap = document.createElementNS(XHTML, 'div');
      wrap.setAttribute('xmlns', XHTML);
      if (hot) wrap.setAttribute('class', 'hot');
      wrap.setAttribute('style', 'width:' + w + 'px;height:' + h + 'px;overflow:hidden;background:#fff');
      var st = document.createElementNS(XHTML, 'style');
      st.textContent = css;
      wrap.appendChild(st);
      wrap.appendChild(clone);
      svgInner = ser.serializeToString(wrap);
    } else {
      var doc;
      try { doc = frame.contentDocument; } catch (e) { doc = null; }
      if (!doc || !doc.documentElement) throw new Error('托管原型读不到（跨域或没加载完）。请改用 node scripts/snap.mjs <原型.html> --view "#/p/页面/状态" 截图');
      var fc = frameCss(doc);
      if (fc.skipped) notes.push(fc.skipped + ' 个外链样式表读不到，已跳过，画面可能和屏幕上略有不同');
      root = doc.documentElement.cloneNode(true);
      notes = notes.concat(syncState(doc.documentElement, root));
      all(root, 'script,link[rel~=stylesheet],noscript').forEach(function (x) { x.remove(); });
      var head = root.querySelector('head');
      if (!head) { head = doc.createElementNS(XHTML, 'head'); root.insertBefore(head, root.firstChild); }
      all(head, 'style').forEach(function (x) { x.remove(); });
      var hs = doc.createElementNS(XHTML, 'style');
      hs.textContent = fc.css;
      head.appendChild(hs);
      var body = root.querySelector('body');
      var sx = (frame.contentWindow && frame.contentWindow.scrollX) || 0, sy = (frame.contentWindow && frame.contentWindow.scrollY) || 0;
      if (body && (sx || sy)) Array.prototype.forEach.call(body.children, function (k) { k.style.translate = (-sx) + 'px ' + (-sy) + 'px'; });
      root.setAttribute('xmlns', XHTML);
      /* 托管原型常用 rem：根元素的字号来自原页面的计算值，克隆后样式表里的 html{font-size} 可能被媒体查询等丢掉，这里写成内联保真 */
      var rootFs = '';
      try { rootFs = frame.contentWindow.getComputedStyle(doc.documentElement).fontSize; } catch (e) {}
      root.setAttribute('style', (root.getAttribute('style') || '') + (rootFs ? ';font-size:' + rootFs : '') + ';width:' + w + 'px;height:' + h + 'px;overflow:hidden;background:#fff');
      if (!noDots) {
        var dots = $('#dots').cloneNode(true);
        dots.setAttribute('style', 'position:fixed;left:0;top:0;width:' + w + 'px;height:' + h + 'px;pointer-events:none;z-index:2147483000');
        all(dots, '.fdot,.xbox i').forEach(function (d) { d.style.transform = ''; });
        all(dots, '.fbox').forEach(function (x) { x.remove(); });
        var ds = doc.createElementNS(XHTML, 'style');
        ds.textContent = dotCss();
        (body || root).appendChild(ds);
        (body || root).appendChild(dots);
      }
      svgInner = ser.serializeToString(root);
    }
    return { w: w, h: h, markup: stripBad(svgInner), notes: notes };
  }

  function toImage(url) {
    return new Promise(function (res, rej) {
      var img = new Image();
      img.onload = function () { res(img); };
      img.onerror = function () { rej(new Error('画面转换失败（浏览器没能加载生成的图片）')); };
      img.src = url;
    });
  }

  /* 生成 PNG：返回 Promise<{ blob, w, h, scale, notes }>。2 倍像素、白底；任何一边超过 16384 像素时自动降低倍率 */
  function pngRaw() {
    var cap;
    try { cap = capture(); } catch (e) { return Promise.reject(e); }
    var scale = Math.min(2, MAX_SIDE / Math.max(cap.w, cap.h));
    var cw = Math.max(1, Math.floor(cap.w * scale)), ch = Math.max(1, Math.floor(cap.h * scale));
    var svg = '<svg xmlns="' + SVGNS + '" width="' + cap.w + '" height="' + cap.h + '" viewBox="0 0 ' + cap.w + ' ' + cap.h + '"><foreignObject x="0" y="0" width="100%" height="100%">' + cap.markup + '</foreignObject></svg>';
    var url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    var SEC = '浏览器不允许导出这个画面（画布被判定为跨域，Safari 常见）。请改用 Chrome / Edge 打开，或用 node scripts/snap.mjs <原型.html> --view "#/p/页面/状态" 截图';
    return toImage(url).then(function (img) {
      var cv = document.createElement('canvas');
      cv.width = cw; cv.height = ch;
      var ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cw, ch);
      try { ctx.drawImage(img, 0, 0, cw, ch); } catch (e) { throw new Error(e && e.name === 'SecurityError' ? SEC : '导出失败：' + (e && e.message || e)); }
      return new Promise(function (res, rej) {
        try {
          cv.toBlob(function (blob) {
            if (!blob) rej(new Error('导出失败（画布太大或被浏览器限制）。可改用 node scripts/snap.mjs <原型.html> --view "#/p/页面/状态" 截图'));
            else res({ blob: blob, w: cw, h: ch, scale: scale, notes: cap.notes });
          }, 'image/png');
        } catch (e) {
          /* 部分浏览器（如 Safari）会把含 foreignObject 的图片视为跨域，画布被污染，toBlob 抛 SecurityError */
          rej(new Error(e && e.name === 'SecurityError' ? SEC : '导出失败：' + (e && e.message || e)));
        }
      });
    });
  }

  /* 托管模式下任何导出失败，都在提示里附上命令行的替代做法（页面里读不到的内容，无头浏览器截图可以） */
  var HOSTED_HINT = '托管原型可改用 node scripts/snap.mjs <原型.html> --view "#/p/页面/状态" 截图';
  function png() {
    return pngRaw().catch(function (e) {
      var msg = String(e && e.message || e);
      if ($('#hostf') && msg.indexOf('snap.mjs') < 0) msg += '。' + HOSTED_HINT;
      throw new Error(msg);
    });
  }

  /* 文件名：<产品名>-<页面ID>-<页面标题>-<状态名>[-<数据场景>][-<角色>]-<版本>.png */
  function fileName() {
    var i = W.shotInfo ? W.shotInfo() : {};
    var parts = [W.P.name || '原型', i.page ? i.page.id : '', i.page ? i.page.title : '', i.stateLabel || (i.state || '')];
    if (i.preset) parts.push(i.preset);
    if (i.role) parts.push(i.role);
    parts.push(W.doc.cur());
    return parts.filter(function (x) { return x !== '' && x != null; }).map(function (x) {
      return String(x).replace(/[\\\/:*?"<>|\u0000-\u001F]/g, '_').replace(/\s+/g, ' ').trim();
    }).join('-').replace(/^\.+/, '_').slice(0, 180) + '.png';
  }

  function download() {
    var name = fileName();
    return png().then(function (r) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(r.blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      var info = { name: name, size: r.blob.size, w: r.w, h: r.h, scale: r.scale, notes: r.notes };
      W.shot.last = info;
      return info;
    });
  }

  W.shot = { png: png, download: download, fileName: fileName, last: null };
})();
