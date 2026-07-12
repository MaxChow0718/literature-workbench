from __future__ import annotations

from pathlib import Path
from textwrap import wrap

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs" / "mockups" / "screenshots"
OUT.mkdir(parents=True, exist_ok=True)

W, H = 1440, 900

COLORS = {
    "bg": "#f5f6f3",
    "panel": "#ffffff",
    "soft": "#fafbf8",
    "line": "#d9ded7",
    "line2": "#e7ebe5",
    "text": "#18212f",
    "muted": "#667085",
    "green": "#0f766e",
    "green_soft": "#dff4ec",
    "blue": "#2457a6",
    "blue_soft": "#e8f0ff",
    "amber": "#b45309",
    "amber_soft": "#fff3d8",
    "violet": "#6d28d9",
    "violet_soft": "#ede9fe",
    "red": "#b42318",
}


def font(size: int, bold: bool = False):
    candidates = [
        "C:/Windows/Fonts/msyhbd.ttc" if bold else "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/simhei.ttf" if bold else "C:/Windows/Fonts/simsun.ttc",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ]
    for item in candidates:
        if Path(item).exists():
            return ImageFont.truetype(item, size)
    return ImageFont.load_default()


F = {
    "h1": font(26, True),
    "h2": font(18, True),
    "h3": font(15, True),
    "body": font(13),
    "small": font(11),
    "num": font(26, True),
    "badge": font(11, True),
}


def new_canvas():
    return Image.new("RGB", (W, H), COLORS["bg"])


def rr(draw: ImageDraw.ImageDraw, xy, fill, outline=None, radius=8, width=1):
    draw.rounded_rectangle(xy, radius=radius, fill=fill, outline=outline, width=width)


def text(draw, xy, value, fill="text", kind="body", max_width=None, line_gap=5):
    x, y = xy
    if max_width:
        lines = []
        for part in str(value).split("\n"):
            lines.extend(wrap_cjk(part, max_width, F[kind]))
        for line in lines:
            draw.text((x, y), line, font=F[kind], fill=COLORS.get(fill, fill))
            y += F[kind].size + line_gap
        return y
    draw.text((x, y), str(value), font=F[kind], fill=COLORS.get(fill, fill))
    return y + F[kind].size + line_gap


def wrap_cjk(value: str, max_width: int, face):
    if not value:
        return [""]
    lines, current = [], ""
    for ch in value:
        test = current + ch
        if ImageDraw.Draw(Image.new("RGB", (1, 1))).textlength(test, font=face) <= max_width:
            current = test
        else:
            if current:
                lines.append(current)
            current = ch
    if current:
        lines.append(current)
    return lines


def badge(draw, x, y, label, tone="neutral"):
    palettes = {
        "green": ("green_soft", "green"),
        "blue": ("blue_soft", "blue"),
        "amber": ("amber_soft", "amber"),
        "violet": ("violet_soft", "violet"),
        "neutral": ("#eef1ed", "muted"),
    }
    bg, fg = palettes[tone]
    w = int(draw.textlength(label, font=F["badge"])) + 16
    rr(draw, (x, y, x + w, y + 24), COLORS.get(bg, bg), radius=4)
    draw.text((x + 8, y + 5), label, font=F["badge"], fill=COLORS.get(fg, fg))
    return x + w + 7


def button(draw, x, y, label, primary=False, blue=False, w=None):
    if w is None:
        w = int(draw.textlength(label, font=F["body"])) + 28
    fill = COLORS["green"] if primary else COLORS["blue"] if blue else "#ffffff"
    fg = "#ffffff" if primary or blue else COLORS["text"]
    rr(draw, (x, y, x + w, y + 36), fill, outline=COLORS["green"] if primary else COLORS["blue"] if blue else COLORS["line"], radius=6)
    tw = draw.textlength(label, font=F["body"])
    draw.text((x + (w - tw) / 2, y + 9), label, font=F["body"], fill=fg)
    return x + w + 8


