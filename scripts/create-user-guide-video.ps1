param(
  [string]$Output = "docs/literature-workbench-user-guide.mp4"
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Speech

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$work = Join-Path $root "tmp\user-guide-video"
$slidesDir = Join-Path $work "slides"
$audioDir = Join-Path $work "audio"
$videoDir = Join-Path $work "video"
New-Item -ItemType Directory -Force -Path $slidesDir, $audioDir, $videoDir | Out-Null

$slides = @(
  @{
    Title = "文献工作台：从上传到综述素材";
    Bullets = @(
      "目标：把 PDF 变成可检索、可摘录、可归档、可引用的科研材料",
      "主流程：上传识别 → 体检确认 → 阅读摘录 → 证据链 → 知识网络 → 文献矩阵 → 导出",
      "原则：AI 只给建议，所有关键结论都需要来源和人工确认"
    );
    Narration = "欢迎使用文献工作台。本视频按照真实科研流程，演示从上传文献到形成综述素材的完整路径。"
  },
  @{
    Title = "第一步：上传并自动识别";
    Bullets = @(
      "进入文献库，点击上传文献，可以选择单篇 PDF、多篇 PDF 或 ZIP 包",
      "上传后系统会保存文件、提取文本、识别题名作者期刊，并生成自动摘要",
      "如果识别不完整，系统会把这篇文献放入待确认队列"
    );
    Narration = "第一步是在文献库上传文献。上传完成后，系统会立即做文本提取、题名识别、摘要快读和归档建议。"
  },
  @{
    Title = "第二步：看文献体检报告";
    Bullets = @(
      "体检分表示这篇文献能否被可靠用于矩阵、证据链和知识网络",
      "重点检查：题名、作者、期刊、年份、摘要、PDF 文本质量和 OCR 状态",
      "黄色或红色项目需要先补全，再进入后续整理"
    );
    Narration = "第二步是看文献体检报告。它会告诉你哪里已经可靠，哪里还需要补作者、期刊、摘要或 OCR。"
  },
  @{
    Title = "第三步：阅读、摘录、翻译和改写";
    Bullets = @(
      "进入 PDF 阅读页，左侧看原文，右侧处理可读文本",
      "在可读文本中选中一句或一段，保存为摘录，或执行翻译和学术改写",
      "改写结果会保留来源，并显示需要人工复核"
    );
    Narration = "第三步是精读。建议先在可读文本中选句，保存摘录，再按需要翻译、改写或搜索相似内容。"
  },
  @{
    Title = "第四步：建立观点证据链";
    Bullets = @(
      "把重要摘录转化为观点证据：观点、原文、解释、来源和适用位置",
      "系统会判断观点可信度：候选观点、待补证据或较可靠观点",
      "证据链的价值是让综述中的每句话都能追溯到原文"
    );
    Narration = "第四步是证据链。它把观点和原文证据绑定起来，帮助你判断哪些结论可以写，哪些还需要补文献。"
  },
  @{
    Title = "第五步：沉淀知识网络";
    Bullets = @(
      "知识网络连接主题、理论、方法、变量、观点、证据和文献",
      "节点点亮后，可以继续补充支持文献、摘录和自己的理解",
      "高频节点适合发展为综述中的理论脉络或方法比较"
    );
    Narration = "第五步是知识网络。它不是普通标签，而是把主题、理论、方法、变量和证据组织成可生长的网络。"
  },
  @{
    Title = "第六步：生成文献矩阵";
    Bullets = @(
      "文献矩阵会整理主题、对象、区域、方法、理论、变量、结论、创新点和局限性",
      "可靠结论可以进入综述草稿，候选结论需要人工复核",
      "缺少证据的行会提示你回到阅读页补摘录"
    );
    Narration = "第六步是生成文献矩阵。矩阵不只是表格，还会提示哪些结论可靠，哪些需要继续找证据。"
  },
  @{
    Title = "第七步：导出与继续写作";
    Bullets = @(
      "可以导出 Markdown、CSV、BibTeX、RIS 和 Word 兼容文本",
      "引用导出前，先确认作者、年份、期刊和 DOI",
      "后续可继续接入真实 AI、增强 OCR、Zotero 同步和 Word 插件"
    );
    Narration = "最后一步是导出。你可以导出矩阵、证据链和参考文献，再进入论文综述写作。"
  }
)

function Draw-Slide {
  param(
    [hashtable]$Slide,
    [string]$Path
  )

  $width = 1920
  $height = 1080
  $bmp = New-Object System.Drawing.Bitmap $width, $height
  $graphics = [System.Drawing.Graphics]::FromImage($bmp)
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit

  $bg = [System.Drawing.Color]::FromArgb(248, 250, 247)
  $ink = [System.Drawing.Color]::FromArgb(28, 39, 54)
  $muted = [System.Drawing.Color]::FromArgb(83, 99, 122)
  $teal = [System.Drawing.Color]::FromArgb(17, 130, 118)
  $lightTeal = [System.Drawing.Color]::FromArgb(220, 244, 239)

  $graphics.Clear($bg)
  $graphics.FillRectangle((New-Object System.Drawing.SolidBrush $teal), 0, 0, 18, $height)
  $graphics.FillRectangle((New-Object System.Drawing.SolidBrush $lightTeal), 90, 120, 1740, 760)

  $titleFont = New-Object System.Drawing.Font "Microsoft YaHei UI", 54, ([System.Drawing.FontStyle]::Bold)
  $bodyFont = New-Object System.Drawing.Font "Microsoft YaHei UI", 34, ([System.Drawing.FontStyle]::Regular)
  $smallFont = New-Object System.Drawing.Font "Microsoft YaHei UI", 24, ([System.Drawing.FontStyle]::Regular)

  $graphics.DrawString($Slide.Title, $titleFont, (New-Object System.Drawing.SolidBrush $ink), 140, 90)
  $graphics.DrawString("Literature Workbench / 文献工作台", $smallFont, (New-Object System.Drawing.SolidBrush $teal), 140, 990)

  $y = 245
  foreach ($bullet in $Slide.Bullets) {
    $graphics.FillEllipse((New-Object System.Drawing.SolidBrush $teal), 150, ($y + 14), 18, 18)
    $rect = New-Object System.Drawing.RectangleF 195, $y, 1510, 120
    $graphics.DrawString($bullet, $bodyFont, (New-Object System.Drawing.SolidBrush $muted), $rect)
    $y += 145
  }

  $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose()
  $bmp.Dispose()
}

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice = $synth.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -eq "zh-CN" } | Select-Object -First 1
if ($voice) {
  $synth.SelectVoice($voice.VoiceInfo.Name)
}
$synth.Rate = -1
$synth.Volume = 100

