W.page({
  id: 'C01', end: 'web', group: '客户', title: '客户列表',
  goal: '销售查找和维护自己负责的客户，新建客户时校验手机号唯一。',
  match: '#page-customers',
  enter: [{ js: "showPage('customers')" }],
  states: [
    { id: 'list', label: '列表', when: '点击侧边导航“客户列表”或工作台“待跟进”' },
    { id: 'new', label: '新建客户', when: '点击“新建客户”', layer: 'modal', enter: [{ click: '#btn-new' }], match: '#modal-new' }
  ],
  fns: [
    {
      id: 'filter', name: '搜索与等级筛选', sel: '#kw, #level',
      desc: '搜索框按客户名称或手机号模糊匹配，回车或停止输入 300 毫秒后查询；等级下拉与搜索条件同时生效。',
      fields: [
        { key: 'kw', name: '关键词', type: '文本', required: false, rule: '匹配客户名称或手机号后 4 位' },
        { key: 'level', name: '客户等级', type: '枚举', required: false, options: ['全部等级', 'A 类', 'B 类', 'C 类'], rule: '默认全部等级' }
      ],
      ac: [
        { pre: '列表中有名称含“华盛”的 2 个客户', act: '在搜索框输入“华盛”', expect: '表格只留下名称含“华盛”的 2 行' },
        { pre: '列表中既有 A 类也有 B 类客户', act: '在等级下拉选择“A 类”', expect: '表格只显示等级为“A 类”的客户' }
      ],
      src: '需求材料'
    },
    {
      id: 'create', name: '新建客户入口', sel: '#btn-new',
      desc: '点击后打开新建客户弹窗。',
      ac: { pre: '客户列表已打开', act: '点击“新建客户”', expect: '弹出“新建客户”弹窗，客户名称和手机号为空，等级默认“C 类”' },
      src: '需求材料'
    },
    {
      id: 'table', name: '客户表格', sel: '#customer-table',
      desc: '显示本人负责的客户（主管看本团队），按创建时间倒序，每页 20 条。“编辑”打开与新建相同的弹窗并带入数据。',
      fields: [
        { key: 'name', name: '客户名称', type: '文本', rule: '完整显示，超过 20 字省略' },
        { key: 'phone', name: '手机号', type: '文本', rule: '中间 4 位脱敏' },
        { key: 'level', name: '等级', type: '枚举', options: ['A 类', 'B 类', 'C 类'] },
        { key: 'owner', name: '负责人', type: '文本', rule: '客户当前负责销售' }
      ],
      empty: '显示“暂无客户”，并提供“新建客户”按钮',
      ac: { pre: '本人负责 3 个客户', act: '打开客户列表', expect: '表格显示 3 行，手机号中间 4 位显示为“****”，按创建时间倒序' },
      src: '需求材料'
    },
    {
      id: 'form', name: '新建客户表单', sel: '#modal-new .modal',
      desc: '填写客户名称、手机号和等级后保存，保存成功后关闭弹窗并刷新列表。',
      fields: [
        { key: 'name', name: '客户名称', type: '文本', required: true, rule: '2–50 字' },
        { key: 'phone', name: '手机号', type: '文本', required: true, rule: '11 位手机号；同一公司内唯一' },
        { key: 'level', name: '客户等级', type: '枚举', required: false, options: ['A 类', 'B 类', 'C 类'], def: 'C 类' }
      ],
      errors: ['手机号已存在：提示“该手机号已是 xx 的客户”，不允许保存', '保存失败：保留填写内容并提示重试'],
      ac: [
        { pre: '新建客户弹窗已打开，手机号 13800001111 已属于客户“华盛科技”', act: '填写名称“新客户”、手机号 13800001111 后点击保存', expect: '不保存，提示“该手机号已是 华盛科技 的客户”' },
        { pre: '新建客户弹窗已打开', act: '填写名称“新客户”、手机号 13800002222 后点击保存', expect: '弹窗关闭，客户列表新增“新客户”一行' }
      ],
      src: '需求材料'
    }
  ]
});
