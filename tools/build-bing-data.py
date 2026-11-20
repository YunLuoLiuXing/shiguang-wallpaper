# -*- coding: utf-8 -*-
"""从原 H5 工程恢复必应图源：真实必应每日壁纸 + 16 个真实主题分类(157 张)。
生成：
- utils/bing-snapshot.js     : 24 张必应每日壁纸元数据
- utils/spotlight-snapshot.js: 16 类 157 张必应主题图（key 与分类一一对应）
- utils/categories.js        : 16 个真实分类（名称/数量/封面/描述）
- utils/local-images.js      : 内嵌 base64 缩略图（预览/卡片必有图）
图片直链均为必应官方：
- 每日图 raw = th?id=KEY_UHD.jpg（实测 3840x2160 / 3.3MB）
- 主题图 raw = cn.bing.com/th?id=KEY&rs=2&c=1（实测 3840x2160 / 0.84MB）
"""
import io, json, os, re, urllib.request, concurrent.futures, base64
from PIL import Image

H5 = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), '..', 'wallpaper-app')
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

UA = {'User-Agent': 'Mozilla/5.0'}


def load_js_assign(path, var):
    text = open(path, encoding='utf-8').read()
    i = text.index('=')
    j = text.rindex(';')
    return json.loads(text[i + 1:j].strip())


def fetch(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40).read()


def to_thumb(data, size, quality):
    im = Image.open(io.BytesIO(data)).convert('RGB')
    w, h = im.size
    tr = size[0] / size[1]
    cr = w / h
    if cr > tr:
        nw = int(h * tr); left = (w - nw) // 2; im = im.crop((left, 0, left + nw, h))
    else:
        nh = int(w / tr); top = (h - nh) // 2; im = im.crop((0, top, w, top + nh))
    im = im.resize(size, Image.LANCZOS)
    buf = io.BytesIO(); im.save(buf, 'JPEG', quality=quality, optimize=True)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode('ascii')


def hash8(text):
    value = 5381
    for ch in text:
        value = ((value * 33) ^ ord(ch)) & 0xFFFFFFFF
    return ('00000000' + format(value, 'x'))[-8:]


