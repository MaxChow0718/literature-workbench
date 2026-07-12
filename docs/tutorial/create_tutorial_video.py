from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import imageio.v2 as imageio
import numpy as np
from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[2]
SHOT_DIR = ROOT / "docs" / "mockups" / "screenshots"
OUT_DIR = ROOT / "docs" / "tutorial"
OUT_DIR.mkdir(parents=True, exist_ok=True)

VIDEO_PATH = OUT_DIR / "literature-workbench-tutorial.mp4"
SCRIPT_PATH = OUT_DIR / "literature-workbench-tutorial-script.md"

W, H = 1280, 720
FPS = 8

COLORS = {
    "bg": "#f5f6f3",
    "panel": "#ffffff",
    "soft": "#fafbf8",
    "line": "#d9ded7",
    "text": "#18212f",
    "muted": "#667085",
    "green": "#0f766e",
    "green_soft": "#dff4ec",
    "blue": "#2457a6",
    "blue_soft": "#e8f0ff",
    "amber": "#b45309",
    "amber_soft": "#fff3d8",
    "violet": "#6d28d9",
}


def font(size: int, bold: bool = False):
    candidates = [
        "C:/Windows/Fonts/msyhbd.ttc" if bold else "C:/Windows/Fonts/msyh.ttc",
        "C:/Windows/Fonts/simhei.ttf" if bold else "C:/Windows/Fonts/simsun.ttc",
    ]
    for item in candidates:
        if Path(item).exists():
            return ImageFont.truetype(item, size)
    return ImageFont.load_default()


F_TITLE = font(30, True)
F_SUBTITLE = font(20, True)
F_BODY = font(17)
F_SMALL = font(14)
F_BADGE = font(13, True)
F_NUM = font(24, True)


@dataclass
class Scene:
    title: str
    subtitle: str
    bullets: list[str]
    duration: float = 5.0
    image: str | None = None
    highlights: list[tuple[int, int, int, int, str]] | None = None
    tag: str = ""