def panel(draw, xy, title=None):
    x1, y1, x2, y2 = xy
    rr(draw, xy, COLORS["panel"], outline=COLORS["line"], radius=8)
    if title:
        draw.line((x1, y1 + 48, x2, y1 + 48), fill=COLORS["line2"], width=1)
        text(draw, (x1 + 16, y1 + 15), title, kind="h3")
        return (x1 + 16, y1 + 64, x2 - 16, y2 - 16)
    return (x1 + 16, y1 + 16, x2 - 16, y2 - 16)


def shell(title: str, subtitle: str, active: str):
    img = new_canvas()
    draw = ImageDraw.Draw(img)
    draw.rectangle((0, 0, 228, H), fill="#fbfcfa", outline=COLORS["line"])
    text(draw, (22, 22), "文献工作台", kind="h2")
    text(draw, (22, 48), "Literature Workbench", fill="muted", kind="small")
    draw.line((18, 82, 210, 82), fill=COLORS["line2"])
    navs = [
        ("文献库", "上传、检索、归档"),
        ("PDF 阅读", "阅读、摘录、翻译"),
        ("知识树", "主题、理论、方法"),
        ("证据链", "观点与原文证据"),
        ("文献矩阵", "综述素材输出"),
        ("设置", "AI、OCR、引用"),
    ]
    y = 98
    for name, help_text in navs:
        fill = COLORS["green_soft"] if name == active else "#fbfcfa"
        rr(draw, (14, y, 214, y + 56), fill, radius=6)
        text(draw, (28, y + 9), name, fill="green" if name == active else "text", kind="body")
        text(draw, (28, y + 31), help_text, fill="muted", kind="small")
        y += 62
    draw.rectangle((228, 0, W, 72), fill="#ffffff", outline=COLORS["line"])
    text(draw, (252, 14), subtitle, fill="green", kind="small")
    text(draw, (252, 34), title, kind="h1")
    rr(draw, (850, 18, 1195, 54), "#f9faf7", outline=COLORS["line"], radius=6)
    text(draw, (866, 28), "搜索标题、作者、关键词、笔记和摘录", fill="muted", kind="small")
    return img, draw


def stat(draw, x, y, num, label):
    rr(draw, (x, y, x + 210, y + 82), "#ffffff", outline=COLORS["line"], radius=8)
    text(draw, (x + 16, y + 14), num, kind="num")
    text(draw, (x + 16, y + 50), label, fill="muted", kind="small")


def mock_library():
    img, draw = shell("文献库", "文献导入与管理", "文献库")
    button(draw, 1218, 18, "导出", w=74)
    button(draw, 1300, 18, "上传 PDF / ZIP", primary=True, w=116)
    x0, y0 = 252, 96
    for i, (num, label) in enumerate([("128", "全部文献"), ("96", "已解析"), ("21", "待复核"), ("11", "需要 OCR")]):
        stat(draw, x0 + i * 224, y0, num, label)
    panel(draw, (252, 198, 1086, 420), "批量上传结果")
    rows = [
        ("数字经济与知识溢出.pdf", "识别到 DOI、年份、期刊", "已解析", "green", "进入阅读"),
        ("农业社会化服务研究.pdf", "标题和摘要已读取，作者待复核", "待复核", "amber", "补录信息"),
        ("扫描版政策报告.pdf", "文字层不可读，已阻止进入 AI 总结", "需要 OCR", "amber", "查看原因"),
    ]
    y = 270
    for title, meta, status, tone, action in rows:
        rr(draw, (272, y, 1066, y + 42), COLORS["soft"], outline=COLORS["line2"], radius=7)
        text(draw, (286, y + 6), title, kind="body")
        text(draw, (286, y + 25), meta, fill="muted", kind="small")
        badge(draw, 760, y + 9, status, tone)
        button(draw, 942, y + 4, action, w=94)
        y += 52
    panel(draw, (252, 440, 1086, 854), "文献列表")
    headers = ["标题", "作者", "年份", "期刊", "状态", "标签", "下一步"]
    xs = [272, 540, 650, 725, 850, 938, 1010]
    for x, h in zip(xs, headers):
        text(draw, (x, 504), h, fill="muted", kind="small")
    y = 536
    papers = [
        ("Digital Economy and Knowledge Spillovers", "Chen; Wang", "2023", "Regional Studies", "已解析", "理论", "阅读"),
        ("农业社会化服务与小农户生产率", "李明", "2021", "农业经济问题", "待复核", "方法", "确认"),
        ("Rural Labor Transfer and Productivity", "Cai", "2018", "China Econ Review", "已解析", "核心", "矩阵"),
    ]
    for row in papers:
        draw.line((272, y - 10, 1066, y - 10), fill=COLORS["line2"])
        text(draw, (xs[0], y), row[0], kind="body", max_width=250)
        for x, value in zip(xs[1:4], row[1:4]):
            text(draw, (x, y), value, fill="muted", kind="small", max_width=115)
        badge(draw, xs[4], y, row[4], "green" if row[4] == "已解析" else "amber")
        badge(draw, xs[5], y, row[5], "violet" if row[5] == "理论" else "blue" if row[5] == "核心" else "neutral")
        button(draw, xs[6], y - 5, row[6], w=62)
        y += 88
    panel(draw, (1104, 96, 1416, 854), "当前选中文献")
    y = 164
    for title, desc in [
        ("下一步建议", "已经解析完成，建议进入阅读页确认摘要和关键结论。"),
        ("自动提取", "研究方法：固定效应模型；理论基础：知识溢出机制；核心变量：数字经济指数。"),
        ("知识树候选", "建议点亮“知识溢出理论”“数字经济”“固定效应模型”。"),
    ]:
        rr(draw, (1124, y, 1396, y + 116), COLORS["soft"], outline=COLORS["line2"], radius=8)
        text(draw, (1140, y + 14), title, kind="h3")
        text(draw, (1140, y + 42), desc, fill="muted", kind="body", max_width=230)
        y += 132
    return img


