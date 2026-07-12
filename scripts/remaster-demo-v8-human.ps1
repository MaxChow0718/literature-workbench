param(
  [string]$OutDir = "output/demo-video"
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$out = Join-Path $root $OutDir
$work = Join-Path $out "v8-human-work"
$audioDir = Join-Path $work "audio"
New-Item -ItemType Directory -Force -Path $work, $audioDir | Out-Null

$overviewRaw = Join-Path $out "literature-workbench-demo-v5-raw.webm"
$realRaw = Join-Path $out "literature-workbench-demo-v7-real-paper-video-only.mp4"
$overviewFinal = Join-Path $out "literature-workbench-demo-v8-overview-human.mp4"
$realFinal = Join-Path $out "literature-workbench-demo-v8-real-paper-human.mp4"
$fullFinal = Join-Path $out "literature-workbench-demo-v8-full-human.mp4"

function Format-SrtTime([double]$seconds) {
  $ts = [TimeSpan]::FromSeconds([Math]::Max(0, $seconds))
  return "{0:00}:{1:00}:{2:00},{3:000}" -f [Math]::Floor($ts.TotalHours), $ts.Minutes, $ts.Seconds, $ts.Milliseconds
}

function Get-MediaDuration([string]$path) {
  $value = & ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 $path
  return [double]::Parse(($value | Select-Object -First 1), [Globalization.CultureInfo]::InvariantCulture)
}

function Fit-AudioToDuration([string]$inPath, [string]$outPath, [double]$targetDuration) {
  $sourceDuration = Get-MediaDuration $inPath
  if ($sourceDuration -le 0.1) {
    & ffmpeg -hide_banner -loglevel error -y -f lavfi -i "anullsrc=r=44100:cl=mono" -t $targetDuration -c:a pcm_s16le $outPath | Out-Null
    return
  }
  $ratio = $sourceDuration / $targetDuration
  $filters = @()
  while ($ratio -gt 2.0) {
    $filters += "atempo=2.0"
    $ratio = $ratio / 2.0
  }
  while ($ratio -lt 0.5) {
    $filters += "atempo=0.5"
    $ratio = $ratio / 0.5
  }
  $filters += ("atempo={0}" -f $ratio.ToString("0.0000", [Globalization.CultureInfo]::InvariantCulture))
  & ffmpeg -hide_banner -loglevel error -y -i $inPath -filter:a ($filters -join ",") -ar 44100 -ac 1 -c:a pcm_s16le $outPath | Out-Null
}

function Normalize-Durations([object[]]$items, [double]$targetDuration) {
  $sum = 0.0
  foreach ($item in $items) { $sum += [double]$item.Duration }
  if ($items.Count -gt 0) {
    $items[$items.Count - 1].Duration = [double]$items[$items.Count - 1].Duration + ($targetDuration - $sum)
  }
  return $items
}

function Write-Srt([string]$path, [object[]]$items) {
  $cursor = 0.0
  $blocks = New-Object System.Collections.Generic.List[string]
  for ($i = 0; $i -lt $items.Count; $i++) {
    $start = $cursor
    $end = $cursor + [double]$items[$i].Duration
    $blocks.Add(("{0}`r`n{1} --> {2}`r`n{3}" -f ($i + 1), (Format-SrtTime $start), (Format-SrtTime $end), $items[$i].Text))
    $cursor = $end
  }
  [IO.File]::WriteAllText($path, ($blocks -join "`r`n`r`n"), [Text.UTF8Encoding]::new($false))
}

function New-VoiceTrack([string]$prefix, [object[]]$items, [string]$outPath) {
  $dir = Join-Path $audioDir $prefix
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $concatAudio = Join-Path $dir "concat.txt"
  Remove-Item -Force -ErrorAction SilentlyContinue $concatAudio

  $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
  $voice = $synth.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -eq "zh-CN" } | Select-Object -First 1
  if ($voice) { $synth.SelectVoice($voice.VoiceInfo.Name) }
  $synth.Rate = -1
  $synth.Volume = 100

  for ($i = 0; $i -lt $items.Count; $i++) {
    $index = "{0:D2}" -f ($i + 1)
    $rawAudio = Join-Path $dir "seg-$index-raw.wav"
    $fitAudio = Join-Path $dir "seg-$index.wav"
    $synth.SetOutputToWaveFile($rawAudio)
    $synth.Speak($items[$i].Text)
    $synth.SetOutputToNull()
    Fit-AudioToDuration $rawAudio $fitAudio ([double]$items[$i].Duration)
    Add-Content -LiteralPath $concatAudio -Value ("file 'seg-$index.wav'")
  }

  Push-Location $dir
  try {
    & ffmpeg -hide_banner -loglevel error -y -f concat -safe 0 -i "concat.txt" -c copy $outPath | Out-Null
  } finally {
    Pop-Location
  }
}

