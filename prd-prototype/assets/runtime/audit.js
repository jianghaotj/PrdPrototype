/* 构建检查：需求完整性 + 原型与需求双向对账。构建脚本在无头浏览器中调用 W.runAudit()。 */
(function () {
  'use strict';
  var W = window.W, h = W.h, D = W.doc;
  /* 会改变业务数据的操作：按钮或链接文字含这些词时，所属功能点必须写 errors。
     以“进入、查看、去、前往、返回、打开”开头的是导航，不算。完整词表见 references/audit-codes.md */
  var SUBMIT = /提交|保存|确认|确定|发布|创建|删除|移除|撤回|撤销|作废|停用|启用|支付|付款|发送|导入|上传|通过|驳回|拒绝|下单|购买|解绑|注销|转交|归档|补签|签到|结束|取消订单|退款|申请|预约|续借|借出|归还|报名|领取|兑换/;
  var NAV_PREFIX = /^(?:进入|查看|去|前往|返回|打开|了解|预览)/;
  W.SUBMIT_WORDS = SUBMIT.source;
  var CONTROL = 'input,select,textarea,[data-ctl],[contenteditable=""],[contenteditable="true"]';
  /* 原生页面的可交互元素：组件属性 + 与托管模式相同的通用识别（onclick、role、summary、可编辑等），避免自定义控件漏扫 */
  var NATIVE_INTERACTIVE = '[data-go],[data-act],button,a,input,select,textarea,[data-ctl],' + W.host.INTERACTIVE;

  function label(el) {
    var t = (el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || '').trim();
    var tx = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
      var f = el.closest('.fld');
      var lb = f && f.querySelector('.lbl');
      t = t || (lb ? lb.textContent.trim() : '') || el.name || el.id || '';
      return (el.tagName === 'SELECT' ? '下拉框' : '输入框') + (t ? '「' + t.slice(0, 20) + '」' : '');
    }
    var kind = el.tagName === 'BUTTON' || /\bbtn\b/.test(el.className) ? '按钮' : el.tagName === 'A' ? '链接' : '可点击元素';
    var s = tx || t;
    if (!s) {
      var cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
      s = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (cls ? '.' + cls : '');
    }
    return kind + '「' + s.slice(0, 24) + (s.length > 24 ? '…' : '') + '」';
  }
  var NAV_CTX = 'nav,[role=navigation],[role=tablist],.nav,.m-tab,.sidenav,.sidebar,.tabs,.crumb,.breadcrumb,.menu-pop,.pager,.pagination';
  function isSubmitLike(el) {
    if (el.hasAttribute('data-op')) return el.getAttribute('data-op') === 'submit';
    /* 导航区域里的菜单项、不可点的按钮、只是打开确认弹层的按钮，都不算改变数据的操作 */
    if (el.closest(NAV_CTX)) return false;
    if (el.disabled || el.hasAttribute('disabled') || /\bdis\b/.test(typeof el.className === 'string' ? el.className : '')) return false;
    var go = el.getAttribute('data-go');
    if (go && W.pages[go]) {
      var tp = W.pages[go], tst = el.getAttribute('data-st') || (tp.states[0] && tp.states[0].id);
      var so = tp.states.find(function (x) { return x.id === tst; });
      if (so && so.layer) return false;
    }
    var cls = typeof el.className === 'string' ? el.className : '';
    if (!(el.tagName === 'BUTTON' || el.tagName === 'A' || /\bbtn\b/.test(cls) || el.getAttribute('role') === 'button' || (el.tagName === 'INPUT' && /submit|button/i.test(el.type)))) return false;
    var t = (el.textContent || el.value || '').replace(/\s+/g, '').trim();
    return t.length > 0 && t.length <= 10 && SUBMIT.test(t) && !NAV_PREFIX.test(t);
  }
  /* 内置返回、关闭按钮属于通用外壳，不算功能；只认组件生成的纯图标按钮 */
  function isChrome(el) {
    var c = el.getAttribute('data-chrome') || (el.closest('[data-chrome="crumb"]') ? 'crumb' : '');
    if (c === 'crumb') return true;
    return (c === 'back' || c === 'close') && !(el.textContent || '').trim();
  }
  function fieldKeys(f) { return (f.fields || []).map(function (x) { return x.key; }).filter(Boolean); }

  /* ---------- 模糊表述检测（完整需求模式） ----------
     只认“纯模糊词 + 没有任何具体锚点”：写了引号文案、数字、比较符、路由、枚举值或明确的状态变化，就不算模糊。
     “显示、出现、弹窗、提示”不算锚点：它们只说了有反应，没说反应是什么。 */
  var VAGUE_WORDS = /合理|适当|恰当|合适|妥善|正常|正确|有效|及时|尽快|尽量|尽可能|友好|良好|必要时|酌情|视情况|根据需要|较快|流畅|美观/;
  /* 业务里的专有复合词，含“正确、有效、正常、合理”但不是模糊说法 */
  var VAGUE_SAFE = /正确答案|正确率|正确数|正确题|正确选项|有效期|有效时长|有效时间|有效天数|有效证件|有效身份|有效账号|有效订单|有效记录|有效作答|有效分|正常状态|正常营业|正常价|合理性校验/g;
  var LITERAL = /“[^”]*”|"[^"]*"|「[^」]*」|『[^』]*』|‘[^’]*’|《[^》]*》|`[^`]*`/g;
  var ANCHOR_QUOTE = /“[^”]+”|"[^"]+"|「[^」]+」|『[^』]+』|‘[^’]+’|《[^》]+》|`[^`]+`/;
  var ANCHOR_NUM = /\d|(?:[二两三四五六七八九十百千万]|[一二两三四五六七八九十百千万]{2,})\s*(?:个|天|秒|分钟|小时|次|条|位|项|页|级|行|字|倍)/;
  var ANCHOR_CMP = /[≥≤><=]|大于|小于|不超过|不少于|至少|至多|不低于|不高于|以内|以上|以下|超过|不足/;
  var ANCHOR_ROUTE = /#\/[\w\/-]+|\b[A-Z]{1,3}\d{2,}\b|(?:^|\s)\/[a-z][\w\/-]+|https?:\/\//;
  var ANCHOR_STATE = /启用|禁用|不可点|置灰|勾选|选中|升序|倒序|降序|\btrue\b|\bfalse\b/i;
  function isMarkedPending(x) { return D.status(x) === 'pending'; }
  /* 返回命中的模糊词；有具体锚点或没有模糊词时返回 null。enums：当前可用的枚举值（字段 options） */
  function vagueHit(text, enums) {
    if (typeof text !== 'string' || !text.trim()) return null;
    var t = text.replace(/\[(?:待确认|AI\s*假设|AI)\]/g, '');
    var bare = t.replace(LITERAL, '').replace(VAGUE_SAFE, '');
    var m = VAGUE_WORDS.exec(bare);
    if (!m) return null;
    if (ANCHOR_QUOTE.test(t) || ANCHOR_NUM.test(t) || ANCHOR_CMP.test(t) || ANCHOR_ROUTE.test(t) || ANCHOR_STATE.test(t)) return null;
    if ((enums || []).some(function (v) { v = String(v); return v.length >= 2 && t.indexOf(v) >= 0; })) return null;
    return m[0];
  }
  function enumsOf(opts) { return Array.isArray(opts) ? opts : typeof opts === 'string' ? opts.split(/[、,，/|]/).map(function (x) { return x.trim(); }) : []; }
  /* “进行态”词：长链路状态，需要有失败、中断、重试一类的出路 */
  var PROGRESS = /(?:提交|上传|下载|加载|处理|支付|导入|导出|生成|同步|发送|执行|识别|转码|解析|排队|计算|校验|保存|创建|传输|批改|打包|转换)中(?![心文台间途])|进行中/;
  var RECOVER = /失败|超时|重试|取消|中断|断网|异常|恢复|回滚|撤销|终止|出错|错误|网络|重新/;

  W.runAudit = async function (opts) {
    opts = opts || {};
    var R = { errors: [], warns: [], fnStates: {}, links: {}, behave: {}, interactive: 0, covered: 0, renders: 0, ignored: 0, dialogs: [] };
    var uniq = {}, unreg = {}, unregOrder = [];
    /* 交互元素按“页面 + 元素文字 + 归属”去重计数，避免同一按钮在多个状态、多个数据场景下重复计 */
    function countEl(p, el, fnId) {
      var k = p.id + '|' + label(el) + '|' + (fnId || '');
      if (!uniq[k]) { uniq[k] = 1; R.interactive++; if (fnId) R.covered++; }
    }
    function unregistered(p, s, el, preset, hint) {
      var k = p.id + '|' + label(el);
      if (!unreg[k]) { unreg[k] = { p: p, label: label(el), states: [], presets: [], hint: hint }; unregOrder.push(k); }
      var u = unreg[k];
      if (u.states.indexOf(s.label) < 0) u.states.push(s.label);
      if (preset && u.presets.indexOf(preset) < 0) u.presets.push(preset);
    }
    var seenErr = {};
    function E(code, msg, where) { var k = code + msg; if (seenErr[k]) return; seenErr[k] = 1; R.errors.push({ code: code, msg: msg, where: where || '' }); }
    function Wn(code, msg, where) { var k = 'w' + code + msg; if (seenErr[k]) return; seenErr[k] = 1; R.warns.push({ code: code, msg: msg, where: where || '' }); }
    var P = W.P;
    var PROTO = !!(P && P.stage === 'prototype');
    /* 原型阶段：没写需求说明只提醒（soft: true）；其他情况等同 E */
    function M(code, msg, where) {
      if (!PROTO) return E(code, msg, where);
      var k = 'w' + code + msg; if (seenErr[k]) return; seenErr[k] = 1;
      R.warns.push({ code: code, msg: msg, where: where || '', soft: true });
    }
    W.errors.forEach(function (m) { E('BOOT', m); });
    if (!P) { E('BOOT', '缺少 W.product(...)'); return finish(R); }

    /* ---------- 一、需求完整性（静态） ---------- */
    if (!P.name) E('PRODUCT', 'product.name 未填写产品名称');
    if (!P.id) E('PRODUCT', 'product.id 未填写（用于本地存储，建议英文短名）');
    if (P.stage != null && P.stage !== 'prototype') E('PRODUCT', 'product.stage 只能写 "prototype"（原型阶段），完整需求阶段不要写这个字段');
    if (!P.background || String(P.background).length < 20) M('PRODUCT', 'product.background 业务背景缺失或过短（至少说明谁、在什么场景、要解决什么问题）');
    if (!P.scope || !Array.isArray(P.scope.out)) M('PRODUCT', 'product.scope.out 未声明“本期不做”的内容；没有边界会导致原型自由发挥');
    else if (!P.scope.out.length) Wn('SCOPE', '“本期不做”为空，请确认是否真的没有排除项');
    if (!P.roles || !P.roles.length) M('PRODUCT', 'product.roles 未声明角色');
    if (!P.ends || !P.ends.length) E('PRODUCT', 'product.ends 未声明任何端');
    var rels = (P.releases || []).map(function (r) { return r.id; });
    if (!rels.length) E('PRODUCT', 'product.releases 至少需要一个版本，例如 [{ id: "V1.0", date: "2026-11-03", summary: "首版" }]');
    function checkChanges(x, where) {
      (x && x.changes || []).forEach(function (c) {
        if (rels.indexOf(c.ver) < 0) E('RELEASE', where + '：changes 引用了未登记的版本「' + c.ver + '」');
        if (['added', 'modified', 'removed'].indexOf(c.type) < 0) E('RELEASE', where + '：changes.type 只能是 added / modified / removed');
        if (c.type !== 'added' && !c.note) E('RELEASE', where + '：' + c.ver + ' 的修改或移除需要写 note 说明原因');
      });
    }
    D.items(P.rules).forEach(function (r, i) { checkChanges(r, '全局规则 ' + (i + 1)); });
    if (!PROTO) vagueRules(P.rules, '全局');
    D.items(P.goals).forEach(function (r, i) { checkChanges(r, '建设目标 ' + (i + 1)); });
    D.items(P.scope && P.scope.out).forEach(function (r, i) { checkChanges(r, '本期不做 ' + (i + 1)); });
    D.items(P.nfr).forEach(function (r, i) { checkChanges(r, '非功能要求 ' + (i + 1)); });
    (P.roles || []).forEach(function (r) { checkChanges(r, '角色「' + r.name + '」'); });
    (P.dict || []).forEach(function (d) { checkChanges(d, '数据字典「' + d.name + '」'); (d.fields || []).forEach(function (x) { checkChanges(x, '数据字典「' + d.name + '」字段「' + x.name + '」'); }); });
    (P.todo || []).forEach(function (t, i) { if (typeof t === 'object') checkChanges(t, '全局待确认 ' + (i + 1)); });
    (P.flows || []).forEach(function (f) { checkChanges(f, '流程「' + f.name + '」'); });

    /* 未知字段：多半是拼写错误或放错了位置（如在字段上写 src），只提醒不阻止 */
    var KNOWN = {
      page: 'id end group title goal entry perm scenarios states fns rules todo render after acts changes match enter host',
      state: 'id label when layer set enter match changes',
      fn: 'id name desc fields rules errors empty perm src status statusNote ui gap dot sel text changes ac roles',
      field: 'key name type required def options rule status statusNote changes',
      product: 'id name date fidelity version current releases background goals scope roles ends groups rules nfr dict flows sections todo demo scenarios clarify out demoNote outOfScope stage',
      flow: 'id name ends preset set desc steps changes',
      step: 'p st tip label set see',
      clarify: 'no q a by landed',
      ac: 'pre act expect'
    };
    function unknown(obj, kind, where) {
      if (!obj || typeof obj !== 'object') return;
      var ok = KNOWN[kind].split(' ');
      Object.keys(obj).forEach(function (k) { if (ok.indexOf(k) < 0) Wn('UNKNOWN_KEY', where + ' 有未识别的字段「' + k + '」，不会生效（可用：' + ok.join(' ') + '）'); });
    }
    unknown(P, 'product', 'product');
    (P.ends || []).forEach(function (e) {
      if (!e.id || !e.name) E('END', '每个端都需要 id 和 name');
      if (['pc', 'mobile'].indexOf(e.device) < 0) E('END', '端「' + e.name + '」的 device 只能是 pc 或 mobile');
      if (!(W.order[e.id] || []).length) E('END', '端「' + e.name + '」没有页面');
      if (e.home && !W.pages[e.home]) E('END', '端「' + e.name + '」的 home 页面「' + e.home + '」不存在');
      (e.ignore || []).forEach(function (ig) { if (typeof ig === 'string' || !ig.why || !ig.sel) E('HOST', '端「' + e.name + '」的 ignore 每一项都要写成 { sel, name, why }，说明为什么原型里有但不纳入本次需求'); });
      if ((W.order[e.id] || []).some(function (id) { return W.host.isHosted(W.pages[id]); }) && W.host.html(e.id) == null) E('HOST', '端「' + e.name + '」有托管页面，但构建产物中没有托管原型（检查 end.host 文件路径）');
    });
    var presetIds = W.presets().map(function (x) { return x.id; });
    W.sharedGroups.forEach(function (g) {
      if (g.end !== '*' && !W.end(g.end)) E('SHARED', '公共组件「' + (g.title || g.id) + '」的 end「' + g.end + '」不存在');
      if (!g.title) E('SHARED', '公共组件 ' + g.id + ' 缺少 title');
      g.fns.forEach(function (f) { checkFn(f, null, '公共组件「' + (g.title || g.id) + '」'); unknown(f, 'fn', '公共组件「' + (g.title || g.id) + '」功能点「' + (f.name || f.id) + '」'); });
    });
    var sharedIds = {};
    /* ID 里的 | 和 / 会和路由（#/p/页面/状态）、流程步骤（流程|步）、范围基线（页面/功能点）的分隔符冲突，只提醒 */
    function idChars(id, what) {
      if (typeof id === 'string' && /[|\/]/.test(id)) Wn('ID_CHAR', what + '「' + id + '」含有 | 或 /，会和页面地址、流程步骤、范围基线的分隔符冲突，建议只用字母、数字、短横线和下划线');
    }
    W.sharedGroups.forEach(function (g) {
      idChars(g.id, '公共组件 ID');
      g.fns.forEach(function (f) { var k = g.end + ':' + f.id; if (sharedIds[k]) E('FN_DUP', '公共组件功能点 ID 重复：' + f.id); sharedIds[k] = 1; idChars(f.id, '公共组件「' + (g.title || g.id) + '」的功能点 ID'); });
    });
    (P.flows || []).forEach(function (f) { idChars(f.id, '流程 ID'); });
    function vagueRules(list, where) {
      D.items(list).forEach(function (r, i) {
        if (D.removed(r) || isMarkedPending(r) || typeof r.text !== 'string') return;
        var vh = vagueHit(r.text, []);
        if (vh) Wn('VAGUE_TEXT', where + ' 规则 ' + (i + 1) + ' 含模糊表述「' + vh + '」：' + r.text.slice(0, 40) + '。写成可验证的口径（数字、文案、状态）');
      });
    }
    function checkFn(f, p, where) {
      var w = where + ' · 功能点「' + (f.name || f.id) + '」';
      if (!f.id) E('FN', where + '：有功能点缺少 id');
      else idChars(f.id, w + ' 的 ID');
      if (!f.name) E('FN', w + ' 缺少 name');
      if (D.removed(f)) { checkChanges(f, w); return; }
      if (f.gap != null && (typeof f.gap !== 'string' || f.gap.length < 4)) E('FN', w + ' 的 gap 要写成一句话：原型里缺了什么、以哪份需求为准');
      if (!f.desc || String(f.desc).replace(/\s/g, '').length < 8) M('FN_DESC', w + ' 缺少交互说明 desc（写清用户怎么操作、系统怎么响应，至少一句完整的话）');
      var st = f.status;
      if (st && ['pending', 'assumed', 'confirmed'].indexOf(st) < 0) E('FN_SRC', w + ' 的 status 只能是 confirmed / pending / assumed');
      if (!f.src && st !== 'pending' && st !== 'assumed') M('FN_SRC', w + ' 没有来源 src；有依据就写来源（如“需求材料 §2”“澄清 Q3”），没有依据就标 status: "assumed"（AI 假设）或 "pending"（待确认）');
      /* 验收条件 ac（可选）：单个对象或非空数组；每条都必须有用户操作和预期结果 */
      if (f.ac != null) {
        var acs = Array.isArray(f.ac) ? f.ac : [f.ac];
        if (Array.isArray(f.ac) && !f.ac.length) E('AC', w + ' 的 ac 是空数组：至少写一条 { pre, act, expect }，不写验收条件就删掉 ac');
        acs.forEach(function (a, ai) {
          var aw = w + ' 的 ac' + (Array.isArray(f.ac) ? ' 第 ' + (ai + 1) + ' 条' : '');
          if (!a || typeof a !== 'object' || Array.isArray(a)) { E('AC', aw + ' 要写成对象 { pre, act, expect }（前置条件、用户操作、预期结果），多条写成对象数组'); return; }
          if (a.pre != null && typeof a.pre !== 'string') E('AC', aw + '.pre（前置条件）要写成文字');
          if (!a.act || typeof a.act !== 'string' || a.act.replace(/\s/g, '').length < 4) E('AC', aw + ' 缺少 act（用户操作），要写成一句完整的话');
          if (!a.expect || typeof a.expect !== 'string' || a.expect.replace(/\s/g, '').length < 4) E('AC', aw + ' 缺少 expect（预期结果），要写成一句完整的话');
          unknown(a, 'ac', aw);
          /* 模糊词：expect 只有“正常、合理”之类、没有任何具体结果，测试没法据此判断，阻止交付 */
          if (!PROTO && !(p && D.removed(p)) && typeof a.expect === 'string' && !isMarkedPending(f) && !/\[待确认\]/.test(a.expect)) {
            var enumsAc = [];
            (f.fields || []).forEach(function (x) { enumsAc = enumsAc.concat(enumsOf(x.options)); });
            var vh = vagueHit(a.expect, enumsAc);
            if (vh) E('AC_VAGUE', aw + ' 的预期结果「' + a.expect.slice(0, 40) + (a.expect.length > 40 ? '…' : '') + '」只有模糊表述（「' + vh + '」），没有具体的文案、数字、状态或路由。改成测试能直接判断的结果，如提示“…”、列表显示 3 行、按钮置灰');
          }
        });
      }
      /* 规则里的模糊表述：只提醒（已移除页面下的功能点整体跳过） */
      if (!PROTO && !(p && D.removed(p))) {
        (f.fields || []).forEach(function (x) {
          if (D.removed(x) || isMarkedPending(x) || typeof x.rule !== 'string') return;
          var vh = vagueHit(x.rule, enumsOf(x.options));
          if (vh) Wn('VAGUE_TEXT', w + ' 的字段「' + (x.name || x.key || '?') + '」规则含模糊表述「' + vh + '」：' + x.rule.slice(0, 40) + '。写成可验证的约束（长度、范围、格式、文案）');
        });
        vagueRules(f.rules, w);
      }
      (f.fields || []).forEach(function (x) {
        var fw = w + ' 的字段「' + (x.name || x.key || '?') + '」';
        if (!x.name) M('FIELD', fw + ' 缺少 name');
        if (!x.type) M('FIELD', fw + ' 缺少 type（如 文本 / 数字 / 枚举 / 日期 / 金额 / 文件）');
        if (!x.rule && !x.options) M('FIELD', fw + ' 缺少 rule（校验、格式、口径或来源）或 options（可选值）');
        if (x.required != null && typeof x.required !== 'boolean') E('FIELD', fw + ' 的 required 只能写 true 或 false');
        checkChanges(x, fw);
      });
      /* 角色权限：roles 如果有值，每个 ID 必须在 product.roles 中存在 */
      if (f.roles) {
        if (!Array.isArray(f.roles)) E('ROLE_ID', w + ' 的 roles 要写成数组，例如 ["admin"]');
        else {
          if (!P.roles || !P.roles.length) E('ROLE_ID', w + ' 写了 roles，但 product.roles 为空或未声明');
          var roleIds = {};
          (P.roles || []).forEach(function (r) { roleIds[r.id] = 1; });
          f.roles.forEach(function (rid) { if (!roleIds[rid]) E('ROLE_ID', w + ' 的 roles 引用了不存在的角色 ID「' + rid + '」（已声明的角色：' + (P.roles || []).map(function (r) { return r.id; }).join(' / ') + '）'); });
        }
      }
      checkChanges(f, w);
      D.items(f.rules).forEach(function (r, i) { checkChanges(r, w + ' 规则 ' + (i + 1)); });
      D.items(f.errors).forEach(function (r, i) { checkChanges(r, w + ' 异常 ' + (i + 1)); });
      if (p && sharedIds[p.end + ':' + f.id]) E('FN_DUP', w + ' 的 ID 与本端公共组件重名，data-fn 会无法区分');
    }

    var pageList = [];
    (P.ends || []).forEach(function (e) { (W.order[e.id] || []).forEach(function (id) { pageList.push(W.pages[id]); }); });
    pageList.forEach(function (p) {
      var where = p.id + ' ' + (p.title || '');
      unknown(p, 'page', where);
      p.states.forEach(function (s) { unknown(s, 'state', where + ' 状态「' + (s.label || s.id) + '」'); checkChanges(s, where + ' 状态「' + (s.label || s.id) + '」'); });
      p.fns.forEach(function (f) { unknown(f, 'fn', where + ' 功能点「' + (f.name || f.id) + '」'); (f.fields || []).forEach(function (x) { unknown(x, 'field', where + ' 功能点「' + (f.name || f.id) + '」的字段「' + (x.name || x.key) + '」'); }); });
      idChars(p.id, '页面 ID');
      if (!p.title) E('PAGE', p.id + ' 缺少 title');
      if (!p.goal) M('PAGE', where + ' 缺少页面目标 goal（谁在什么情况下用这个页面完成什么）');
      if (!p.states.length) E('STATE', where + ' 没有声明页面状态 states（至少一个默认状态）');
      var sids = {};
      p.states.forEach(function (s) {
        if (!s.id || !s.label) E('STATE', where + '：状态需要 id 和 label');
        if (sids[s.id]) E('STATE', where + '：状态 ID 重复「' + s.id + '」');
        sids[s.id] = 1;
        idChars(s.id, where + ' 的状态 ID');
        if (!s.when || String(s.when).length < 4) M('STATE_WHEN', where + ' 的状态「' + (s.label || s.id) + '」缺少出现条件 when（什么数据或操作下会看到这个状态）');
        if (s.layer && ['modal', 'drawer', 'sheet', 'alert', 'popover'].indexOf(s.layer) < 0) E('STATE', where + ' 的状态「' + s.label + '」layer 只能是 modal / drawer / sheet / alert / popover');
        if (s.set) checkSet(s.set, where + ' 状态「' + s.label + '」');
      });
      var fids = {};
      p.fns.forEach(function (f) {
        if (fids[f.id]) E('FN_DUP', where + '：功能点 ID 重复「' + f.id + '」');
        fids[f.id] = 1;
        checkFn(f, p, where);
      });
      D.items(p.rules).forEach(function (r, i) { checkChanges(r, where + ' 页面规则 ' + (i + 1)); });
      if (!PROTO && !D.removed(p)) vagueRules(p.rules, where + ' 页面');
      checkChanges(p, where);
      if (W.host.isHosted(p)) {
        p.fns.forEach(function (f) { if (!f.sel && f.ui !== false && !f.gap && !D.removed(f)) E('HOST_SEL', where + ' · 功能点「' + f.name + '」是托管页面，需要 sel（CSS 选择器）绑定原型元素', where); });
        if (!p.match && !p.states.some(function (s) { return s.match; })) Wn('HOST_MATCH', where + ' 没有 match，在原型里点击跳转到此页时，右侧需求面板无法自动切换');
      }
    });
    function checkSet(set, where) {
      var str = typeof set === 'string' ? set : '';
      var m = /(?:^|;)\s*preset\s*=\s*([^;]+)/.exec(str);
      if (m && presetIds.indexOf(m[1].trim()) < 0) E('PRESET', where + ' 引用了未登记的演示预设「' + m[1].trim() + '」');
      if (typeof set === 'object' && set.preset && presetIds.indexOf(set.preset) < 0) E('PRESET', where + ' 引用了未登记的演示预设「' + set.preset + '」');
    }
    (P.flows || []).forEach(function (f) {
      if (!f.id || !f.name) E('FLOW', '核心流程需要 id 和 name');
      if (!f.steps || !f.steps.length) E('FLOW', '流程「' + f.name + '」没有步骤');
      unknown(f, 'flow', '流程「' + f.name + '」');
      (f.steps || []).forEach(function (s, i) {
        var p = W.pages[s.p];
        unknown(s, 'step', '流程「' + f.name + '」第 ' + (i + 1) + ' 步');
        /* see：按流程真点到这一步时，画面上应该有的文字（构建时走查核对） */
        if (s.see != null && !(typeof s.see === 'string' ? s.see.trim() : Array.isArray(s.see) && s.see.length && s.see.every(function (x) { return typeof x === 'string' && x.trim(); }))) E('FLOW', '流程「' + f.name + '」第 ' + (i + 1) + ' 步的 see 要写成画面上应该出现的文字，如 \'待审批\'，多段写成数组');
        if (!p) E('FLOW', '流程「' + f.name + '」第 ' + (i + 1) + ' 步的页面「' + s.p + '」不存在');
        else if (s.st && !p.states.some(function (x) { return x.id === s.st; })) E('FLOW', '流程「' + f.name + '」第 ' + (i + 1) + ' 步的状态「' + s.st + '」在 ' + s.p + ' 中不存在');
        if (!s.tip) Wn('FLOW', '流程「' + f.name + '」第 ' + (i + 1) + ' 步没有 tip，演示时不知道下一步点哪里');
        if (s.set) checkSet(s.set, '流程「' + f.name + '」第 ' + (i + 1) + ' 步');
      });
      if (f.preset) checkSet('preset=' + f.preset, '流程「' + f.name + '」');
    });
    /* 有核心流程、一条 see 都没写：跨页的结果构建拦不住，只提醒一次（复核 r5 Q5） */
    var actFlows = D.activeFlows();
    if (actFlows.length && !actFlows.some(function (f) { return (f.steps || []).some(function (s) { return s.see != null; }); })) {
      Wn('SEE_MISSING', '核心流程（' + actFlows.length + ' 条）一条 see 都没写：做完一页回到另一页的结果（进度、完成标记、按钮），构建只核对到了哪个状态，内容对不对拦不住，只能靠 snap.mjs --flows 的截图人工看。建议在这类步骤写 see，如提交后回到详情 see: \'待审批\'');
    }

    /* 澄清结论追溯：引用的澄清编号必须存在；clarify[].landed 写的落点必须存在 */
    (function clarifyCheck() {
      var list = Array.isArray(P.clarify) ? P.clarify : [];
      var nos = {};
      list.forEach(function (c, i) {
        unknown(c, 'clarify', '澄清记录 ' + (c && c.no || i + 1));
        if (c && c.no) nos[String(c.no).trim()] = 1;
      });
      var refs = D.clarifyRefs(), miss = {}, missOrder = [];
      refs.forEach(function (r) {
        if (nos[r.no]) return;
        if (!miss[r.no]) { miss[r.no] = []; missOrder.push(r.no); }
        if (miss[r.no].indexOf(r.where) < 0) miss[r.no].push(r.where);
      });
      missOrder.forEach(function (no) {
        M('CLARIFY_REF', '「澄清 ' + no + '」在 ' + miss[no].slice(0, 4).join('、') + (miss[no].length > 4 ? ' 等 ' + miss[no].length + ' 处' : '') + ' 被引用，但 product.clarify 里没有编号 ' + no + '。补上这条澄清记录，或把引用改成真实编号');
      });
      var info = D.clarifyInfo(), unlanded = [];
      list.forEach(function (c) {
        if (!c) return;
        var no = String(c.no || '').trim() || '?';
        if (c.landed != null) {
          var arr = Array.isArray(c.landed) ? c.landed : [c.landed];
          if (!arr.length || arr.some(function (x) { return typeof x !== 'string' || !x.trim(); })) E('CLARIFY_LANDED', '澄清 ' + no + ' 的 landed 要写成落点字符串或字符串数组，如 \'M02/submit\'、[\'M02\', \'P.rules\']');
          else arr.forEach(function (x) { if (!D.resolveLanded(x).ok) E('CLARIFY_LANDED', '澄清 ' + no + ' 的 landed「' + x + '」找不到对应的页面、功能点或产品级位置（可写：页面ID、页面ID/功能点ID、P.rules、P.dict、P.scope.out、S:端ID/功能点ID）'); });
        }
        if (!PROTO && (c.by === '用户确认' || c.by === '采纳推荐') && !(info.byNo[no] || []).length && !info.manual(c).length) unlanded.push(no);
      });
      if (unlanded.length) Wn('CLARIFY_UNLANDED', '澄清 ' + unlanded.join('、') + ' 已有结论（用户确认或采纳推荐），但没有任何功能点、规则的 src 写“澄清 Qn”引用它，clarify 里也没写 landed：结论可能没有落到需求里。在对应条目的 src 写“澄清 ' + unlanded[0] + '”，或在 clarify 里写 landed 说明落在哪');
    })();

    /* 长链路进行态（提交中、上传中……）要有失败、中断、重试的出路：只看页面标题和状态名、出现条件，每页最多提醒一次 */
    if (!PROTO) {
      var recovers = function (list) { return D.items(list).some(function (r) { return !D.removed(r) && RECOVER.test(String(r.text || '')); }); };
      var globalRecover = recovers(P.rules) || recovers(P.nfr);
      pageList.forEach(function (p) {
        if (D.removed(p)) return;
        var hit = null;
        if (PROGRESS.test(p.title || '')) hit = '页面标题「' + p.title + '」';
        (p.states || []).forEach(function (st) {
          if (hit || D.removed(st)) return;
          if (PROGRESS.test(st.label || '')) hit = '状态「' + st.label + '」';
          else if (PROGRESS.test(String(st.when || ''))) hit = '状态「' + (st.label || st.id) + '」的出现条件';
        });
        if (!hit) return;
        var local = (p.fns || []).filter(function (f) { return !D.removed(f); }).some(function (f) { return recovers(f.errors) || recovers(f.rules); });
        if (local || recovers(p.rules) || globalRecover) return;
        Wn('STATE_EDGE_MISSING', p.id + ' ' + p.title + ' 的' + hit + '是进行中的状态，但本页功能点的 errors / rules、页面规则、全局规则或非功能要求里都没写失败、超时、中断或重试怎么处理。补一条异常恢复说明');
      });
    }

    /* 需求文字中的图片必须内嵌，交付文件才能离线打开 */
    (function scanText() {
      var bad = [];
      function walk(v, where) {
        if (typeof v === 'string') {
          var m = /!\[[^\]]*\]\(\s*(?!data:image\/)([^)\s]+)|<img\b[^>]*\bsrc\s*=\s*["']?(?!data:image\/)([^"'\s>]+)/i.exec(v);
          if (m) bad.push(where + '：' + (m[1] || m[2]).slice(0, 60));
          if (/\uFFFD|锟斤拷|烫烫烫/.test(v)) E('TEXT', where + ' 出现乱码字符');
          if (/\b(?:TODO|TBD)\b|\b[Ll]orem [Ii]psum\b|待补充|此处填写|(?<![A-Za-z0-9])X{4,}(?![A-Za-z0-9])/.test(v)) E('TEXT', where + ' 还有占位文字：' + v.slice(0, 40));
        } else if (Array.isArray(v)) v.forEach(function (x, i) { walk(x, where); });
        else if (v && typeof v === 'object') Object.keys(v).forEach(function (k) { if (typeof v[k] !== 'function' && k !== 'enter' && k !== 'boot' && k !== 'demo') walk(v[k], where); });
      }
      walk(P, 'product');
      Object.keys(W.pages).forEach(function (id) { walk(W.pages[id], id + ' ' + (W.pages[id].title || '')); });
      W.sharedGroups.forEach(function (g) { walk(g, '公共组件「' + (g.title || g.id) + '」'); });
      bad.slice(0, 20).forEach(function (m) { E('IMG_SRC', m + ' —— 需求文字里的图片必须是 data:image/... 内嵌，不能引用本地路径或网址'); });
    })();

    /* ---------- 二、原型 ↔ 需求对账（渲染每个页面的每个状态） ---------- */
    var seen = {};          /* seen[pid][fid] = [stateIds] */
    var seenShared = {};    /* seenShared[end:fid] = true */
    var fnBox = {};         /* 功能点是否包含控件/列表/提交类按钮 */
    function mark(pid, fid, sid) {
      seen[pid] = seen[pid] || {};
      var a = seen[pid][fid] = seen[pid][fid] || [];
      if (a.indexOf(sid) < 0) a.push(sid);
    }
    function need(p, ref, kind, sample, where) {
      var key = (ref.shared ? 'S:' + p.end : p.id) + ':' + ref.fn.id;
      var b = fnBox[key] = fnBox[key] || { fn: ref.fn, where: where, ctl: [], list: false, submit: [], fieldsBound: {} };
      if (kind === 'ctl' && b.ctl.indexOf(sample) < 0) b.ctl.push(sample);
      if (kind === 'list') b.list = true;
      if (kind === 'submit' && b.submit.indexOf(sample) < 0) b.submit.push(sample);
      if (kind === 'field') b.fieldsBound[sample] = 1;
    }

    var saved = JSON.stringify(W.store);
    var prevNoSave = W._noSave;
    W._noSave = true;
    var box = document.createElement('div');
    box.style.cssText = 'position:fixed;left:-40000px;top:0;width:1280px;height:900px;overflow:hidden;visibility:hidden';
    box.innerHTML = '<div class="scr"><div class="ab"></div></div>';
    document.body.appendChild(box);
    var ab = box.querySelector('.ab');
    var defaults = JSON.stringify(W.P.demo || {});

    for (var pi = 0; pi < pageList.length; pi++) {
      var p = pageList[pi];
      if (W.host.isHosted(p)) continue;
      var e = W.end(p.end) || {};
      box.style.width = (e.width || (e.device === 'mobile' ? 375 : 1280)) + 'px';
      ab.setAttribute('data-device', e.device === 'mobile' ? 'mobile' : 'pc');
      W.device = e.device === 'mobile' ? 'mobile' : 'pc';
      var sets = [null].concat(presetIds);
      for (var si = 0; si < p.states.length; si++) {
        var s = p.states[si];
        var where = p.id + ' ' + p.title + ' · 状态「' + s.label + '」';
        for (var k = 0; k < sets.length; k++) {
          /* 与浏览时一致：进入状态时应用 state.set，之后评审者还可以切换任意数据场景 */
          W.store = JSON.parse(defaults);
          if (s.set) W.applySet(s.set);
          if (sets[k]) W.applySet('preset=' + sets[k]);
          var ctx = { st: s.id, s: W.store, p: p, q: {}, end: e, audit: true };
          var html;
          try { html = p.render(ctx); } catch (err) { E('RENDER', where + ' 渲染出错：' + (err && err.message || err) + (sets[k] ? '（数据场景 ' + sets[k] + '）' : '')); break; }
          if (typeof html !== 'string') { E('RENDER', where + ' 的 render 没有返回 HTML 字符串'); continue; }
          R.renders++;
          ab.innerHTML = html;
          if (p.after) { try { p.after(ab, ctx); } catch (err) { E('RENDER', where + ' 的 after() 出错：' + (err && err.message || err)); } }
          scanNative(p, s, where, sets[k]);
        }
      }
    }
    function topLayer(root) { return W.topLayer(root); }
    /* 弹层下方的底层页面可能来自其他页面（如列表上的详情抽屉），按 ID 在同端页面中查找 */
    function findAny(p, id) {
      var r = W.findFn(p, id);
      if (r) return r;
      var ids = W.order[p.end] || [];
      for (var i = 0; i < ids.length; i++) { var q = W.pages[ids[i]]; var f = q.fns.find(function (x) { return x.id === id; }); if (f) return { fn: f, page: q, shared: false, other: true }; }
      return null;
    }
    function scanNative(p, s, where, preset) {
      var shell = ab.firstElementChild;
      var top = topLayer(ab);
      var scope = top || ab;
      if (s.layer && !top) Wn('LAYER', where + ' 声明为弹层（' + s.layer + '），但渲染结果里没有弹层组件（h.modal / h.drawer / h.sheet / h.alert）');
      if (!s.layer && top) Wn('LAYER', where + ' 渲染出了弹层，但状态没有声明 layer；请在 states 中写 layer: "' + top.getAttribute('data-layer') + '"');
      /* data-fn 必须能解析；弹层状态只核对最高层 */
      ab.querySelectorAll('[data-fn]').forEach(function (el) {
        var id = el.getAttribute('data-fn');
        var inTop = !top || top.contains(el) || el.contains(top);
        var ref = inTop ? W.findFn(p, id) : findAny(p, id);
        if (!ref) { E('FN_UNKNOWN', where + '：原型里 data-fn="' + id + '" 没有对应的功能点（本页 fns 或本端公共组件里都找不到）'); return; }
        if (ref.other) return;
        if (D.removed(ref.fn)) E('FN_REMOVED', where + '：功能点「' + ref.fn.name + '」已标记移除，但原型里还在显示');
        if (el === shell || el === ab) E('FN_ROOT', where + '：功能点「' + ref.fn.name + '」绑定在整个页面外壳上，范围过大；请绑定到具体区域');
        if (ref.shared) seenShared[p.end + ':' + id] = true;
        else if (!top || top.contains(el)) mark(p.id, id, s.id);
      });
      /* 每个可交互元素都必须属于某个功能点 */
      var els = Array.prototype.slice.call(scope.querySelectorAll(NATIVE_INTERACTIVE)).filter(function (el) { return !el.closest('[data-demo]') && !isChrome(el); });
      var uncovered = [];
      var perFn = {};
      els.forEach(function (el) {
        var o = el.closest('[data-fn]');
        var ref = o && W.findFn(p, o.getAttribute('data-fn'));
        countEl(p, el, ref && ref.fn.id);
        if (!ref) { uncovered.push(el); return; }
        if (!el.closest('[data-list]')) perFn[ref.fn.id] = (perFn[ref.fn.id] || 0) + 1;
        if (el.matches(CONTROL)) need(p, ref, 'ctl', label(el), where);
        if (isSubmitLike(el)) need(p, ref, 'submit', label(el), where);
      });
      uncovered.filter(function (el) { return !uncovered.some(function (x) { return x !== el && x.contains(el); }); }).forEach(function (el) {
        unregistered(p, s, el, preset, '它若是需求，请在本页 fns 登记并用 data-fn 绑定；若不是需求，请从原型删除；若只是演示切换，请放进 h.demo()');
      });
      Object.keys(perFn).forEach(function (id) { if (perFn[id] > 15) Wn('FN_BROAD', where + '：功能点「' + id + '」下有 ' + perFn[id] + ' 个可交互元素，可能把多个功能混在一起，建议拆分'); });
      scope.querySelectorAll('[data-list]').forEach(function (el) {
        var o = el.closest('[data-fn]');
        var ref = o && W.findFn(p, o.getAttribute('data-fn'));
        if (ref) need(p, ref, 'list', '', where);
        else E('UNREGISTERED', where + '：有列表或表格不属于任何功能点，列表的字段口径无处说明');
      });
      scope.querySelectorAll('[data-field]').forEach(function (el) {
        var o = el.closest('[data-fn]');
        var ref = o && W.findFn(p, o.getAttribute('data-fn'));
        var key = el.getAttribute('data-field');
        if (!ref) return;
        if (fieldKeys(ref.fn).indexOf(key) < 0) M('FIELD_UNDECLARED', where + '：元素 data-field="' + key + '" 没有在功能点「' + ref.fn.name + '」的 fields 中定义');
        var dec = (ref.fn.fields || []).find(function (x) { return x.key === key; });
        /* 必填一致性以 h.fld 为准（只有它带组件级校验）。data-field 可以写在 h.fld 上，也可以只写在控件上。
           写在 h.fld 上时由这里检查；只写在控件上时由所在的 h.fld 检查，避免同一个字段报两次。 */
        var fld = el.classList.contains('fld') ? el : (el.matches(CONTROL) && !el.closest('.fld[data-field]') ? el.closest('.fld') : null);
        if (dec && typeof dec.required === 'boolean' && fld) {
          var has = fld.hasAttribute('data-req');
          if (has !== dec.required) E('FIELD_REQ', where + '：字段「' + (dec.name || key) + '」在 fields 中是 required: ' + dec.required + '，界面上的 h.fld 却是' + (has ? '必填' : '非必填') + '。两边要一致：h.fld 写 req: 1，或把 fields 改成对应的值');
        }
        if (el.matches(CONTROL) || el.querySelector(CONTROL)) need(p, ref, 'field', key, where);
      });
      /* 组件行为（必填、长度、提交、筛选）转成规则，写进需求文档 */
      W.behaveCollect(scope).forEach(function (x) {
        var m = R.behave[p.id] = R.behave[p.id] || {};
        var l = m[x.fn] = m[x.fn] || [];
        if (l.indexOf(x.text) < 0) l.push(x.text);
      });
      /* 组件配对：提交按钮要找到唯一的 h.form，搜索框要找到唯一的 h.rows，提交成功的跳转目标要存在 */
      function pairCount(sel, v) { return ab.querySelectorAll(sel + '="' + CSS.escape(v || '') + '"]').length; }
      scope.querySelectorAll('[data-act="form-submit"]').forEach(function (el) {
        var id = el.getAttribute('data-form'), n = pairCount('.wb-form[data-form', id);
        if (n !== 1) E('BEHAVE', where + '：' + label(el) + ' 的 form「' + id + '」' + (n ? '对应了 ' + n + ' 个 h.form，表单 id 在页面内要唯一' : '找不到同 id 的 h.form'));
        var go = el.getAttribute('data-ok-go'), ost = el.getAttribute('data-ok-st') || '';
        if (go && !W.pages[go]) E('GO_TARGET', where + '：' + label(el) + ' 提交成功后跳转到不存在的页面「' + go + '」');
        else if (go && ost && !W.pages[go].states.some(function (x) { return x.id === ost; })) E('GO_TARGET', where + '：' + label(el) + ' 提交成功后跳转到 ' + go + ' 不存在的状态「' + ost + '」');
      });
      scope.querySelectorAll('[data-filter]').forEach(function (el) {
        var id = el.getAttribute('data-filter'), n = pairCount('[data-fscope', id);
        if (n !== 1) E('BEHAVE', where + '：搜索框的 filter「' + id + '」' + (n ? '对应了 ' + n + ' 个 h.rows，列表 id 在页面内要唯一' : '找不到同 id 的 h.rows'));
      });
      /* 跳转目标 */
      scope.querySelectorAll('[data-go]').forEach(function (el) {
        var id = el.getAttribute('data-go'), st = el.getAttribute('data-st') || '';
        if (id === 'back') return;
        var tp = W.pages[id];
        if (!tp) { E('GO_TARGET', where + '：' + label(el) + ' 跳转到不存在的页面「' + id + '」'); return; }
        if (st && !tp.states.some(function (x) { return x.id === st; })) { E('GO_TARGET', where + '：' + label(el) + ' 跳转到 ' + id + ' 不存在的状态「' + st + '」'); return; }
        if (el.closest('[data-demo]')) return;
        var L = R.links[id] = R.links[id] || [];
        var lb = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 18) || el.getAttribute('title') || '（图标）';
        if (id === p.id) return;
        if (!L.some(function (x) { return x.from === p.id && x.label === lb && x.st === st; })) L.push({ from: p.id, fromSt: s.id, label: lb, st: st });
      });
    }

    /* 托管页面：逐状态加载原有 HTML */
    var hostedPages = pageList.filter(function (p) { return W.host.isHosted(p); });
    if (hostedPages.length) {
      /* 每个托管端一个隐藏 iframe，name 为 prd-host-audit-<端 id>，构建脚本据此把网络请求归到对应端 */
      var hostFrames = {};
      for (var hi = 0; hi < hostedPages.length; hi++) {
        var hp = hostedPages[hi];
        var he = W.end(hp.end);
        if (!he || W.host.html(he.id) == null) continue;
        var frame = hostFrames[he.id];
        if (!frame) {
          frame = document.createElement('iframe');
          frame.name = 'prd-host-audit-' + he.id;
          frame.setAttribute('aria-hidden', 'true');
          document.body.appendChild(frame);
          hostFrames[he.id] = frame;
        }
        var sz = W.host.size(he);
        frame.style.cssText = 'position:fixed;left:-40000px;top:0;border:0;width:' + sz.w + 'px;height:' + sz.h + 'px';
        for (var hs = 0; hs < hp.states.length; hs++) {
          var st = hp.states[hs];
          var hw = hp.id + ' ' + hp.title + ' · 状态「' + st.label + '」';
          try {
            await W.host.enter(frame, he, hp, st, null, { shim: true });
          } catch (err) { E('HOST_ENTER', hw + ' 进入步骤执行失败：' + (err && err.message || err)); continue; }
          var dl = (frame.contentWindow && frame.contentWindow.__prdDialogs) || [];
          if (dl.length) Wn('HOST_DIALOG', hw + '：进入步骤触发了原生对话框（' + dl.map(function (d) { return d[0] + '「' + d[1].slice(0, 20) + '」'; }).join('、') + '）。检查时已自动确认；原生对话框无法标注，请把它的规则写进触发它的功能点'); 
          R.renders++;
          var win = frame.contentWindow;
          var m = W.host.stateMatch(hp, st);
          if (m && !W.host.match(win, m)) E('HOST_ENTER', hw + '：执行进入步骤后，match 条件不成立（' + JSON.stringify(m) + '）。请检查 enter 或 match');
          scanHosted(hp, st, he, win, hw);
        }
      }
      Object.keys(hostFrames).forEach(function (k) { hostFrames[k].remove(); });
    }
    function scanHosted(p, s, e, win, where) {
      var doc = win.document;
      var root = W.host.layerRoot(doc, p, s);
      var all = W.host.interactive(root);
      var els = all.filter(function (el) { return !W.host.ignored(el, e); });
      R.ignored += all.length - els.length;
      var uncovered = [], perFn = {};
      els.forEach(function (el) {
        var o = W.host.owner(el, p);
        countEl(p, el, o && o.fn.id);
        if (!o) { uncovered.push(el); return; }
        if (o.el === doc.body || o.el === doc.documentElement) E('FN_ROOT', where + '：功能点「' + o.fn.name + '」的 sel 匹配到了整个页面，范围过大');
        if (D.removed(o.fn)) E('FN_REMOVED', where + '：功能点「' + o.fn.name + '」已标记移除，但原型里还在显示');
        if (!el.closest('table')) perFn[o.fn.id] = (perFn[o.fn.id] || 0) + 1;
        var ref = { fn: o.fn, shared: o.shared };
        if (el.matches(CONTROL)) need(p, ref, 'ctl', label(el), where);
        if (isSubmitLike(el)) need(p, ref, 'submit', label(el), where);
      });
      uncovered.filter(function (el) { return !uncovered.some(function (x) { return x !== el && x.contains(el); }); }).forEach(function (el) {
        unregistered(p, s, el, null, '它若是需求，请登记功能点并用 sel 绑定；若不纳入本次需求，请加入 end.ignore 并写明原因');
      });
      Object.keys(perFn).forEach(function (id) { if (perFn[id] > 15) Wn('FN_BROAD', where + '：功能点「' + id + '」下有 ' + perFn[id] + ' 个可交互元素，可能把多个功能混在一起，建议拆分'); });
      p.fns.concat(W.sharedFns(p.end).map(function (x) { return x.fn; })).forEach(function (f) {
        var shared = p.fns.indexOf(f) < 0;
        var vis = W.host.fnEls(root, f, true);
        if (!vis.length) return;
        if (shared) seenShared[p.end + ':' + f.id] = true;
        else mark(p.id, f.id, s.id);
        if (vis.some(function (el) { return el.tagName === 'TABLE' || el.querySelector('table,[role=list],[role=grid]'); })) need(p, { fn: f, shared: shared }, 'list', '', where);
      });
    }

    unregOrder.forEach(function (k) {
      var u = unreg[k];
      E('UNREGISTERED', u.p.id + ' ' + u.p.title + '：' + u.label + ' 不属于任何功能点（出现在状态：' + u.states.join('、') + (u.presets.length ? '；数据场景：' + u.presets.join('、') : '') + '）。' + u.hint);
    });
    document.body.removeChild(box);
    W.store = JSON.parse(saved);
    W._noSave = prevNoSave;

    /* 需求有、原型没有 */
    pageList.forEach(function (p) {
      var hosted = W.host.isHosted(p);
      p.fns.forEach(function (f) {
        if (D.removed(f) || f.ui === false) return;
        if (f.gap) {
          if (!hosted) Wn('GAP_NATIVE', p.id + ' ' + p.title + ' · 功能点「' + f.name + '」写了 gap（原型未体现）。原生线框原型应直接画出来，gap 只用于已有 HTML');
          if (seen[p.id] && seen[p.id][f.id]) Wn('GAP', p.id + ' · 功能点「' + f.name + '」写了 gap，但原型里能找到它绑定的元素，请确认是否已经画出');
          return;
        }
        if (!(seen[p.id] && seen[p.id][f.id])) {
          E('FN_UNUSED', p.id + ' ' + p.title + ' · 功能点「' + f.name + '」在任何状态的原型里都没有出现。' + (hosted
            ? '托管页面请依次排查：sel 是否写对（用 probe-host.mjs 核对）；元素是否在 iframe 里被原型自己隐藏（可用 end.boot 处理）；原型确实没有这个功能时写 gap 说明“原型未体现、以需求为准”'
            : '请在原型中实现并绑定，或者删掉这条需求；纯后台逻辑请写 ui: false'));
        }
      });
    });
    W.sharedGroups.forEach(function (g) {
      g.fns.forEach(function (f) {
        if (D.removed(f) || f.ui === false) return;
        var ends = g.end === '*' ? (P.ends || []).map(function (e) { return e.id; }) : [g.end];
        if (!ends.some(function (en) { return seenShared[en + ':' + f.id]; })) E('FN_UNUSED', '公共组件「' + g.title + '」· 功能点「' + f.name + '」没有在任何页面出现');
      });
    });
    /* 验收条件覆盖：核心流程覆盖的全部功能点都要写 ac；没被核心流程覆盖的页面至少有 1 个功能点写 ac（排除 removed、ui: false）。
       完整需求模式缺失即阻断，原型阶段降为提醒（M）。按页面合并成一条，避免逐条刷屏 */
    (function acCheck() {
      var cov = D.acCoverage(function (pg) { return seen[pg.id] || {}; });
      var byId = {}, order = [];
      cov.missingFlow.forEach(function (x) {
        var b = byId[x.page.id];
        if (!b) { b = byId[x.page.id] = { page: x.page, names: [], flows: [] }; order.push(b); }
        b.names.push('「' + x.fn.name + '」');
        x.flows.forEach(function (n) { if (b.flows.indexOf(n) < 0) b.flows.push(n); });
      });
      order.forEach(function (b) {
        M('AC_MISSING', b.page.id + ' ' + b.page.title + ' · 核心流程「' + b.flows.join('」「') + '」中有 ' + b.names.length + ' 个功能点未写 ac：' + b.names.join('、') + '。每个功能点写 ac（前置条件、用户操作、预期结果），测试直接据此写用例；多条验收条件写成数组');
      });
      cov.missingPages.forEach(function (pg) {
        M('AC_MISSING', pg.id + ' ' + pg.title + ' 没有任何功能点写 ac：每个页面至少有 1 个功能点写验收条件（前置条件、用户操作、预期结果）');
      });
    })();
    /* 字段、列表、提交类操作的说明是否完整 */
    Object.keys(fnBox).forEach(function (k) {
      var b = fnBox[k], f = b.fn, nm = '功能点「' + f.name + '」（' + b.where.split(' · ')[0] + '）';
      if (b.ctl.length && !(f.fields || []).length) M('FIELD_MISSING', nm + ' 包含 ' + b.ctl.slice(0, 3).join('、') + (b.ctl.length > 3 ? ' 等 ' + b.ctl.length + ' 个控件' : '') + '，但没有定义 fields（类型、必填、校验、默认值）');
      var noneReq = b.ctl.length && (f.fields || []).length && !(f.fields || []).some(function (x) { return typeof x.required === 'boolean'; });
      if (noneReq) M('FIELD_MISSING', nm + ' 有输入控件，但 fields 都没有写 required: true / false');
      if (!noneReq) Object.keys(b.fieldsBound).forEach(function (key) {
        var x = (f.fields || []).find(function (y) { return y.key === key; });
        if (x && typeof x.required !== 'boolean') M('FIELD', nm + ' 的字段「' + (x.name || key) + '」绑定了输入控件，需要写 required: true / false');
      });
      if (b.list && !(f.fields || []).length) M('LIST_FIELDS', nm + ' 是列表或表格，需要用 fields 定义每一列/每一项的含义、格式和来源');
      if (b.list && !f.empty) M('LIST_EMPTY', nm + ' 是列表或表格，需要写 empty：没有数据时显示什么、能做什么');
      if (b.submit.length && !D.items(f.errors).length) M('ERRORS', nm + ' 包含 ' + b.submit.slice(0, 3).join('、') + '，需要写 errors：失败、重复提交、权限不足或网络异常时怎么处理');
    });
    /* 可达性 */
    pageList.forEach(function (p) {
      var e = W.end(p.end);
      if (W.host.isHosted(p)) return;
      var inFlow = D.activeFlows().some(function (f) { return (f.steps || []).some(function (s) { return s.p === p.id; }); });
      if (!(R.links[p.id] || []).length && !(e && e.home === p.id) && !inFlow && (W.order[p.end] || [])[0] !== p.id) Wn('UNREACHABLE', p.id + ' ' + p.title + ' 没有任何入口跳转到它（不在首页、流程中，也没有按钮链接过来）');
    });
    R.fnStates = seen;
    if (R.ignored) Wn('IGNORED', '有 ' + R.ignored + ' 个原型元素按 end.ignore 标为不纳入本次需求，未计入覆盖率');
    return finish(R);
  };

  /* 范围基线：页面、状态、功能点（含公共组件功能点）的清单。key 稳定，用于和 prd/scope.json 对比 */
  W.scopeInventory = function () {
    var P = W.P, out = { pages: [], states: [], fns: [] };
    if (!P || !W.order) return out;
    (P.ends || []).forEach(function (e) {
      (W.order[e.id] || []).forEach(function (id) {
        var p = W.pages[id];
        if (!p) return;
        var pl = (p.title || '');
        out.pages.push({ k: p.id, l: p.id + ' ' + pl });
        (p.states || []).forEach(function (s) { out.states.push({ k: p.id + '/' + s.id, l: p.id + ' ' + pl + ' · 状态「' + (s.label || s.id) + '」' }); });
        (p.fns || []).forEach(function (f) { out.fns.push({ k: p.id + '/' + f.id, l: p.id + ' ' + pl + ' · 功能点「' + (f.name || f.id) + '」' }); });
      });
    });
    W.sharedGroups.forEach(function (g) {
      (g.fns || []).forEach(function (f) { out.fns.push({ k: '公共/' + (g.id || '') + '/' + f.id, l: '公共组件「' + (g.title || g.id) + '」 · 功能点「' + (f.name || f.id) + '」' }); });
    });
    return out;
  };
  /* 读取构建时嵌入的基线（prd/scope.json），没有则返回 null */
  W.scopeBaseline = function () {
    var el = document.getElementById('prd-scope');
    try { var t = el && el.textContent.trim(); return t ? JSON.parse(t) : null; } catch (e) { return null; }
  };
  /* 当前清单与基线对比：返回 null 表示没有基线。新增和移除都只提醒，不阻止交付 */
  W.scopeDiff = function () {
    var base = W.scopeBaseline();
    if (!base) return null;
    var inv = W.scopeInventory(), added = [], removed = [];
    var kinds = { pages: '页面', states: '状态', fns: '功能点' };
    ['pages', 'states', 'fns'].forEach(function (kind) {
      var have = base[kind] || [];
      var cur = inv[kind];
      var curKeys = cur.map(function (x) { return x.k; });
      cur.forEach(function (x) { if (have.indexOf(x.k) < 0) added.push({ kind: kinds[kind], key: x.k, label: x.l }); });
      have.forEach(function (k) { if (curKeys.indexOf(k) < 0) removed.push({ kind: kinds[kind], key: k }); });
    });
    return { release: base.release || '', confirmedAt: base.confirmedAt || '', added: added, removed: removed };
  };

  function finish(R) {
    var st = D.stats(function (p) { return (R.fnStates && R.fnStates[p.id]) || {}; });
    W.behaveApply({ behave: R.behave });
    var isProto = !!(W.P && W.P.stage === 'prototype');
    return Object.assign({
      behave: R.behave,
      ok: R.errors.length === 0,
      at: new Date().toISOString(),
      release: st.release,
      errors: R.errors,
      warns: R.warns,
      stats: Object.assign(st, { interactive: R.interactive, covered: R.covered, ignored: R.ignored || 0, renders: R.renders, errors: R.errors.length, warns: R.warns.length }),
      fnStates: R.fnStates,
      links: R.links,
      inventory: W.scopeInventory(),
      scope: W.scopeDiff()
    }, isProto ? { stage: 'prototype' } : {});
  }
})();
