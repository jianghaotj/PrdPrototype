// 源文件遍历：build.mjs 和 merge-comments.mjs 共用，保证两边读到的顺序一致。
import fs from 'node:fs';
import path from 'node:path';

export function natural(a, b) { return a.localeCompare(b, 'zh-CN', { numeric: true }); }
/* 递归列出目录下的 .js 文件，按自然顺序（P2 排在 P10 之前） */
export function walkJs(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const name of fs.readdirSync(dir).sort(natural)) {
    const f = path.join(dir, name);
    const st = fs.statSync(f);
    if (st.isDirectory()) out.push(...walkJs(f));
    else if (/\.js$/i.test(name)) out.push(f);
  }
  return out;
}