SCENES = [
    Scene(
        title="文献工作台使用教程",
        subtitle="从上传文献到形成综述素材",
        bullets=[
            "目标：把文献获取、阅读理解、摘录笔记、知识树、证据链和引用输出串成一个工作流。",
            "本视频先讲推荐模板，后续按这个模板逐项落地功能。",
        ],
        duration=5,
        tag="总览",
    ),
    Scene(
        title="第一步：进入文献库",
        subtitle="文献库负责上传、检索、归档和批量管理",
        bullets=[
            "左侧导航每个入口都带功能说明，避免用户不知道点哪里。",
            "首屏只保留上传、搜索、导出、打开文献这些高频动作。",
            "统计卡片直接告诉你：多少已解析、多少待复核、多少需要 OCR。",
        ],
        image="01-library-upload.png",
        highlights=[(0, 88, 228, 462, "导航说明"), (252, 96, 1086, 180, "解析状态统计")],
        duration=6,
        tag="文献库",
    ),
    Scene(
        title="第二步：批量上传 PDF 或 ZIP",
        subtitle="上传之后不要让用户猜发生了什么",
        bullets=[
            "支持一次选择多个 PDF，也支持包含 PDF 的 ZIP。",
            "上传完成后显示导入队列：文件名、识别结果、当前状态、下一步。",
            "每篇文献都有明确动作：进入阅读、补录信息或查看 OCR 原因。",
        ],
        image="01-library-upload.png",
        highlights=[(1218, 18, 1416, 54, "上传入口"), (252, 198, 1086, 420, "批量上传结果")],
        duration=7,
        tag="上传",
    ),
    Scene(
        title="第三步：看解析状态",
        subtitle="已解析、待复核、需要 OCR 必须一眼能分清",
        bullets=[
            "已解析：可以直接阅读、摘录、进入矩阵。",
            "待复核：系统读到部分信息，但作者、期刊或摘要需要你确认。",
            "需要 OCR：扫描版或文字层坏了，系统不再把乱码生成摘要和结论。",
        ],
        image="01-library-upload.png",
        highlights=[(742, 270, 1038, 397, "状态与下一步")],
        duration=7,
        tag="状态",
    ),
    Scene(
        title="第四步：从文献列表进入下一步",
        subtitle="每篇文献都要有明确的工作流按钮",
        bullets=[
            "表格主字段只放标题、作者、年份、期刊、状态、标签和下一步。",
            "右侧显示当前文献的自动提取、知识树候选和下一步建议。",
            "用户不用记功能位置，系统直接告诉他下一步该做什么。",
        ],
        image="01-library-upload.png",
        highlights=[(252, 440, 1086, 854, "文献表格"), (1104, 96, 1416, 854, "右侧任务建议")],
        duration=7,
        tag="管理",
    ),
    Scene(
        title="第五步：进入 PDF 阅读页",
        subtitle="阅读区优先，工具区辅助",
        bullets=[
            "中间保留大阅读区，不把摘录、关联和 AI 工具全部塞进正文旁边。",
            "左侧只放章节导航，帮助快速定位摘要、方法、结果和讨论。",
            "顶部可以切换 PDF 和可读文本。",
        ],
        image="02-reader-workflow.png",
        highlights=[(512, 96, 1064, 854, "主阅读区"), (252, 96, 496, 854, "章节导航")],
        duration=7,
        tag="阅读",
    ),
    Scene(
        title="第六步：选中文本",
        subtitle="所有摘录、翻译、改写都从一句原文开始",
        bullets=[
            "用户先在 PDF 或可读文本中选中一段话。",
            "点击“读取选中文本”，右侧工作区自动填入原文。",
            "这样可以保证摘录和证据链都能回到原文来源。",
        ],
        image="02-reader-workflow.png",
        highlights=[(566, 372, 1020, 452, "选中的原文"), (1082, 96, 1416, 854, "选中文本工作区")],
        duration=7,
        tag="摘录",
    ),
    Scene(
        title="第七步：选择写作用途",
        subtitle="摘录不只是收藏，还要服务写作",
        bullets=[
            "保存前选择用途：引言、文献综述、理论机制、方法说明或讨论部分。",
            "用途会跟随摘录进入证据链和知识树。",
            "后续导出综述素材时，可以按用途组织内容。",
        ],
        image="02-reader-workflow.png",
        highlights=[(1106, 380, 1380, 414, "写作用途"), (1106, 474, 1392, 554, "处理动作")],
        duration=7,
        tag="用途",
    ),
    Scene(
        title="第八步：翻译、改写和库内搜索",
        subtitle="AI 工具只做辅助，不替代判断",
        bullets=[
            "翻译：用于快速理解英文文献。",
            "改写：生成带来源提示的草稿，必须人工复核。",
            "库内搜索：用当前句子搜索相似文献、摘录、节点和观点。",
        ],
        image="02-reader-workflow.png",
        highlights=[(1106, 474, 1392, 554, "四个操作"), (1106, 690, 1392, 806, "高级关联默认收起")],
        duration=7,
        tag="AI 工具",
    ),
    Scene(
        title="第九步：知识树自动搭骨架",
        subtitle="上传后先生成待确认节点",
        bullets=[
            "知识树不是标签，它是主题、理论、方法、变量、结论和证据的网络。",
            "系统从文献中推荐节点，但必须由用户确认后才点亮。",
            "这能避免把错误解析结果直接写进长期知识库。",
        ],
        image="03-knowledge-tree.png",
        highlights=[(252, 96, 568, 854, "知识树说明与统计"), (590, 96, 1416, 854, "节点看板")],
        duration=8,
        tag="知识树",
    ),
    Scene(
        title="第十步：点亮节点",
        subtitle="证据越多，节点越可靠",
        bullets=[
            "1 篇文献支持：已出现。",
            "3 篇及以上支持：高频节点。",
            "同时有文献、摘录、笔记和写作用途：整理完成。",
            "节点会显示证据充分程度，方便判断哪些内容可以写入综述。",
        ],
        image="03-knowledge-tree.png",
        highlights=[(614, 226, 1402, 684, "节点状态与证据强度")],
        duration=8,
        tag="点亮",
    ),
    Scene(
        title="第十一步：建立观点证据链",
        subtitle="把一句原文变成可写作的证据卡片",
        bullets=[
            "证据链核心结构：观点、原文语句、中文解释、来源文献、适用位置。",
            "系统可以推荐候选证据，但用户必须确认。",
            "不生成虚假页码、虚假 DOI 或虚假引用。",
        ],
        image="04-evidence-matrix.png",
        highlights=[(252, 96, 1008, 430, "证据候选"), (276, 166, 978, 400, "证据卡片")],
        duration=8,
        tag="证据链",
    ),
    Scene(
        title="第十二步：生成文献矩阵",
        subtitle="矩阵输出的是综述素材，不是完整论文",
        bullets=[
            "矩阵按基本信息、研究设计、理论变量、研究发现和可写作素材分组。",
            "可用文献进入矩阵，待 OCR 文献显示待处理，不生成垃圾结论。",
            "可导出 CSV、Markdown 和 Word 兼容文本。",
        ],
        image="04-evidence-matrix.png",
        highlights=[(252, 450, 1008, 854, "矩阵预览"), (1030, 96, 1416, 854, "输出配置")],
        duration=8,
        tag="矩阵",
    ),
    Scene(
        title="推荐的真实使用顺序",
        subtitle="每天处理文献时照这个流程走",
        bullets=[
            "1. 批量上传 PDF 或 ZIP。",
            "2. 查看上传结果，处理待复核和需要 OCR 的文献。",
            "3. 进入阅读页，选句保存摘录并标记用途。",
            "4. 把重要摘录转为证据链。",
            "5. 确认知识树节点，逐步点亮研究领域。",
            "6. 最后导出文献矩阵和参考文献。",
        ],
        duration=8,
        tag="流程",
    ),
    Scene(
        title="下一步开发建议",
        subtitle="先把入口和阅读做顺，再做高级能力",
        bullets=[
            "第一阶段：重做文献库和上传结果队列。",
            "第二阶段：重做 PDF 阅读与摘录工作区。",
            "第三阶段：完善知识树点亮和证据链推荐。",
            "第四阶段：增强文献矩阵、OCR 和真实 AI 接口。",
        ],
        duration=7,
        tag="路线图",
    ),
]


