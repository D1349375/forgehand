# Writes the sample WAV files for the opt-in real voice check (voice design section 11, decision 12).
# Windows speech engine (System.Speech, built in) into OutDir, plus voice-samples.json with each file's length.
# The files play as Chromium's fake microphone. This script calls no network service and reads no key.
#
# Usage (run by scripts/verify-real-voice.ts, or by hand):
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/make-voice-sample.ps1 -OutDir artifacts/local/voice
#
# Scenario a: the English demo sentence, a pause, then the follow-up command.
# Scenario b: one Traditional Chinese sentence with a part list and a number (needs an installed zh-TW voice).
# Scenario c: the English demo sentence only; the test holds the agent run past the 30 s service idle timeout.
# If the machine has no voice for a culture, the script stops with a message and does not fall back.
# The Chinese text is written as code points so this file stays plain ASCII (Windows PowerShell 5.1 reads BOM-less files as ANSI).
param(
  [Parameter(Mandatory = $true)][string]$OutDir
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech

$zhCodes = @(20570,19968,20491,25163,29872,65292,35041,38754,26377,38651,27744,12289,38651,36335,26495,21644,38663,21205,39340,36948,12290)
$zhSentence = -join ($zhCodes | ForEach-Object { [char]$_ })
$englishDemo = 'Make a wristband with a battery, a circuit board and a vibration module.'
$followUp = 'Now explode it.'

$scenarios = @(
  @{ key = 'a'; file = 'scenario-a.wav'; culture = 'en-US'; sentences = @($englishDemo, $followUp) },
  @{ key = 'b'; file = 'scenario-b.wav'; culture = 'zh-TW'; sentences = @($zhSentence) },
  @{ key = 'c'; file = 'scenario-c.wav'; culture = 'en-US'; sentences = @($englishDemo) }
)

$sampleRate = 16000
$bytesPerSecond = $sampleRate * 2  # 16-bit mono

# Length of the audio data in seconds, read from the WAV's data chunk.
function Get-WavSeconds([string]$path) {
  $bytes = [System.IO.File]::ReadAllBytes($path)
  $offset = 12
  while ($offset + 8 -le $bytes.Length) {
    $id = [System.Text.Encoding]::ASCII.GetString($bytes, $offset, 4)
    $size = [BitConverter]::ToUInt32($bytes, $offset + 4)
    if ($id -eq 'data') { return [Math]::Round($size / $bytesPerSecond, 2) }
    $offset += 8 + $size + ($size % 2)
  }
  throw "no data chunk in $path"
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$manifest = [ordered]@{}

foreach ($scenario in $scenarios) {
  $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
  try {
    $voice = $synth.GetInstalledVoices() |
      Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -eq $scenario.culture } |
      Select-Object -First 1
    if (-not $voice) {
      throw "No installed speech voice for $($scenario.culture). Install one, or record the sample yourself (decision 12, fallback)."
    }
    $synth.SelectVoice($voice.VoiceInfo.Name)
    $format = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo($sampleRate, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
    $builder = New-Object System.Speech.Synthesis.PromptBuilder
    $builder.Culture = [System.Globalization.CultureInfo]::GetCultureInfo($scenario.culture)
    for ($index = 0; $index -lt $scenario.sentences.Count; $index++) {
      if ($index -gt 0) { $builder.AppendBreak([TimeSpan]::FromSeconds(4)) }
      $builder.AppendText($scenario.sentences[$index])
    }
    # One second of silence at the end, so the last words are not cut off by the end of the file.
    $builder.AppendBreak([TimeSpan]::FromSeconds(1))
    $path = Join-Path $OutDir $scenario.file
    $synth.SetOutputToWaveFile($path, $format)
    try {
      $synth.Speak($builder)
    } finally {
      $synth.SetOutputToNull()
    }
    $manifest[$scenario.key] = [ordered]@{
      file = $scenario.file
      culture = $scenario.culture
      durationS = Get-WavSeconds $path
      sentences = $scenario.sentences
    }
    Write-Output "wrote $path ($($manifest[$scenario.key].durationS) s, voice $($voice.VoiceInfo.Name))"
  } finally {
    $synth.Dispose()
  }
}

# Written without a byte-order mark: the spec parses the file with JSON.parse.
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText((Join-Path $OutDir 'voice-samples.json'), ($manifest | ConvertTo-Json -Depth 4), $utf8NoBom)
Write-Output 'wrote voice-samples.json'
