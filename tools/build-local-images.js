/* 把必应壁纸缩略图 + 主题封面下载并转为 base64 内联模块。
 * 产物：utils/local-images.js —— 预览环境（拦截外链）用它显示图片，真机仍走联网高清。
 * 运行：node tools/build-local-images.js  （需要 curl，走系统代理） */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SNAP = require(path.join(ROOT, 'utils/bing-snapshot.js'));
const { CATEGORIES } = require(path.join(ROOT, 'utils/categories.js'));
const TMP = path.join(__dirname, '_imgcache');

function download(url, dest) {
  execFileSync('curl', ['-s', '-L', '--max-time', '30', '-o', dest, url], { stdio: 'ignore' });
  const buf = fs.readFileSync(dest);
  // 必应 404 会返回一张 1192 字节的小占位图；过小的视为失败
  if (buf.length < 2000) throw new Error('bad image: ' + url + ' (' + buf.length + ' bytes)');
  return 'data:image/jpeg;base64,' + buf.toString('base64');
}

if (!fs.existsSync(TMP)) fs.mkdirSync(TMP, { recursive: true });

const wallMap = Object.create(null);
console.log('下载壁纸缩略图', SNAP.length, '张…');
SNAP.forEach(function (item, i) {
  // 首图（hero 沉浸大图）用竖版 480x800；其余往期缩略图用横版 640x360（列表是裁切显示，视觉无损，体积减半）
  const size = i === 0 ? '480x800' : '640x360';
  const url = 'https://www.bing.com/th?id=' + item.urlbase + '_' + size + '.jpg';
  try {
    wallMap[item.urlbase] = download(url, path.join(TMP, 'w' + i + '.jpg'));
    console.log('  [' + (i + 1) + '/' + SNAP.length + ']', item.title, (wallMap[item.urlbase].length / 1024 | 0) + 'KB(b64)');
  } catch (e) {
    console.log('  失败', item.urlbase, e.message);
  }
});

const coverMap = Object.create(null);
const covers = CATEGORIES.filter(function (c) { return !!c.cover; });
console.log('下载主题封面', covers.length, '张…');
covers.forEach(function (c, i) {
  // 用较小的 220x160 尺寸控制体积（分类卡片足够清晰）
  const url = c.cover.replace(/w=\d+/, 'w=220').replace(/h=\d+/, 'h=160');
  try {
    coverMap[c.cover] = download(url, path.join(TMP, 'c' + i + '.jpg'));
    console.log('  [' + (i + 1) + '/' + covers.length + ']', c.name, (coverMap[c.cover].length / 1024 | 0) + 'KB(b64)');
  } catch (e) {
    console.log('  失败', c.name, e.message);
  }
});

const out = '/* 自动生成：必应壁纸缩略图 + 主题封面的本地 base64（预览环境拦截外链时兜底）。请勿手改。 */\n' +
  'const WALLPAPERS = ' + JSON.stringify(wallMap) + ';\n' +
  'const COVERS = ' + JSON.stringify(coverMap) + ';\n' +
  'module.exports = { WALLPAPERS: WALLPAPERS, COVERS: COVERS };\n';
const dest = path.join(ROOT, 'utils/local-images.js');
fs.writeFileSync(dest, out, 'utf8');
console.log('生成', dest, (fs.statSync(dest).size / 1024 | 0) + 'KB');
console.log('壁纸', Object.keys(wallMap).length, '/ 封面', Object.keys(coverMap).length);

// 清理临时图片
fs.readdirSync(TMP).forEach(function (f) { try { fs.unlinkSync(path.join(TMP, f)); } catch (e) {} });
try { fs.rmdirSync(TMP); } catch (e) {}
