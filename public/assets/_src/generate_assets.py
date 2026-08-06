#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
EasyGame 美术资源生成器 (task #4 卡通动物萌系美术资源)

设计理念:
- 单一真源: 每个素材由一组 2D 图元 (椭圆/圆/圆角矩形/多边形/线性渐变) 描述,
  同一份场景同时导出 **SVG (矢量)** 与 **PNG (位图)**, 保证两种格式风格完全一致。
- 纯标准库: 仅用 zlib / struct 手写 PNG 编码器, 用超采样 (supersampling) 做抗锯齿光栅化,
  无任何第三方依赖, 可在最小 Python 环境复现。
- 风格: 卡通萌系、高饱和明亮、造型圆润, 面向 8-12 岁儿童, 内容安全友好。
- 授权: 全部图元由本脚本程序化自绘, 原创, 以 CC0 释出 (见 LICENSE.txt)。

运行:  python3 generate_assets.py
输出:  写入上级目录 public/assets/ 下的 *.svg / *.png
"""

import os
import zlib
import struct
import math

OUT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


# --------------------------------------------------------------------------- #
#  颜色工具
# --------------------------------------------------------------------------- #
def hexrgb(h):
    h = h.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


# 统一调色板 (高饱和 / 明亮 / 圆润友好)
C = {
    "fox":        "#FF8A3D",   # 狐狸主橙
    "fox_dark":   "#F2732A",   # 狐狸暗部橙
    "cream":      "#FFF3E0",   # 肚皮/耳内/尾尖 奶白
    "cheek":      "#FF7EB0",   # 腮红粉
    "eye":        "#43312B",   # 眼睛深棕
    "white":      "#FFFFFF",
    "nose":       "#5A4038",
    "sky_top":    "#7FD8FF",   # 天空上
    "sky_bot":    "#D9F6FF",   # 天空下
    "grass":      "#78D65A",   # 草地亮绿
    "grass_dk":   "#57BE3E",   # 草地暗绿
    "dirt":       "#D2965A",   # 泥土
    "dirt_dk":    "#B87C43",   # 泥土暗
    "pebble":     "#EBC79A",   # 小石子
    "rock":       "#B9C2CC",   # 石头
    "rock_dk":    "#98A3AE",
    "rock_hi":    "#D8DEE4",
    "cactus":     "#4FC46A",
    "cactus_dk":  "#37A551",
    "flower":     "#FF6FA5",
    "mush_cap":   "#FF5D5D",   # 蘑菇红帽
    "mush_cap_dk":"#E84444",
    "mush_dot":   "#FFF6F6",
    "mush_stem":  "#FFE7C2",
    "cloud":      "#FFFFFF",
    "cloud_sh":   "#E3F4FF",
    "sun":        "#FFD23F",
    "sun_hi":     "#FFE585",
    "sun_ray":    "#FFC61A",
}


# --------------------------------------------------------------------------- #
#  图元定义 —— 场景由一组 dict 组成, 顺序即绘制顺序 (后画的在上)
#  supported 't': 'ellipse','circle','rect','poly'
#  可选 'a' 透明度 0..1 (默认 1)
# --------------------------------------------------------------------------- #
def ellipse(cx, cy, rx, ry, fill, a=1.0):
    return {"t": "ellipse", "cx": cx, "cy": cy, "rx": rx, "ry": ry, "fill": fill, "a": a}


def circle(cx, cy, r, fill, a=1.0):
    return {"t": "ellipse", "cx": cx, "cy": cy, "rx": r, "ry": r, "fill": fill, "a": a}


def rrect(x, y, w, h, r, fill, a=1.0):
    return {"t": "rect", "x": x, "y": y, "w": w, "h": h, "r": r, "fill": fill, "a": a}


def poly(pts, fill, a=1.0):
    return {"t": "poly", "pts": pts, "fill": fill, "a": a}


# --------------------------------------------------------------------------- #
#  覆盖率测试 (点是否在图元内)
# --------------------------------------------------------------------------- #
def _inside(sh, px, py):
    t = sh["t"]
    if t == "ellipse":
        dx = (px - sh["cx"]) / sh["rx"]
        dy = (py - sh["cy"]) / sh["ry"]
        return dx * dx + dy * dy <= 1.0
    if t == "rect":
        # 圆角矩形 SDF
        hw = sh["w"] / 2.0
        hh = sh["h"] / 2.0
        cx = sh["x"] + hw
        cy = sh["y"] + hh
        r = min(sh["r"], hw, hh)
        qx = abs(px - cx) - (hw - r)
        qy = abs(py - cy) - (hh - r)
        outside = math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - r
        return outside <= 0.0
    if t == "poly":
        pts = sh["pts"]
        inside = False
        n = len(pts)
        j = n - 1
        for i in range(n):
            xi, yi = pts[i]
            xj, yj = pts[j]
            if ((yi > py) != (yj > py)) and \
               (px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi):
                inside = not inside
            j = i
        return inside
    return False


def _bbox(sh):
    t = sh["t"]
    if t == "ellipse":
        return (sh["cx"] - sh["rx"], sh["cy"] - sh["ry"],
                sh["cx"] + sh["rx"], sh["cy"] + sh["ry"])
    if t == "rect":
        return (sh["x"], sh["y"], sh["x"] + sh["w"], sh["y"] + sh["h"])
    if t == "poly":
        xs = [p[0] for p in sh["pts"]]
        ys = [p[1] for p in sh["pts"]]
        return (min(xs), min(ys), max(xs), max(ys))
    return (0, 0, 0, 0)


# --------------------------------------------------------------------------- #
#  PNG 编码 (RGBA, 8bit)
# --------------------------------------------------------------------------- #
def write_png(path, width, height, rgba_bytes):
    def chunk(tag, data):
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xffffffff)

    # 加过滤字节 0
    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)
        raw += rgba_bytes[y * stride:(y + 1) * stride]

    sig = b"\x89PNG\r\n\x1a\n"
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw), 9)
    with open(path, "wb") as f:
        f.write(sig)
        f.write(chunk(b"IHDR", ihdr))
        f.write(chunk(b"IDAT", idat))
        f.write(chunk(b"IEND", b""))


# --------------------------------------------------------------------------- #
#  光栅化: 场景 -> RGBA bytes  (超采样抗锯齿)
#  bg: 可选背景 (r,g,b) 不透明; 或 'gradient' 竖直渐变 (top,bot); 或 None 透明
# --------------------------------------------------------------------------- #
def render_png(scene, width, height, path, ss=4, bg=None):
    W, H = width, height
    # 浮点缓冲: 直通 alpha, 存 r,g,b(0..255) 和 a(0..1)
    buf = [[0.0, 0.0, 0.0, 0.0] for _ in range(W * H)]

    # 背景
    if bg is not None:
        if isinstance(bg, tuple) and bg[0] == "gradient":
            top = hexrgb(bg[1])
            bot = hexrgb(bg[2])
            for y in range(H):
                t = y / max(H - 1, 1)
                r = top[0] + (bot[0] - top[0]) * t
                g = top[1] + (bot[1] - top[1]) * t
                b = top[2] + (bot[2] - top[2]) * t
                for x in range(W):
                    buf[y * W + x] = [r, g, b, 1.0]
        else:
            r, g, b = hexrgb(bg)
            for i in range(W * H):
                buf[i] = [float(r), float(g), float(b), 1.0]

    inv = 1.0 / ss
    sub_offsets = [(i + 0.5) * inv for i in range(ss)]
    weight = 1.0 / (ss * ss)

    for sh in scene:
        r, g, b = hexrgb(sh["fill"])
        base_a = sh.get("a", 1.0)
        x0, y0, x1, y1 = _bbox(sh)
        px0 = max(0, int(math.floor(x0)))
        py0 = max(0, int(math.floor(y0)))
        px1 = min(W - 1, int(math.ceil(x1)))
        py1 = min(H - 1, int(math.ceil(y1)))
        for py in range(py0, py1 + 1):
            for px in range(px0, px1 + 1):
                cov = 0
                for oy in sub_offsets:
                    sy = py + oy
                    for ox in sub_offsets:
                        if _inside(sh, px + ox, sy):
                            cov += 1
                if cov == 0:
                    continue
                sa = base_a * cov * weight
                if sa <= 0:
                    continue
                cell = buf[py * W + px]
                da = cell[3]
                oa = sa + da * (1.0 - sa)
                if oa <= 1e-9:
                    continue
                cell[0] = (r * sa + cell[0] * da * (1.0 - sa)) / oa
                cell[1] = (g * sa + cell[1] * da * (1.0 - sa)) / oa
                cell[2] = (b * sa + cell[2] * da * (1.0 - sa)) / oa
                cell[3] = oa

    out = bytearray(W * H * 4)
    for i in range(W * H):
        c = buf[i]
        out[i * 4 + 0] = max(0, min(255, int(c[0] + 0.5)))
        out[i * 4 + 1] = max(0, min(255, int(c[1] + 0.5)))
        out[i * 4 + 2] = max(0, min(255, int(c[2] + 0.5)))
        out[i * 4 + 3] = max(0, min(255, int(c[3] * 255 + 0.5)))
    write_png(path, W, H, bytes(out))


# --------------------------------------------------------------------------- #
#  SVG 导出 (同一场景)
# --------------------------------------------------------------------------- #
def render_svg(scene, width, height, path, bg=None):
    parts = []
    parts.append(
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" '
        'viewBox="0 0 %d %d" shape-rendering="geometricPrecision">' % (width, height, width, height)
    )
    if isinstance(bg, tuple) and bg and bg[0] == "gradient":
        parts.append(
            '<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">'
            '<stop offset="0" stop-color="%s"/>'
            '<stop offset="1" stop-color="%s"/>'
            '</linearGradient></defs>' % (bg[1], bg[2])
        )
        parts.append('<rect x="0" y="0" width="%d" height="%d" fill="url(#sky)"/>' % (width, height))
    elif isinstance(bg, str):
        parts.append('<rect x="0" y="0" width="%d" height="%d" fill="%s"/>' % (width, height, bg))

    def op(a):
        return "" if a >= 0.999 else ' fill-opacity="%.3f"' % a

    for sh in scene:
        t = sh["t"]
        a = sh.get("a", 1.0)
        if t == "ellipse":
            if abs(sh["rx"] - sh["ry"]) < 1e-6:
                parts.append('<circle cx="%.2f" cy="%.2f" r="%.2f" fill="%s"%s/>'
                             % (sh["cx"], sh["cy"], sh["rx"], sh["fill"], op(a)))
            else:
                parts.append('<ellipse cx="%.2f" cy="%.2f" rx="%.2f" ry="%.2f" fill="%s"%s/>'
                             % (sh["cx"], sh["cy"], sh["rx"], sh["ry"], sh["fill"], op(a)))
        elif t == "rect":
            parts.append('<rect x="%.2f" y="%.2f" width="%.2f" height="%.2f" rx="%.2f" ry="%.2f" fill="%s"%s/>'
                         % (sh["x"], sh["y"], sh["w"], sh["h"], sh["r"], sh["r"], sh["fill"], op(a)))
        elif t == "poly":
            pts = " ".join("%.2f,%.2f" % (p[0], p[1]) for p in sh["pts"])
            parts.append('<polygon points="%s" fill="%s"%s/>' % (pts, sh["fill"], op(a)))
    parts.append("</svg>\n")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(parts))


def emit(name, scene, w, h, ss=4, bg=None):
    svg_path = os.path.join(OUT_DIR, name + ".svg")
    png_path = os.path.join(OUT_DIR, name + ".png")
    render_svg(scene, w, h, svg_path, bg=bg)
    render_png(scene, w, h, png_path, ss=ss, bg=bg)
    print("  ->", name + ".svg /", name + ".png", "(%dx%d)" % (w, h))


# =========================================================================== #
#  素材场景设计
# =========================================================================== #

def hero_scene(pose):
    """主角小狐狸. pose: 'run' (触地/奔跑) 或 'jump' (腾空/跳跃). 画布 128x128."""
    s = []
    # 尾巴 (身后, 大蓬松, 奶白尖)
    s.append(ellipse(28, 82, 20, 15, C["fox"]))
    s.append(ellipse(20, 78, 10, 9, C["cream"]))
    # 腿 (随姿态变化)
    if pose == "run":
        # 前腿向前, 后腿向后 (奔跑接触帧)
        s.append(rrect(72, 96, 13, 24, 6, C["fox_dark"]))   # 前腿
        s.append(rrect(46, 98, 13, 22, 6, C["fox_dark"]))   # 后腿
        s.append(ellipse(78, 118, 9, 6, C["cream"]))        # 前脚掌
        s.append(ellipse(52, 118, 9, 6, C["cream"]))
    else:
        # 双腿收拢上抬 (腾空帧)
        s.append(rrect(52, 92, 13, 18, 6, C["fox_dark"]))
        s.append(rrect(70, 92, 13, 18, 6, C["fox_dark"]))
        s.append(ellipse(58, 108, 9, 6, C["cream"]))
        s.append(ellipse(76, 108, 9, 6, C["cream"]))
    # 身体
    s.append(ellipse(64, 82, 30, 26, C["fox"]))
    # 肚皮
    s.append(ellipse(66, 90, 18, 16, C["cream"]))
    # 耳朵 (圆润三角), 跳跃时略上扬
    ear_dy = -4 if pose == "jump" else 0
    s.append(poly([(44, 30 + ear_dy), (56, 8 + ear_dy), (64, 30 + ear_dy)], C["fox"]))
    s.append(poly([(84, 30 + ear_dy), (72, 8 + ear_dy), (64, 30 + ear_dy)], C["fox"]))
    s.append(poly([(50, 27 + ear_dy), (57, 16 + ear_dy), (62, 27 + ear_dy)], C["cream"]))
    s.append(poly([(78, 27 + ear_dy), (71, 16 + ear_dy), (66, 27 + ear_dy)], C["cream"]))
    # 头
    s.append(circle(64, 48, 28, C["fox"]))
    # 脸颊/口鼻区 (白色心形近似: 两椭圆)
    s.append(ellipse(56, 56, 15, 13, C["cream"]))
    s.append(ellipse(72, 56, 15, 13, C["cream"]))
    # 腮红
    s.append(circle(46, 58, 6, C["cheek"], a=0.85))
    s.append(circle(82, 58, 6, C["cheek"], a=0.85))
    # 眼睛 (大而圆, 带高光 -> 萌)
    s.append(circle(54, 46, 6.5, C["eye"]))
    s.append(circle(74, 46, 6.5, C["eye"]))
    s.append(circle(56, 43.5, 2.4, C["white"]))
    s.append(circle(76, 43.5, 2.4, C["white"]))
    # 鼻子 + 小微笑
    s.append(ellipse(64, 58, 4.2, 3.2, C["nose"]))
    s.append(rrect(59, 62, 10, 4, 2, C["nose"]))
    return s


def rock_scene():
    """障碍: 圆润小石堆. 画布 110x84."""
    s = []
    s.append(ellipse(55, 74, 46, 10, C["rock_dk"], a=0.5))     # 地面阴影
    s.append(ellipse(55, 50, 44, 30, C["rock"]))               # 主石
    s.append(ellipse(38, 40, 20, 16, C["rock_hi"]))            # 高光块
    s.append(ellipse(78, 60, 20, 14, C["rock_dk"]))            # 暗部
    s.append(ellipse(80, 34, 16, 12, C["rock"]))               # 小石头
    s.append(ellipse(76, 30, 7, 5, C["rock_hi"]))
    return s


def cactus_scene():
    """障碍: 圆润仙人掌 + 顶花. 画布 84x122."""
    s = []
    s.append(ellipse(42, 112, 30, 8, C["cactus_dk"], a=0.5))   # 阴影
    s.append(rrect(30, 28, 24, 88, 12, C["cactus"]))           # 主干
    s.append(rrect(10, 52, 18, 34, 9, C["cactus"]))            # 左臂
    s.append(rrect(52, 44, 18, 34, 9, C["cactus"]))            # 右臂
    s.append(rrect(10, 52, 8, 34, 4, C["cactus_dk"], a=0.6))   # 左臂暗
    s.append(rrect(35, 30, 7, 84, 3, C["cactus_dk"], a=0.4))   # 主干暗纹
    # 顶花
    for ang in range(0, 360, 72):
        rad = math.radians(ang)
        s.append(ellipse(42 + 9 * math.cos(rad), 24 + 9 * math.sin(rad), 6, 6, C["flower"]))
    s.append(circle(42, 24, 5, C["sun"]))
    return s


def mushroom_scene():
    """障碍: 萌系蘑菇. 画布 92x100."""
    s = []
    s.append(ellipse(46, 92, 26, 7, C["dirt_dk"], a=0.45))     # 阴影
    s.append(rrect(34, 48, 24, 44, 12, C["mush_stem"]))        # 菌柄
    s.append(ellipse(46, 46, 42, 30, C["mush_cap"]))           # 菌盖
    s.append(ellipse(46, 42, 42, 22, C["mush_cap_dk"], a=0.0)) # (占位)
    # 白点
    s.append(circle(30, 40, 6, C["mush_dot"]))
    s.append(circle(52, 32, 7, C["mush_dot"]))
    s.append(circle(66, 46, 5, C["mush_dot"]))
    s.append(circle(44, 52, 5, C["mush_dot"]))
    # 菌柄上的萌脸
    s.append(circle(40, 66, 3, C["eye"]))
    s.append(circle(52, 66, 3, C["eye"]))
    s.append(circle(46, 72, 5, C["cheek"], a=0.7))
    return s


def cloud_scene():
    """装饰云朵. 画布 180x100."""
    s = []
    s.append(ellipse(90, 74, 78, 20, C["cloud_sh"], a=0.6))    # 底部柔影
    s.append(circle(56, 58, 30, C["cloud"]))
    s.append(circle(96, 48, 38, C["cloud"]))
    s.append(circle(134, 60, 28, C["cloud"]))
    s.append(rrect(40, 62, 108, 30, 15, C["cloud"]))
    return s


def sun_scene():
    """装饰太阳 (圆润光芒). 画布 128x128."""
    s = []
    cx = cy = 64
    for ang in range(0, 360, 30):
        rad = math.radians(ang)
        s.append(ellipse(cx + 46 * math.cos(rad), cy + 46 * math.sin(rad), 9, 9, C["sun_ray"]))
    s.append(circle(cx, cy, 40, C["sun"]))
    s.append(ellipse(cx - 10, cy - 12, 18, 14, C["sun_hi"]))
    # 萌脸
    s.append(circle(52, 62, 5, C["eye"]))
    s.append(circle(76, 62, 5, C["eye"]))
    s.append(circle(46, 72, 6, C["cheek"], a=0.7))
    s.append(circle(82, 72, 6, C["cheek"], a=0.7))
    s.append(rrect(56, 74, 16, 6, 3, C["nose"]))
    return s


def ground_tile_scene(W, H):
    """可横向无缝平铺的草地+泥土地砖. 边缘图案周期化保证接缝无缝."""
    s = []
    # 泥土底
    s.append(rrect(-4, 30, W + 8, H - 26, 0, C["dirt"]))
    # 泥土暗纹 (不接触左右边)
    s.append(ellipse(W * 0.32, H * 0.7, 14, 8, C["dirt_dk"], a=0.5))
    s.append(ellipse(W * 0.7, H * 0.85, 16, 9, C["dirt_dk"], a=0.5))
    # 小石子 (远离边缘, 避免接缝错位)
    s.append(circle(W * 0.25, H * 0.6, 5, C["pebble"]))
    s.append(circle(W * 0.55, H * 0.78, 4, C["pebble"]))
    s.append(circle(W * 0.8, H * 0.6, 5, C["pebble"]))
    # 草地带
    s.append(rrect(-4, 0, W + 8, 40, 0, C["grass"]))
    s.append(rrect(-4, 30, W + 8, 12, 0, C["grass_dk"]))       # 草土交界暗线
    # 草尖凸起 —— 周期性半圆, 左右端点对齐以无缝
    blades = 8
    step = W / blades
    for i in range(blades + 1):
        x = i * step
        s.append(ellipse(x, 34, step * 0.42, 12, C["grass"]))
        s.append(ellipse(x + step * 0.5, 33, step * 0.30, 8, C["grass_dk"], a=0.5))
    return s


def main():
    print("Generating EasyGame assets into", OUT_DIR)
    if not os.path.isdir(OUT_DIR):
        os.makedirs(OUT_DIR)

    # 主角两帧
    emit("hero_run", hero_scene("run"), 128, 128, ss=4)
    emit("hero_jump", hero_scene("jump"), 128, 128, ss=4)

    # 障碍
    emit("obstacle_rock", rock_scene(), 110, 84, ss=4)
    emit("obstacle_cactus", cactus_scene(), 84, 122, ss=4)
    emit("obstacle_mushroom", mushroom_scene(), 92, 100, ss=4)

    # 背景: 天空渐变 (横向均匀 -> 水平无缝平铺)
    emit("bg_sky", [], 960, 540, ss=1, bg=("gradient", C["sky_top"], C["sky_bot"]))
    # 地面地砖 (横向无缝)
    emit("bg_ground_tile", ground_tile_scene(128, 96), 128, 96, ss=4)

    # 装饰
    emit("deco_cloud", cloud_scene(), 180, 100, ss=4)
    emit("deco_sun", sun_scene(), 128, 128, ss=4)

    print("Done.")


if __name__ == "__main__":
    main()