def draw_round(draw: ImageDraw.ImageDraw, xy, fill, outline=None, radius=10, width=1):
    draw.rounded_rectangle(xy, radius=radius, fill=fill, outline=outline, width=width)


def draw_text(draw: ImageDraw.ImageDraw, xy, value: str, face, fill, max_width=None, line_gap=6):
    x, y = xy
    if max_width is None:
        draw.text((x, y), value, font=face, fill=fill)
        return y + face.size + line_gap
    for line in wrap_text(draw, value, face, max_width):
        draw.text((x, y), line, font=face, fill=fill)
        y += face.size + line_gap
    return y


def wrap_text(draw: ImageDraw.ImageDraw, value: str, face, max_width: int):
    lines: list[str] = []
    for paragraph in value.split("\n"):
        current = ""
        for ch in paragraph:
            trial = current + ch
            if draw.textlength(trial, font=face) <= max_width:
                current = trial
            else:
                if current:
                    lines.append(current)
                current = ch
        if current:
            lines.append(current)
    return lines or [""]


def draw_badge(draw, x, y, label, tone="green"):
    palette = {
        "green": (COLORS["green_soft"], COLORS["green"]),
        "blue": (COLORS["blue_soft"], COLORS["blue"]),
        "amber": (COLORS["amber_soft"], COLORS["amber"]),
        "violet": (COLORS["violet"], "#ffffff"),
    }
    bg, fg = palette.get(tone, ("#eef1ed", COLORS["muted"]))
    width = int(draw.textlength(label, font=F_BADGE)) + 22
    draw_round(draw, (42, 38, 42 + width, 66), bg, radius=7)
    draw.text((53, 45), label, font=F_BADGE, fill=fg)


def fit_image(img: Image.Image, box):
    x1, y1, x2, y2 = box
    bw, bh = x2 - x1, y2 - y1
    scale = min(bw / img.width, bh / img.height)
    new_size = (int(img.width * scale), int(img.height * scale))
    resized = img.resize(new_size, Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (bw, bh), COLORS["soft"])
    ox = (bw - new_size[0]) // 2
    oy = (bh - new_size[1]) // 2
    canvas.paste(resized, (ox, oy))
    transform = (x1 + ox, y1 + oy, scale)
    return canvas, transform