def mock_reader():
    img, draw = shell("阅读、摘录与本地检索", "PDF 阅读", "PDF 阅读")
    button(draw, 1120, 18, "PDF", w=60)
    button(draw, 1188, 18, "可读文本", w=86)
    button(draw, 1282, 18, "读取选中文本", primary=True, w=128)
    panel(draw, (252, 96, 496, 854), "章节导航")
    y = 164
    for item in ["摘要", "1 Introduction", "2 Literature Review", "3 Data and Method", "4 Results", "5 Discussion"]:
        rr(draw, (272, y, 476, y + 42), COLORS["green_soft"] if item == "摘要" else COLORS["panel"], radius=6)
        text(draw, (286, y + 12), item, fill="green" if item == "摘要" else "text", kind="body")
        y += 50
    panel(draw, (512, 96, 1064, 854), "PDF 阅读区")
    rr(draw, (536, 168, 1040, 826), "#f8f8f5", outline="#cfd6d0", radius=7)
    text(draw, (570, 200), "Digital Economy and Knowledge Spillovers", kind="h2", max_width=430)
    body = [
        "This paper examines how digital infrastructure changes the cost of knowledge diffusion across cities. The empirical strategy uses panel data and fixed effects.",
        "Digital platforms reduce the marginal cost of knowledge transmission and strengthen interregional innovation spillovers.",
        "Results suggest that digital economy development is associated with higher patent output and more frequent cross-regional collaboration.",
    ]
    y = 260
    text(draw, (570, y), body[0], fill="#222222", kind="body", max_width=420, line_gap=8)
    y += 116
    rr(draw, (566, y - 4, 1018, y + 74), "#fff2a8", radius=4)
    text(draw, (570, y), body[1], fill="#222222", kind="body", max_width=420, line_gap=8)
    y += 118
    text(draw, (570, y), body[2], fill="#222222", kind="body", max_width=420, line_gap=8)
    panel(draw, (1082, 96, 1416, 854), "选中文本工作区")
    y = 166
    for num, title in [("1", "确认原文"), ("2", "选择用途"), ("3", "处理动作")]:
        rr(draw, (1106, y, 1130, y + 24), COLORS["green"], radius=12)
        text(draw, (1114, y + 3), num, fill="#ffffff", kind="small")
        text(draw, (1140, y + 2), title, kind="h3")
        y += 38
        if num == "1":
            rr(draw, (1106, y, 1392, y + 118), "#ffffff", outline=COLORS["line"], radius=7)
            text(draw, (1120, y + 12), body[1], fill="muted", kind="body", max_width=250)
            y += 138
        elif num == "2":
            for i, label in enumerate(["引言", "文献综述", "理论机制"]):
                rr(draw, (1106 + i * 94, y, 1190 + i * 94, y + 34), COLORS["green"] if i == 1 else "#ffffff", outline=COLORS["line"], radius=6)
                text(draw, (1122 + i * 94, y + 9), label, fill="#ffffff" if i == 1 else "text", kind="small")
            y += 56
        else:
            x = 1106
            for label, primary in [("保存摘录", True), ("翻译", False), ("改写", False), ("库内搜索", False)]:
                x = button(draw, x, y, label, primary=primary, w=80 if len(label) <= 2 else 88)
                if x > 1360:
                    x = 1106
                    y += 44
            y += 58
    rr(draw, (1106, 690, 1392, 806), COLORS["soft"], outline=COLORS["line2"], radius=8)
    text(draw, (1122, 706), "高级关联（默认收起）", kind="h3")
    text(draw, (1122, 736), "关联知识树节点，或转为证据链候选。默认不打扰阅读。", fill="muted", kind="body", max_width=240)
    return img


