/* 验证云端今日图下载 raw 是真 UHD 4K（修复详情页标 3.5MB 却存 327KB 的问题） */
const Module = require('module');
const origLoad = Module._load;

global.wx = { getStorageSync: () => '', setStorageSync: () => {}, request: () => {} };

const row = {
  slot: 0, wall_id: 'bing-20261129', title: '滑移中的斯凯岛', subtitle: '斯凯岛',
  date_text: '2026.11.30',
  thumb_url: 'https://cn.bing.com/th?id=OHR.QuiraingSkye_ZH-CN0793055710_1920x1080.jpg',
  full_url: 'https://cn.bing.com/th?id=OHR.QuiraingSkye_ZH-CN0793055710_1920x1080.jpg',
  raw_url: 'https://cn.bing.com/th?id=OHR.QuiraingSkye_ZH-CN0793055710_UHD.jpg'
};

Module._load = function (req, parent, isMain) {
  if (req.indexOf('./cloud') >= 0 && parent && /bing\.js$/.test(parent.filename || '')) {
    return {
      cloud: {
        database: {
          from: function () {
            return {
              select: function () {
                return {
                  order: function () {
                    return { limit: function () { return Promise.resolve({ data: [row] }); } };
                  }
                };
              }
            };
          }
        }
      }
    };
  }
  return origLoad.apply(this, arguments);
};

const b = require('../utils/bing');

(async function () {
  let pass = 0, total = 0;
  function check(name, cond, extra) {
    total++;
    if (cond) { pass++; console.log('  ✓ ' + name + (extra ? ' (' + extra + ')' : '')); }
    else console.log('  ✗ ' + name + (extra ? ' (' + extra + ')' : ''));
  }

  const live = await b.dailyLive(8);
  const it = live[0];
  console.log('=== fromCloudRow 产出 ===');
  console.log('title:', it && it.title);
  console.log('raw  :', it && it.raw);
  console.log('origin:', it && it.origin);
  console.log('w x h:', it && (it.w + 'x' + it.h), 'bytes:', it && it.bytes);
  console.log('');
  console.log('=== 断言 ===');
  check('取到云端今日图', !!it);
  check('raw 是 UHD 4K 链接', !!(it && /_UHD\.jpg$/.test(it.raw)), it && it.raw);
  check('raw 不是 1920x1080', !(it && /_1920x1080\.jpg/.test(it.raw)));
  check('origin 仍是 1080p（预览用，合理）', !!(it && /_1920x1080\.jpg/.test(it.origin)));
  check('元数据是 4K 3840x2160', !!(it && it.w === 3840 && it.h === 2160));
  check('元数据 bytes 约 3.5MB', !!(it && it.bytes > 3500000), it && String(it.bytes));

  // 下载候选顺序 raw 在前
  const candidates = [];
  ['raw', 'origin'].forEach(function (key) {
    const u = it && it[key];
    if (u && String(u).indexOf('http') === 0 && candidates.indexOf(u) < 0) candidates.push(u);
  });
  check('下载候选第一位是 UHD 4K', !!(candidates[0] && /_UHD\.jpg$/.test(candidates[0])), candidates[0]);

  console.log('');
  console.log('结果：' + pass + '/' + total + ' 通过');
  process.exit(pass === total ? 0 : 1);
})();