def draw_scene(scene: Scene) -> Image.Image:
    frame = Image.new("RGB", (W, H), COLORS["bg"])
    draw = ImageDraw.Draw(frame)
    draw_badge(draw, 42, 38, scene.tag or "教程")
    draw_text(draw, (42, 82), scene.title, F_TITLE, COLORS["text"], max_width=500, line_gap=8)
    draw_text(draw, (42, 132), scene.subtitle, F_SUBTITLE, COLORS["green"], max_width=500)

    if scene.image:
        source = Image.open(SHOT_DIR / scene.image).convert("RGB")
        shot_box = (42, 188, 894, 680)
        fitted, (sx, sy, scale) = fit_image(source, shot_box)
        frame.paste(fitted, (shot_box[0], shot_box[1]))
        draw_round(draw, shot_box, fill=None, outline=COLORS["line"], radius=12, width=2)

        for x1, y1, x2, y2, label in scene.highlights or []:
            hx1, hy1 = int(sx + x1 * scale), int(sy + y1 * scale)
            hx2, hy2 = int(sx + x2 * scale), int(sy + y2 * scale)
            draw.rounded_rectangle((hx1, hy1, hx2, hy2), radius=8, outline=COLORS["amber"], width=5)
            label_w = int(draw.textlength(label, font=F_BADGE)) + 18
            draw_round(draw, (hx1, max(shot_box[1], hy1 - 30), hx1 + label_w, max(shot_box[1] + 24, hy1 - 4)), COLORS["amber"], radius=5)
            draw.text((hx1 + 9, max(shot_box[1] + 4, hy1 - 26)), label, font=F_BADGE, fill="#ffffff")
    else:
        draw_round(draw, (42, 188, 894, 680), COLORS["panel"], outline=COLORS["line"], radius=12)
        workflow = ["上传文献", "自动解析", "阅读摘录", "证据链", "知识树", "文献矩阵", "导出引用"]
        x, y = 82, 360
        for idx, item in enumerate(workflow):
            draw_round(draw, (x, y, x + 104, y + 54), COLORS["green_soft"], outline=COLORS["line"], radius=10)
            tw = draw.textlength(item, font=F_BODY)
            draw.text((x + (104 - tw) / 2, y + 17), item, font=F_BODY, fill=COLORS["green"])
            if idx < len(workflow) - 1:
                draw.line((x + 104, y + 27, x + 132, y + 27), fill=COLORS["green"], width=3)
            x += 132

    draw_round(draw, (924, 96, 1238, 680), COLORS["panel"], outline=COLORS["line"], radius=12)
    draw_text(draw, (950, 124), "功能说明", F_SUBTITLE, COLORS["text"])
    y = 174
    for idx, bullet in enumerate(scene.bullets, 1):
        draw_round(draw, (950, y + 2, 978, y + 30), COLORS["green"], radius=14)
        num = str(idx)
        nw = draw.textlength(num, font=F_BADGE)
        draw.text((950 + (28 - nw) / 2, y + 8), num, font=F_BADGE, fill="#ffffff")
        y = draw_text(draw, (990, y), bullet, F_BODY, COLORS["text"], max_width=220, line_gap=7)
        y += 18

    draw_round(draw, (42, 694, 1238, 704), COLORS["line"], radius=5)
    return frame


def write_script():
    lines = ["# 文献工作台使用教程脚本", ""]
    for i, scene in enumerate(SCENES, 1):
        lines.append(f"## {i}. {scene.title}")
        lines.append("")
        lines.append(scene.subtitle)
        lines.append("")
        for bullet in scene.bullets:
            lines.append(f"- {bullet}")
        lines.append("")
    SCRIPT_PATH.write_text("\n".join(lines), encoding="utf-8")


def main():
    write_script()
    with imageio.get_writer(
        VIDEO_PATH,
        fps=FPS,
        codec="libx264",
        quality=8,
        macro_block_size=16,
        ffmpeg_params=["-pix_fmt", "yuv420p"],
    ) as writer:
        for scene in SCENES:
            frame = draw_scene(scene)
            arr = np.asarray(frame)
            for _ in range(int(scene.duration * FPS)):
                writer.append_data(arr)
    print(f"Video: {VIDEO_PATH}")
    print(f"Script: {SCRIPT_PATH}")


if __name__ == "__main__":
    main()
