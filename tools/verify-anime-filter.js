/* 验证手机板块动漫图过滤关键词表：准确剔除二次元擦边图，且不误伤正常壁纸。
   关键词同时用于 tools/fetch-wallpaper-sites.py（构建期快照）与
   utils/wallpaper-sites-live.js（真机实时 parseHui），两处必须保持一致。 */

const KW = [
  '动漫', '少女', '女孩', '美少女', '二次元', '虚拟主播', '萝莉',
  '绝区零', '鸣潮', '原神', '崩坏', 'overlord', '骨傲天', 'hololive',
  '女仆装', '长筒袜', '猫娘', '狐娘'
];
function isAnime(title) {
  const t = String(title || '').toLowerCase();
  return KW.some(function (k) { return t.indexOf(k) >= 0; });
}

const cases = [
  // 应剔除：二次元/动漫少女插画
  ['动漫 女孩 水宫枢 Hololive 虚拟主播 白色', true],
  ['薇薇安 绝区零 仰卧 尖耳朵 红色眼眸 长发', true],
  ['骨傲天 Overlord 动漫少女 女仆装 露普斯蕾琪娜', true],
  ['鸣潮 游戏少女 辛 朔明 古风 油纸伞 桃花', true],
  ['蕾琪拉 动漫 少女 独立虚拟主播 长筒袜 粉色', true],
  ['桐崎桐花 虚拟主播 动漫 少女 校服 恶魔 翅膀', true],
  ['绝区零 艾莉亚 南宫羽 桑娜 女学生 双色头发', true],
  // 应保留：正常壁纸（风景 / 卡通动物 / 科幻场景 / 微距 / 插画风景）
  ['金门大桥 日落 海岸 摄影 风景 桥梁 天空', false],
  ['黄色 简洁 兔子 卡通 可爱', false],
  ['幻景 云朵 日出 日落 天空 星辰 银河', false],
  ['静物 树叶 书籍 圣杯 水果 棕色', false],
  ['马拉松 游戏美术 游戏角色 科幻 行星 未来风格', false],
  ['青蛙 树莓 蘑菇 微距 自然 绿色 护眼', false],
  ['美术作品 插画 数字绘画 风景 日光 电塔 飞鸟', false],
  ['龙 中国建筑 云 中国龙 艺术 电脑壁纸', false]
];

let pass = 0, total = cases.length + 1;   // +1：快照残留检查
cases.forEach(function (c) {
  const got = isAnime(c[0]);
  const ok = got === c[1];
  if (ok) pass++;
  console.log((ok ? '  ✓ ' : '  ✗ ') + (c[1] ? '[剔除] ' : '[保留] ') + c[0]);
});

// 快照数据复核：确认构建期快照已无动漫图
const SNAPSHOT = require('../utils/wallpaper-sites');
const items = SNAPSHOT.items();
const leftover = items.filter(function (x) { return isAnime(x.title); });
console.log('');
console.log('快照总数:', items.length, '| 快照残留动漫图:', leftover.length);
if (leftover.length === 0) pass++;

console.log('结果：' + pass + '/' + total + ' 通过');
process.exit(pass === total ? 0 : 1);
