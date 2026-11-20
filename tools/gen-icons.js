/* 从 H5 的 index.html 提取 SVG symbol，生成小程序可用的 base64 data URI 图标库。
 * 形状与 H5 完全一致；为每个图标生成多种颜色变体，供普通/选中/白色场景切换。 */
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '../../wallpaper-app/index.html'), 'utf8');
const symbolRe = /<symbol id="i-([\w-]+)" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/g;

const COLORS = {
  ink: '#17211d',    // 默认深色
  dark: '#000000',   // tab 默认黑
  green: '#16a377',  // 选中绿
  white: '#ffffff',  // 图片上/深色底
  muted: '#5d6a65',  // 次要灰
  faint: '#9aa6a1',  // 占位灰
  red: '#ff5f7a',    // 收藏红
  danger: '#e2564d'  // 危险红
};

function svgDataUri(inner, viewBox, color, filled) {
  const fillAttr = filled ? 'fill="' + color + '" stroke="none"' : 'fill="none" stroke="' + color + '"';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + viewBox + '" ' + fillAttr +
    ' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
  return 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64');
}

const out = {};
let m;
while ((m = symbolRe.exec(html))) {
  const name = m[1];
  const viewBox = m[2];
  let inner = m[3].trim();
  const variants = {};
  Object.keys(COLORS).forEach(function (key) {
    variants[key] = svgDataUri(inner, viewBox, COLORS[key], false);
  });
  // 实心变体：心形收藏态用（把 path 填色）
  variants.solidRed = svgDataUri(inner, viewBox, COLORS.red, true);
  variants.solidWhite = svgDataUri(inner, viewBox, COLORS.white, true);
  out[name] = variants;
}

const header = '/* 自动生成：由 wallpaper-app/index.html 的 SVG symbol 提取，请勿手改。 */\n';
fs.writeFileSync(path.join(__dirname, '../utils/icons.js'), header + 'module.exports = ' + JSON.stringify(out, null, 0) + ';\n', 'utf8');
console.log('生成图标', Object.keys(out).length, '个:', Object.keys(out).join(', '));
