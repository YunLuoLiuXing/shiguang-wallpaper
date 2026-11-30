# -*- coding: utf-8 -*-
"""抓取「壁纸湖」与「壁纸汇」两站公开图片直链，交叉混排生成手机分类数据。

  壁纸湖 bizihu.com/MORE.html —— 图片真链在 img 的 data-original（多为 zhimg.com 竖屏大图）
  壁纸汇 bizhihui.com        —— 缩略图 xxx-pcthumbs，去掉后缀为大图（panlai.com）

按「3 张壁纸湖 + 1 张壁纸汇」交替穿插，不分区。默认取 60 张。
运行： python tools/fetch-wallpaper-sites.py
产出： utils/wallpaper-sites.js
"""
import html
import json
import os
import re
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "utils", "wallpaper-sites.js")
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 Chrome/120 Safari/537.36"}
TOTAL = 60
MIX_RATIO = 3  # 每 3 张壁纸湖插 1 张壁纸汇

# 非壁纸内容黑名单（图床 URL 里的图片 hash）：推广海报 / 二维码 / 表情包 / 带文字截图。
# 这些是壁纸湖 MORE.html 里混在壁纸中的广告与梗图，按 hash 过滤，命中即跳过。
BAD_HASHES = {
    "c09f0bc45b3f1d09bb053c266874af06",  # 壁纸盲盒推广海报（带小程序二维码）
    "afda5063b78e0864af43c9ebb7a2f8f8",  # 带 "the end" 文字的游戏插画截图
    "0f335f2676f4e3bd9bb3845f91819d33",  # 彩色表情包
    "9c235aecd0eb70340a5d8d9e7b13f1e5",  # 游戏角色海报（带 HERO 文字）
    "b92fa7adf81195c8d65e6239c0fd7419",  # 足球比赛抓拍（非壁纸）
    "672aaca1101fe06f3c243f310cd87f5c",  # 带 "leap into joy" 标语的图
}

# 动漫 / 二次元少女插画关键词：壁纸汇混进的角色壁纸（露骨、软色情擦边），按标题剔除。
# 注意不要放"插画/卡通/游戏/美术"等宽泛词，会误伤风景、卡通动物、科幻场景等正常壁纸。
ANIME_KEYWORDS = (
    "动漫", "少女", "女孩", "美少女", "二次元", "虚拟主播", "萝莉",
    "绝区零", "鸣潮", "原神", "崩坏", "Overlord", "骨傲天", "Hololive",
    "女仆装", "长筒袜", "猫娘", "狐娘",
)


def is_anime(title):
    t = (title or "").lower()
    return any(k.lower() in t for k in ANIME_KEYWORDS)


def get(url, timeout=30):
    return urllib.request.urlopen(
        urllib.request.Request(url, headers=UA), timeout=timeout
    ).read().decode("utf-8", "ignore")


def fetch_bizihu():
    raw = get("https://bizihu.com/MORE.html")
    urls = re.findall(r"data-original=[\"']([^\"']+)", raw, re.I)
    seen, out = set(), []
    for u in urls:
        if not (u.startswith("http") and u != "{link}" and u not in seen):
            continue
        if any(h in u for h in BAD_HASHES):
            continue
        seen.add(u)
        out.append(u)
    return out


def fetch_bizhihui():
    raw = get("https://www.bizhihui.com/")
    pat = (r"<a[^>]*href=[\"']([^\"']+)[\"'][^>]*>\s*"
           r"<img[^>]*src=[\"']([^\"']*?-pcthumbs)[\"'][^>]*alt=[\"']([^\"']*)[\"']")
    seen, out = set(), []
    for href, img, alt in re.findall(pat, raw, re.I | re.S):
        if img in seen:
            continue
        seen.add(img)
        title = re.sub(r"\s*4K壁纸\s*$", "", html.unescape(alt).strip()).strip()
        if is_anime(title):
            continue
        out.append({"t": (title or "壁纸汇 精选壁纸")[:40],
                    "thumb": img, "raw": img.replace("-pcthumbs", ""), "link": href})
    return out


def build():
    print("拉取壁纸湖 ...", flush=True)
    zhi = fetch_bizihu()
    print("  %d 张" % len(zhi), flush=True)
    print("拉取壁纸汇 ...", flush=True)
    bzh = fetch_bizhihui()
    print("  %d 张" % len(bzh), flush=True)

    mixed, zi, bi = [], 0, 0
    while len(mixed) < TOTAL and (zi < len(zhi) or bi < len(bzh)):
        for _ in range(MIX_RATIO):
            if zi < len(zhi):
                mixed.append({"src": "bizihu", "url": zhi[zi],
                              "t": "壁纸湖 · 唯美精选 %02d" % (zi + 1)})
                zi += 1
            if len(mixed) >= TOTAL:
                break
        if bi < len(bzh):
            b = bzh[bi]
            mixed.append({"src": "bizhihui", "url": b["raw"], "thumb": b["thumb"],
                          "t": b["t"], "link": b["link"]})
            bi += 1

    items = []
    for i, x in enumerate(mixed):
        url, thumb = x["url"], x.get("thumb") or x["url"]
        label = "壁纸湖" if x["src"] == "bizihu" else "壁纸汇"
        site = ("https://bizihu.com/MORE.html" if x["src"] == "bizihu"
                else "https://www.bizhihui.com/")
        items.append({
            "id": "ws-" + str(i),
            "title": x["t"],
            "subtitle": label + " · 网络壁纸",
            "copyright": site + " · 网络图片，版权归原作者",
            "date": "", "dateText": "",
            "thumb": thumb, "thumbRaw": thumb, "raw": url, "full": url, "origin": url,
            "source": "wallpapersite", "link": x.get("link") or site,
            "_site": label, "_kind": "site", "w": 0, "h": 0
        })

    js = ("/* 手机分类 · 壁纸湖 + 壁纸汇 交叉混排网络壁纸\n"
          " * 由 tools/fetch-wallpaper-sites.py 生成，勿手工编辑。\n"
          " * 图片来自 bizihu.com 与 bizhihui.com 公开直链，前端直接加载网络地址。\n"
          " */\nconst ITEMS = " +
          json.dumps(items, ensure_ascii=False, separators=(",", ":")) +
          ";\n\nfunction items() { return ITEMS; }\n"
          "module.exports = { items: items, ITEMS: ITEMS };\n")
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(js)
    print("写出 %s：%d 张（壁纸湖 %d / 壁纸汇 %d），%.0f KB" % (
        OUT, len(items), sum(1 for x in mixed if x["src"] == "bizihu"),
        sum(1 for x in mixed if x["src"] == "bizhihui"),
        len(js.encode("utf-8")) / 1024), flush=True)


if __name__ == "__main__":
    build()
