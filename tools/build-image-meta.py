# -*- coding: utf-8 -*-
"""抓取每张壁纸「下载原图」(raw) 的真实像素尺寸与文件大小，生成 utils/image-meta.js。
   只读 64KB 头部 + HEAD 请求，不整张下载。"""
import json
import os
import struct
import subprocess
import urllib.request
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'}


def load_snapshots():
    code = ("const d=require('./utils/bing-snapshot');"
            "const s=require('./utils/spotlight-snapshot');"
            "console.log(JSON.stringify({d:d,s:s}));")
    out = subprocess.check_output(['node', '-e', code], cwd=ROOT)
    return json.loads(out.decode('utf-8'))


def raw_url(kind, key):
    if kind == 'daily':
        return 'https://www.bing.com/th?id=' + key + '_UHD.jpg'
    return 'https://cn.bing.com/th?id=' + key + '&rs=2&c=1&qlt=100'


def jpeg_size(data):
    i = 2
    n = len(data)
    while i < n - 9:
        if data[i] != 0xFF:
            i += 1
            continue
        m = data[i + 1]
        if m in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
            h = struct.unpack('>H', data[i + 5:i + 7])[0]
            w = struct.unpack('>H', data[i + 7:i + 9])[0]
            return w, h
        if m == 0xD8 or m == 0xD9 or 0xD0 <= m <= 0xD7:
            i += 2
            continue
        if i + 4 > n:
            break
        ln = struct.unpack('>H', data[i + 2:i + 4])[0]
        if ln < 2:
            break
        i += 2 + ln
    return None, None


def probe(job):
    kind, key = job
    url = raw_url(kind, key)
    size = None
    dims = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, method='HEAD', headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                cl = r.headers.get('Content-Length')
                if cl:
                    size = int(cl)
            break
        except Exception:
            if attempt == 2:
                break
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                head = r.read(65536)
            dims = jpeg_size(head)
            if dims[0]:
                break
        except Exception:
            dims = dims or (None, None)
    return key, {'w': dims[0], 'h': dims[1], 'b': size}


def main():
    snaps = load_snapshots()
    jobs = []
    for rec in snaps['d']:
        if rec.get('urlbase'):
            jobs.append(('daily', rec['urlbase']))
    for cat, rows in snaps['s'].items():
        for row in rows:
            if row.get('p'):
                jobs.append(('spot', row['p']))

    seen = set()
    uniq = []
    for j in jobs:
        if j[1] not in seen:
            seen.add(j[1])
            uniq.append(j)

    print('待抓取 %d 张原图元数据' % len(uniq))
    meta = {}
    done = 0
    with ThreadPoolExecutor(max_workers=10) as ex:
        for key, info in ex.map(probe, uniq):
            done += 1
            meta[key] = info
            if done % 20 == 0:
                print('  ... %d/%d' % (done, len(uniq)))

    ok = [v for v in meta.values() if v['w'] and v['b']]
    print('成功 %d/%d' % (len(ok), len(meta)))
    if ok:
        print('尺寸示例: %s' % json.dumps({k: meta[k] for k in list(meta)[:3]}, ensure_ascii=False))
        print('大小范围: %.2fMB ~ %.2fMB' % (min(v['b'] for v in ok) / 1048576.0, max(v['b'] for v in ok) / 1048576.0))

    lines = ['/* 自动生成：每张壁纸下载原图（raw）的真实像素尺寸与文件大小，请勿手改。 */',
             'module.exports = {']
    for key in sorted(meta):
        v = meta[key]
        if not v['w']:
            continue
        lines.append('  %s: { w: %d, h: %d, b: %d },' % (json.dumps(key), v['w'], v['h'], v['b'] or 0))
    lines.append('};')
    out = os.path.join(ROOT, 'utils', 'image-meta.js')
    with open(out, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    print('已写入 %s' % out)


if __name__ == '__main__':
    main()