def mock_knowledge():
    img, draw = shell("知识树", "永久知识树", "知识树")
    button(draw, 1160, 18, "看板视图", w=88)
    button(draw, 1256, 18, "图谱视图", w=88)
    button(draw, 1352, 18, "确认", primary=True, w=64)
    panel(draw, (252, 96, 568, 854), "系统已搭好骨架")
    text(draw, (276, 166), "上传文献后先生成待确认节点，确认后点亮，证据越多节点越强。", fill="muted", kind="body", max_width=260)
    x, y = 276, 248
    for i, (num, label) in enumerate([("18", "待确认"), ("42", "已点亮"), ("9", "高频"), ("6", "完成")]):
        sx = x + (i % 2) * 130
        sy = y + (i // 2) * 92
        rr(draw, (sx, sy, sx + 112, sy + 74), "#ffffff", outline=COLORS["line"], radius=8)
        text(draw, (sx + 14, sy + 10), num, kind="num")
        text(draw, (sx + 14, sy + 48), label, fill="muted", kind="small")
    panel(draw, (590, 96, 1416, 854), "知识节点看板")
    col_x = [614, 884, 1154]
    titles = ["研究主题", "理论与机制", "方法与变量"]
    cards = [
        [("数字经济与知识溢出", "AI 建议", "来自 6 篇文献标题、摘要和结论。", 82), ("农业社会化服务", "已点亮", "关联 11 篇文献、8 条摘录。", 96)],
        [("知识溢出理论", "高频节点", "适合写在理论机制部分。", 100), ("交易成本理论", "待确认", "多篇文献提到成本、协调和信息摩擦。", 64), ("创新扩散机制", "整理完成", "已有文献、摘录、笔记和写作用途。", 100)],
        [("固定效应模型", "已出现", "来自 5 篇实证文献的方法章节。", 76), ("数字经济指数", "AI 建议", "需要确认指标来源和构造方式。", 48), ("创新产出", "已点亮", "常见代理变量：专利数量、合作论文。", 72)],
    ]
    for cx, title_col, items in zip(col_x, titles, cards):
        rr(draw, (cx, 166, cx + 248, 826), "#ffffff", outline=COLORS["line"], radius=8)
        text(draw, (cx + 14, 184), title_col, kind="h3")
        y = 226
        for name, status, desc, pct in items:
            rr(draw, (cx + 14, y, cx + 234, y + 142), COLORS["soft"], outline=COLORS["line2"], radius=8)
            tone = "amber" if "AI" in status or "待" in status else "violet" if "高频" in status or "完成" in status else "green"
            badge(draw, cx + 28, y + 14, status, tone)
            text(draw, (cx + 28, y + 48), name, kind="h3", max_width=182)
            text(draw, (cx + 28, y + 76), desc, fill="muted", kind="small", max_width=178)
            rr(draw, (cx + 28, y + 120, cx + 210, y + 127), "#e7ebe5", radius=9)
            rr(draw, (cx + 28, y + 120, cx + 28 + int(182 * pct / 100), y + 127), COLORS["green"], radius=9)
            y += 158
    return img


def mock_evidence_matrix():
    img, draw = shell("证据链与文献矩阵", "从证据到综述素材", "证据链")
    button(draw, 1120, 18, "Markdown", w=92)
    button(draw, 1220, 18, "CSV", w=64)
    button(draw, 1292, 18, "生成综述素材", primary=True, w=124)
    panel(draw, (252, 96, 1008, 430), "系统推荐的可用证据")
    cards = [
        ("数字平台降低知识传播边际成本", "Digital platforms reduce the marginal cost of knowledge transmission and strengthen interregional innovation spillovers.", "AI 建议", "amber"),
        ("数字经济强化跨区域创新协作", "Digital economy development is associated with more frequent cross-regional collaboration.", "已确认", "green"),
    ]
    x = 276
    for title, quote, status, tone in cards:
        rr(draw, (x, 166, x + 340, 400), "#ffffff", outline=COLORS["line"], radius=8)
        badge(draw, x + 18, 184, status, tone)
        text(draw, (x + 18, 222), title, kind="h3", max_width=290)
        draw.line((x + 20, 274, x + 20, 336), fill=COLORS["green"], width=3)
        text(draw, (x + 32, 270), quote, fill="muted", kind="body", max_width=280)
        text(draw, (x + 18, 350), "来源：Chen & Wang, 2023 · 可用于：理论机制", fill="muted", kind="small")
        x += 362
    panel(draw, (252, 450, 1008, 854), "文献矩阵预览")
    x = 276
    for title, status, tone, conclusion in [
        ("Digital Economy and Knowledge Spillovers", "可用", "green", "降低传播成本，强化创新溢出"),
        ("扫描版政策报告", "待 OCR", "amber", "文本质量不足，不生成结论"),
    ]:
        rr(draw, (x, 520, x + 340, 820), "#ffffff", outline=COLORS["line"], radius=8)
        badge(draw, x + 18, 540, status, tone)
        text(draw, (x + 18, 580), title, kind="h3", max_width=290)
        fields = [("方法", "面板固定效应" if status == "可用" else "待识别"), ("理论", "知识溢出理论" if status == "可用" else "待识别"), ("结论", conclusion), ("用途", "理论机制、文献综述" if status == "可用" else "OCR 或补录摘要")]
        fy = 632
        for i, (label, value) in enumerate(fields):
            fx = x + 18 + (i % 2) * 152
            yy = fy + (i // 2) * 78
            rr(draw, (fx, yy, fx + 138, yy + 64), COLORS["soft"], outline=COLORS["line2"], radius=6)
            text(draw, (fx + 10, yy + 8), label, fill="muted", kind="small")
            text(draw, (fx + 10, yy + 28), value, kind="small", max_width=112)
        x += 362
    panel(draw, (1030, 96, 1416, 854), "综述输出配置")
    y = 166
    for title, desc in [
        ("输出内容", "文献矩阵、理论脉络、方法对比、研究不足与未来方向。"),
        ("格式", "Markdown、CSV、Word 兼容文本、BibTeX。"),
        ("安全提示", "只输出素材，不直接生成完整论文。AI 内容保留来源并要求复核。"),
    ]:
        rr(draw, (1054, y, 1392, y + 126), COLORS["soft"], outline=COLORS["line2"], radius=8)
        text(draw, (1072, y + 16), title, kind="h3")
        text(draw, (1072, y + 48), desc, fill="muted", kind="body", max_width=284)
        y += 146
    return img


def main():
    outputs = [
        ("01-library-upload.png", mock_library()),
        ("02-reader-workflow.png", mock_reader()),
        ("03-knowledge-tree.png", mock_knowledge()),
        ("04-evidence-matrix.png", mock_evidence_matrix()),
    ]
    for name, img in outputs:
        img.save(OUT / name, quality=95)
    print(f"Generated {len(outputs)} mockup images in {OUT}")


if __name__ == "__main__":
    main()