function New-HumanVideo([string]$inputVideo, [object[]]$items, [string]$srtName, [string]$voiceName, [string]$outputName) {
  $duration = Get-MediaDuration $inputVideo
  $items = Normalize-Durations $items $duration
  $srtPath = Join-Path $out $srtName
  $voicePath = Join-Path $out $voiceName
  $outputPath = Join-Path $out $outputName
  Write-Srt $srtPath $items
  New-VoiceTrack ([IO.Path]::GetFileNameWithoutExtension($voiceName)) $items $voicePath

  $videoFile = Split-Path -Leaf $inputVideo
  $srtFile = Split-Path -Leaf $srtPath
  $voiceFile = Split-Path -Leaf $voicePath
  $outputFile = Split-Path -Leaf $outputPath
  $inputFull = [IO.Path]::GetFullPath($inputVideo)
  $targetFull = [IO.Path]::GetFullPath((Join-Path $out $videoFile))
  if ($inputFull -ne $targetFull) {
    Copy-Item -LiteralPath $inputVideo -Destination $targetFull -Force
  }

  Push-Location $out
  try {
    $filter = "drawbox=x=0:y=ih-260:w=iw:h=260:color=0x111827@1.0:t=fill,subtitles='$srtFile':charenc=UTF-8"
    & ffmpeg -hide_banner -loglevel error -y -i $videoFile -i $voiceFile -vf $filter -map 0:v:0 -map 1:a:0 -c:v libx264 -preset medium -crf 22 -pix_fmt yuv420p -c:a aac -b:a 160k -shortest $outputFile | Out-Null
  } finally {
    Pop-Location
  }
}

$overviewTexts = @(
  "先从首页开始。这个入口只回答一个问题：今天要处理哪篇文献？",
  "文献多了以后，不用先想分类。先看待确认项，把不可靠的信息挑出来。",
  "文献库不是文件夹，而是处理队列。多篇 PDF 可以一起进来，后面统一检查。",
  "刚识别完的文献会放在这里。先看题名和作者，明显不对的先改。",
  "详情页只保留当前最重要的任务：这篇文献现在缺什么，下一步去哪里。",
  "AI 给的是候选判断。你决定采用、修改，还是回原文补证据。",
  "精读卡片先给框架：问题、理论、方法、结果、贡献和空白。",
  "真正可靠的内容，都要能回到原文。这里不是让 AI 代写，而是帮你少迷路。",
  "阅读页左边看原文，右边处理文本。页码和语境始终留在旁边。",
  "看到有用的句子就先摘下来。以后写综述时，它就是可追溯的材料。",
  "证据链把观点、原文、解释和文献来源放到一起。",
  "候选证据只算线索。确认以后，它才会进入综述和知识网络。",
  "知识网络不是普通标签。它把主题、理论、方法和研究空白连起来。",
  "点进节点，可以看到支撑文献和证据句，知道这个判断有多稳。",
  "综述素材不是直接生成论文，而是把可核对的材料整理成写作骨架。",
  "矩阵适合比较多篇文献：谁研究什么，用什么方法，得出什么结论。",
  "设置页主要看两件事：OCR 能不能用，导出格式够不够。",
  "最后把摘录、证据链、矩阵和参考文献带到 Word 或 Zotero。"
)
$overviewItems = @()
foreach ($text in $overviewTexts) { $overviewItems += @{ Duration = 5.6; Text = $text } }

$realDurations = @(5.436, 6.181, 9.220, 8.385, 6.380, 6.198, 7.177, 5.746, 5.778, 5.662, 6.692)
$realTexts = @(
  "现在放进一篇真实英文文献。先把 PDF 交给工作台。",
  "这里先确认文件有没有选错。文件名、类型和大小都要看一眼。",
  "上传后系统开始读文献。你不需要先手动建标签或文件夹。",
  "识别完成后，先看题名、作者、年份和期刊。引用质量从这里开始。",
  "处理链路告诉你：哪些已经完成，哪些还等你确认。",
  "如果期刊缺失，系统会明说。宁可待补，也不把错信息写进库。",
  "AI 精读先给阅读框架。它应该像导师提醒你：这篇文章从哪些角度读。",
  "绿色是已经可用的判断；黄色说明还要回原文找证据。",
  "信息不完整也能先阅读。读文献不能被表单卡住。",
  "阅读页保留 PDF 原文。写作前回到这里核对页码和语境。",
  "可读文本负责选句和沉淀材料。选中的句子可以变成摘录、证据或翻译。"
)
$realItems = @()
for ($i = 0; $i -lt $realTexts.Count; $i++) {
  $realItems += @{ Duration = $realDurations[$i]; Text = $realTexts[$i] }
}

New-HumanVideo $overviewRaw $overviewItems "literature-workbench-demo-v8-overview-human.srt" "literature-workbench-demo-v8-overview-human.wav" "literature-workbench-demo-v8-overview-human.mp4"
New-HumanVideo $realRaw $realItems "literature-workbench-demo-v8-real-paper-human.srt" "literature-workbench-demo-v8-real-paper-human.wav" "literature-workbench-demo-v8-real-paper-human.mp4"

$concatVideo = Join-Path $work "concat-v8-full.txt"
$concatLines = @(
  ("file '{0}'" -f ($overviewFinal -replace "\\", "/")),
  ("file '{0}'" -f ($realFinal -replace "\\", "/"))
)
[IO.File]::WriteAllText($concatVideo, ($concatLines -join "`n"), [Text.UTF8Encoding]::new($false))
& ffmpeg -hide_banner -loglevel error -y -f concat -safe 0 -i $concatVideo -c copy $fullFinal | Out-Null

Write-Host "Created: $overviewFinal"
Write-Host "Created: $realFinal"
Write-Host "Created: $fullFinal"