def main():
    daily = load_js_assign(os.path.join(H5, 'js', 'bing-snapshot.js'), 'BING_SNAPSHOT')
    spot = load_js_assign(os.path.join(H5, 'js', 'spotlight-snapshot.js'), 'SPOTLIGHT_SNAPSHOT')
    meta = json.load(open(os.path.join(H5, 'data', 'categories-meta.json'), encoding='utf-8'))['items']

    # 原 H5 分类顺序（catalog.js）：16 类，与 spotlight key 一一对应
    order = ['nz', 'it', 'id', 'au', 'de', 'pt', 'life', 'fr', 'cl', 'br', 'ca', 'at', 'art', 'es', 'bo', 'england']
    names = {
        'nz': ('新西兰', '火山与峡湾', '#4c9f70'), 'it': ('意大利', '水城与海岸', '#b5763f'),
        'id': ('印度尼西亚', '海岛与梯田', '#3f8fa8'), 'au': ('澳大利亚', '雨林与红土', '#c07a3e'),
        'de': ('德国', '湖光与古堡', '#5f7fa8'), 'pt': ('葡萄牙', '亚速尔群岛', '#4a8c8c'),
        'life': ('生命', '野性生灵', '#a8763f'), 'fr': ('法国', '小镇与海岸', '#7a6fae'),
        'cl': ('智利', '荒漠与高原', '#b26a4a'), 'br': ('巴西', '高地与雨林', '#3f9c74'),
        'ca': ('加拿大', '极地与湖泊', '#4a7fb5'), 'at': ('奥地利', '阿尔卑斯', '#6b8fa8'),
        'art': ('艺术', '名画与人文', '#9a6a9c'), 'es': ('西班牙', '海岸与古城', '#c9803f'),
        'bo': ('玻利维亚', '高原与盐湖', '#8a7a5a'), 'england': ('英格兰', '庄园与都市', '#5a7a8c'),
    }
    # 封面：meta 按 index 与 order 对齐
    covers = {}
    for idx, key in enumerate(order):
        if idx < len(meta) and meta[idx].get('cover'):
            covers[key] = meta[idx]['cover']

    print('每日壁纸', len(daily), '张；主题分类', len(spot), '类；封面', len(covers), '个')

    # ---- 生成数据模块 ----
    daily_out = [{
        'id': d['id'], 'date': d.get('date', ''), 'title': d.get('title', ''),
        'copyright': d.get('copyright', ''), 'urlbase': d['urlbase'],
        'link': d.get('link', ''), 'source': 'bing',
    } for d in daily]

    spot_out = {}
    for key in order:
        rows = spot.get(key, [])
        spot_out[key] = [{'t': r['t'], 'p': r['p']} for r in rows]

    cats_out = []
    for idx, key in enumerate(order):
        name, desc, color = names[key]
        cats_out.append({
            'id': key, 'name': name, 'q': name, 'market': 'zh-CN', 'index': idx,
            'count': len(spot_out[key]), 'cover': covers.get(key, ''),
            'color': color, 'desc': desc,
        })

    with open(os.path.join(ROOT, 'utils', 'bing-snapshot.js'), 'w', encoding='utf-8') as f:
        f.write('/* 自动生成：必应每日壁纸真实历史快照（24 张）。请勿手改。 */\n')
        f.write('module.exports = ' + json.dumps(daily_out, ensure_ascii=False) + ';\n')

    with open(os.path.join(ROOT, 'utils', 'spotlight-snapshot.js'), 'w', encoding='utf-8') as f:
        f.write('/* 自动生成：必应 Spotlight 真实主题图（16 类 157 张）。请勿手改。 */\n')
        f.write('module.exports = ' + json.dumps(spot_out, ensure_ascii=False) + ';\n')

    with open(os.path.join(ROOT, 'utils', 'categories.js'), 'w', encoding='utf-8') as f:
        f.write('/* 自动生成：必应真实主题分类（16 类，名称/数量/封面均对应图源）。请勿手改。 */\n')
        f.write('const CATEGORIES = ' + json.dumps(cats_out, ensure_ascii=False) + ';\n')
        f.write('module.exports = { CATEGORIES };\n')

    # ---- 下载并生成 base64 缩略图 ----
    jobs = []  # (kind, key, url, size, quality)
    for i, d in enumerate(daily_out):
        size = (480, 800) if i == 0 else (210, 374)     # 首图(hero)用大图，保证首屏清晰
        q = 42 if i == 0 else 34
        jobs.append(('daily', d['id'], 'https://www.bing.com/th?id=' + d['urlbase'] + '_480x800.jpg', size, q))
    for key in order:
        for r in spot_out[key]:
            jobs.append(('spot', 'spot-' + hash8(r['p']), 'https://www.bing.com/th?id=' + r['p'] + '&w=480&h=800&rs=1&c=1', (140, 249), 28))
    for key, cover in covers.items():
        jobs.append(('cover', key, 'https://www.bing.com/th?id=' + cover + '&w=480&h=800&rs=1&c=1', (160, 120), 30))

    print('下载缩略图', len(jobs), '张…')
    walls, covs = {}, {}
    lock = {}

    def work(job):
        kind, key, url, size, q = job
        try:
            data = fetch(url)
            thumb = to_thumb(data, size, q)
            return job, thumb
        except Exception:
            return job, None

    done = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        for job, thumb in ex.map(work, jobs):
            if thumb:
                kind, key = job[0], job[1]
                if kind == 'cover':
                    covs[key] = thumb
                else:
                    walls[key] = thumb
                done += 1
    print('缩略图成功', done, '/', len(jobs))

    with open(os.path.join(ROOT, 'utils', 'local-images.js'), 'w', encoding='utf-8') as f:
        f.write('/* 自动生成：必应壁纸缩略图 + 分类封面 base64（预览/卡片兜底）。请勿手改。 */\n')
        f.write('const WALLPAPERS = ' + json.dumps(walls, ensure_ascii=False) + ';\n')
        f.write('const COVERS = ' + json.dumps(covs, ensure_ascii=False) + ';\n')
        f.write('module.exports = { WALLPAPERS: WALLPAPERS, COVERS: COVERS };\n')

    print('local-images.js: %dKB' % (os.path.getsize(os.path.join(ROOT, 'utils', 'local-images.js')) // 1024))
    print('合计壁纸缩略图', len(walls), '封面', len(covs))


if __name__ == '__main__':
    main()