$concatList = Join-Path $videoDir "concat.txt"
Remove-Item -Force -ErrorAction SilentlyContinue $concatList

for ($i = 0; $i -lt $slides.Count; $i++) {
  $index = "{0:D2}" -f ($i + 1)
  $imagePath = Join-Path $slidesDir "slide-$index.png"
  $audioPath = Join-Path $audioDir "slide-$index.wav"
  $segmentPath = Join-Path $videoDir "segment-$index.mp4"

  Draw-Slide -Slide $slides[$i] -Path $imagePath
  $synth.SetOutputToWaveFile($audioPath)
  $synth.Speak($slides[$i].Narration)
  $synth.SetOutputToNull()

  & ffmpeg -hide_banner -loglevel error -y -loop 1 -i $imagePath -i $audioPath -c:v libx264 -tune stillimage -c:a aac -b:a 160k -pix_fmt yuv420p -shortest -vf "scale=1920:1080,format=yuv420p" $segmentPath | Out-Null
  Add-Content -LiteralPath $concatList -Value ("file 'segment-$index.mp4'")
}

$outPath = Join-Path $root $Output
$outDir = Split-Path -Parent $outPath
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
Push-Location $videoDir
try {
  & ffmpeg -hide_banner -loglevel error -y -f concat -safe 0 -i "concat.txt" -c copy $outPath | Out-Null
} finally {
  Pop-Location
}

Write-Host "Created guide video: $outPath"


