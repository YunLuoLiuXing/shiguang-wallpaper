# -*- coding: utf-8 -*-
"""从必应官方 API 拉取最新每日壁纸，重建小程序内置快照（今日推荐实时化兜底）。

真机游客 appId 无法配置 request 合法域名，wx.request 外链必被拦，运行时实时拉取不可行。
因此把「最新」预先打包进快照：真机重新编译后即可看到当天图，无需联网。

只更新每日图相关（bing-snapshot.js / 每日缩略图 / 每日原图 meta），
主题板块 spot-* 与封面 COVERS 保持原样，不动分类数据。

生成：
- utils/bing-snapshot.js   每日图元数据（15 张）
- utils/local-images.js    仅替换 bing-* 缩略图，保留 spot-* 与 COVERS
- utils/image-meta.js      仅替换 OHR.* 每日图的真实尺寸/字节，保留 OBTQ.* 主题图
"""
import io, json, os, re, urllib.request, concurrent.futures, base64
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = {'User-Agent': 'Mozilla/5.0'}
API = 'https://www.bing.com/HPImageArchive.aspx?format=js&idx={idx}&n=8&mkt=zh-CN'
N = 15


def fetch(url, timeout=40):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read()


def hash8(text):
    value = 5381
    for ch in text:
        value = ((value * 33) ^ ord(ch)) & 0xFFFFFFFF
    return ('00000000' + format(value, 'x'))[-8:]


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


def load_js_assign(path, var):
    """从 `const VAR = <json>;` 中提取对象"""
    text = open(path, encoding='utf-8').read()
    m = re.search(r'const\s+' + var + r'\s*=\s*(\{.*?\});', text, re.S)
    return json.loads(m.group(1)), text


def main():
    # 必应 API 单次最多 8 张，按 idx 分页直到够 N 张
    images = []
    seen_key = set()
    for idx in (0, 8, 16):
        obj = json.loads(fetch(API.format(idx=idx)).decode('utf-8'))
        batch = obj.get('images', [])
        if not batch:
            break
        for im in batch:
            k = str(im.get('urlbase', '')).replace('/th?id=', '')
            if k and k not in seen_key:
                seen_key.add(k)
                images.append(im)
        if len(images) >= N:
            break
    images = images[:N]
    if not images:
        raise SystemExit('必应 API 未返回图片')

    daily = []
    for im in images:
        key = str(im.get('urlbase', '')).replace('/th?id=', '')
        if not key:
            continue
        daily.append({
            'id': 'bing-' + hash8(key),
            'date': im.get('startdate', ''),
            'title': im.get('title', ''),
            'copyright': im.get('copyright', ''),
            'urlbase': key,
            'link': im.get('copyrightlink', '') or im.get('link', ''),
            'source': 'bing',
        })
    print('拉取每日图', len(daily), '张；最新', daily[0]['date'], daily[0]['title'])

    # ---- 并发下载缩略图 + 原图 ----
    def thumb_job(i_d):
        i, d = i_d
        url = 'https://www.bing.com/th?id=' + d['urlbase'] + '_480x800.jpg'
        size = (480, 800) if i == 0 else (210, 374)
        q = 42 if i == 0 else 34
        try:
            return d['id'], to_thumb(fetch(url), size, q)
        except Exception as e:
            print('  缩略图失败', d['date'], repr(e))
            return d['id'], None

    def raw_job(d):
        url = 'https://www.bing.com/th?id=' + d['urlbase'] + '_UHD.jpg'
        try:
            data = fetch(url, 60)
            im = Image.open(io.BytesIO(data))
            return d['urlbase'], {'w': im.size[0], 'h': im.size[1], 'b': len(data)}
        except Exception as e:
            print('  原图失败', d['date'], repr(e))
            return d['urlbase'], None

    new_thumbs = {}
    new_meta = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        for key, val in ex.map(thumb_job, list(enumerate(daily))):
            if val:
                new_thumbs[key] = val
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        for key, val in ex.map(raw_job, daily):
            if val:
                new_meta[key] = val
    print('缩略图成功', len(new_thumbs), '/', len(daily), '；原图 meta 成功', len(new_meta), '/', len(daily))

    # ---- 写 bing-snapshot.js ----
    with open(os.path.join(ROOT, 'utils', 'bing-snapshot.js'), 'w', encoding='utf-8') as f:
        f.write('/* 自动生成：必应每日壁纸最新快照（%d 张）。请勿手改。 */\n' % len(daily))
        f.write('module.exports = ' + json.dumps(daily, ensure_ascii=False) + ';\n')

    # ---- 合并 local-images.js：替换 bing-*，保留 spot-* 与 COVERS ----
    walls, _ = load_js_assign(os.path.join(ROOT, 'utils', 'local-images.js'), 'WALLPAPERS')
    covers, _ = load_js_assign(os.path.join(ROOT, 'utils', 'local-images.js'), 'COVERS')
    for k in list(walls.keys()):
        if k.startswith('bing-'):
            del walls[k]
    walls.update(new_thumbs)
    with open(os.path.join(ROOT, 'utils', 'local-images.js'), 'w', encoding='utf-8') as f:
        f.write('/* 自动生成：必应壁纸缩略图 + 分类封面 base64（预览/卡片兜底）。请勿手改。 */\n')
        f.write('const WALLPAPERS = ' + json.dumps(walls, ensure_ascii=False) + ';\n')
        f.write('const COVERS = ' + json.dumps(covers, ensure_ascii=False) + ';\n')
        f.write('module.exports = { WALLPAPERS: WALLPAPERS, COVERS: COVERS };\n')

    # ---- 合并 image-meta.js：替换 OHR.*，保留 OBTQ.* ----
    # 现有文件是 JS 对象字面量： "KEY": { w: N, h: N, b: N }（键有引号、值键无引号）
    meta_text = open(os.path.join(ROOT, 'utils', 'image-meta.js'), encoding='utf-8').read()
    meta = {}
    for m in re.finditer(r'"([^"]+)"\s*:\s*\{\s*w:\s*(\d+)\s*,\s*h:\s*(\d+)\s*,\s*b:\s*(\d+)\s*\}', meta_text):
        meta[m.group(1)] = {'w': int(m.group(2)), 'h': int(m.group(3)), 'b': int(m.group(4))}
    for k in list(meta.keys()):
        if k.startswith('OHR.'):
            del meta[k]
    for k, v in new_meta.items():
        meta[k] = v
    meta_lines = []
    for k in sorted(meta.keys()):
        v = meta[k]
        meta_lines.append('  "%s": { w: %d, h: %d, b: %d },' % (k, v['w'], v['h'], v['b']))
    with open(os.path.join(ROOT, 'utils', 'image-meta.js'), 'w', encoding='utf-8') as f:
        f.write('/* 自动生成：每张壁纸下载原图（raw）的真实像素尺寸与文件大小，请勿手改。 */\n')
        f.write('module.exports = {\n' + '\n'.join(meta_lines) + '\n};\n')

    print('完成。local-images.js %dKB' % (os.path.getsize(os.path.join(ROOT, 'utils', 'local-images.js')) // 1024))
    print('缩略图总数', len(walls), '封面', len(covers), 'meta', len(meta))
    print('最新 5 张日期:', [d['date'] for d in daily[:5]])


if __name__ == '__main__':
    main()
