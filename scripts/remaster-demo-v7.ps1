param(
  [string]$RawVideo = "output/demo-video/literature-workbench-demo-v7-real-paper-raw.webm",
  [string]$OverviewVideo = "output/demo-video/literature-workbench-demo-v5.mp4",
  [string]$OutDir = "output/demo-video"
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech

$root = Resolve-Path (Join-Path $PSScriptRoot "..")
$out = Join-Path $root $OutDir
$raw = Join-Path $root $RawVideo
$overview = Join-Path $root $OverviewVideo
$work = Join-Path $out "v7-remaster-work"
$audioDir = Join-Path $work "audio"
New-Item -ItemType Directory -Force -Path $work, $audioDir | Out-Null

$trimmedVideo = Join-Path $out "literature-workbench-demo-v7-real-paper-video-only.mp4"
$realVoice = Join-Path $out "literature-workbench-demo-v7-real-paper-voice.wav"
$realFinal = Join-Path $out "literature-workbench-demo-v7-real-paper.mp4"
$fullFinal = Join-Path $out "literature-workbench-demo-v7-full.mp4"
$srtPath = Join-Path $out "literature-workbench-demo-v7-real-paper.srt"

$steps = @(
  @{ Duration = 5.436; Text = "第一步，进入上传整理页。真实操作从这里开始：把 PDF 拖进来，或者点击选择文件。" },
  @{ Duration = 6.181; Text = "文件选中后，页面会显示文件名、类型和大小，用户先确认自己没有选错文献。" },
  @{ Duration = 9.220; Text = "点击开始上传后，系统会保存 PDF，提取正文，并生成题名、摘要和 AI 精读候选。" },
  @{ Duration = 8.385; Text = "处理完成后，进入这篇文献的详情页。题名、作者、期刊、年份和 DOI 会集中展示。" },
  @{ Duration = 6.380; Text = "这里展示处理链路：保存文件、读取正文、识别元数据，再生成 AI 候选和后续整理建议。" },
  @{ Duration = 6.198; Text = "先核对题名、作者、年份和 DOI。缺期刊会明确提示，不会假装已经识别成功。" },
  @{ Duration = 7.177; Text = "AI 精读卡片会把论文拆成研究方向、理论、方法、结果、观点和研究空白，先给用户一个可复核的阅读框架。" },
  @{ Duration = 5.746; Text = "绿色卡片表示已经采用，黄色卡片表示还要补证据。用户一眼就能知道哪些内容可靠，哪些需要回到原文核对。" },
  @{ Duration = 5.778; Text = "这一篇文献可以先确认信息，也可以直接进入阅读。系统不会把用户卡在补信息这一步。" },
  @{ Duration = 5.662; Text = "进入阅读页后，左侧 PDF 保留版式、页码和上下文。正式写作前，必须回到这里核对原文和页码。" },
  @{ Duration = 6.692; Text = "右侧可读文本适合选中关键句，再保存为摘录、候选证据，或送去翻译和学术改写。" }
)

function Format-SrtTime([double]$seconds) {
  $ts = [TimeSpan]::FromSeconds($seconds)
  return "{0:00}:{1:00}:{2:00},{3:000}" -f [Math]::Floor($ts.TotalHours), $ts.Minutes, $ts.Seconds, $ts.Milliseconds
}

function Get-MediaDuration([string]$path) {
  $value = & ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 $path
  return [double]::Parse(($value | Select-Object -First 1), [Globalization.CultureInfo]::InvariantCulture)
}

function New-Silence([string]$path, [double]$duration) {
  & ffmpeg -hide_banner -loglevel error -y -f lavfi -i "anullsrc=r=44100:cl=mono" -t $duration -c:a pcm_s16le $path | Out-Null
}

function Fit-AudioToDuration([string]$inPath, [string]$outPath, [double]$targetDuration) {
  $sourceDuration = Get-MediaDuration $inPath
  if ($sourceDuration -le 0.1) {
    New-Silence $outPath $targetDuration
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
  $filter = $filters -join ","
  & ffmpeg -hide_banner -loglevel error -y -i $inPath -filter:a $filter -ar 44100 -ac 1 -c:a pcm_s16le $outPath | Out-Null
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

Write-Srt $srtPath $steps

# Cut the recorded blank loading section: keep detail-page flow, then jump directly to the loaded reader page.
& ffmpeg -hide_banner -loglevel error -y -i $raw `
  -filter_complex "[0:v]trim=start=0:end=60.501,setpts=PTS-STARTPTS[v0];[0:v]trim=start=75.428,setpts=PTS-STARTPTS[v1];[v0][v1]concat=n=2:v=1:a=0[v]" `
  -map "[v]" -c:v libx264 -preset medium -crf 22 -pix_fmt yuv420p $trimmedVideo | Out-Null

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voice = $synth.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -eq "zh-CN" } | Select-Object -First 1
if ($voice) {
  $synth.SelectVoice($voice.VoiceInfo.Name)
}
$synth.Rate = 0
$synth.Volume = 100

$concatAudio = Join-Path $audioDir "concat.txt"
Remove-Item -Force -ErrorAction SilentlyContinue $concatAudio
for ($i = 0; $i -lt $steps.Count; $i++) {
  $index = "{0:D2}" -f ($i + 1)
  $rawAudio = Join-Path $audioDir "seg-$index-raw.wav"
  $fitAudio = Join-Path $audioDir "seg-$index.wav"
  $synth.SetOutputToWaveFile($rawAudio)
  $synth.Speak($steps[$i].Text)
  $synth.SetOutputToNull()
  Fit-AudioToDuration $rawAudio $fitAudio ([double]$steps[$i].Duration)
  Add-Content -LiteralPath $concatAudio -Value ("file 'seg-$index.wav'")
}

Push-Location $audioDir
try {
  & ffmpeg -hide_banner -loglevel error -y -f concat -safe 0 -i "concat.txt" -c copy $realVoice | Out-Null
} finally {
  Pop-Location
}

& ffmpeg -hide_banner -loglevel error -y -i $trimmedVideo -i $realVoice `
  -c:v copy -c:a aac -b:a 160k -shortest $realFinal | Out-Null

$concatVideo = Join-Path $work "concat-full.txt"
$concatLines = @(
  ("file '{0}'" -f ($overview -replace "\\", "/")),
  ("file '{0}'" -f ($realFinal -replace "\\", "/"))
)
[IO.File]::WriteAllText($concatVideo, ($concatLines -join "`n"), [Text.UTF8Encoding]::new($false))
& ffmpeg -hide_banner -loglevel error -y -f concat -safe 0 -i $concatVideo -c copy $fullFinal | Out-Null

Write-Host "Created: $realFinal"
Write-Host "Created: $fullFinal"


