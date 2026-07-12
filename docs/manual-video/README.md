# 文献工作台视频操作手册

本目录保存 MVP 操作手册的视频素材与成片。

- `literature-workbench-manual.mp4`：带语音的操作手册成片。
- `narration.txt`：视频旁白文稿。
- `narration.wav`：本机语音合成的旁白音频。
- `slides/`：逐页功能讲解图。
- `raw/`：应用关键页面截图。

如需重新生成页面素材，先启动本地应用，再运行：

```bash
node scripts/build-manual-video-assets.mjs
```

如需重新合成视频，可使用 `ffmpeg` 将 `slides/slide_*.png` 与 `narration.wav` 合成 MP4。

说明：OpenAI 语音接口本次返回额度不足，因此成片使用 Windows 本机中文语音合成。后续账户额度恢复后，可以用 `speech` 脚本重新生成更自然的 AI 旁白。
