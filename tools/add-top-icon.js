/* 往图标库追加「回到顶部」箭头图标（不改动自动生成脚本）。 */
const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '../utils/icons.js');
const icons = require(file);

const COLORS = {
  ink: '#17211d', dark: '#000000', green: '#16a377', white: '#ffffff',
  muted: '#5d6a65', faint: '#9aa6a1', red: '#ff5f7a', danger: '#e2564d'
};
function uri(color, filled) {
  const fillAttr = filled ? 'fill="' + color + '" stroke="none"' : 'fill="none" stroke="' + color + '"';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" ' + fillAttr +
    ' stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12 19V5M6 11l6-6 6 6"/></svg>';
  return 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64');
}
const variants = {};
Object.keys(COLORS).forEach(function (k) { variants[k] = uri(COLORS[k], false); });
variants.solidRed = uri(COLORS.red, true);
variants.solidWhite = uri(COLORS.white, true);
icons.top = variants;

const out = '/* 自动生成：由 wallpaper-app/index.html 的 SVG symbol 提取，请勿手改。 */\n' +
  'module.exports = ' + JSON.stringify(icons) + ';\n';
fs.writeFileSync(file, out, 'utf8');
console.log('已追加 top 图标，图标总数', Object.keys(icons).length);
