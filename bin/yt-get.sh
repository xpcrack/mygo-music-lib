#!/bin/sh
# 用 yt-dlp 取一条 YouTube 音频：mp3（转码）或 m4a（原样）
# 用法: yt-get.sh <out> <videoId> <cookies> <ytdlp> <node> <ffmpeg> <mp3|m4a>
#   后三个可传空字符串；cookies 为空就不带 cookies。
set -u
out="$1"; vid="$2"; ck="$3"; yt="$4"; node="$5"; ff="$6"; mode="${7:-mp3}"
dir=$(dirname "$out")
mkdir -p "$dir" || { echo "ERR mkdir $dir"; exit 1; }
tmp=$(mktemp -d "${TMPDIR:-/tmp}/songvault-yt.XXXXXX") || exit 1
trap 'rm -rf "$tmp"' EXIT
if [ "$mode" = "m4a" ]; then
  set -- "$yt" --no-warnings --no-playlist --no-progress -f "140/bestaudio[ext=m4a]" -o "$tmp/song.%(ext)s"
else
  set -- "$yt" --no-warnings --no-playlist --no-progress -f "140/bestaudio[ext=m4a]" \
    -x --audio-format mp3 --audio-quality 0 -o "$tmp/song.%(ext)s"
fi
[ -n "$node" ] && set -- "$@" --js-runtimes "node:$node"
[ -n "$ff" ] && set -- "$@" --ffmpeg-location "$ff"
[ -n "$ck" ] && set -- "$@" --cookies "$ck"
"$@" "https://www.youtube.com/watch?v=$vid" >/dev/null 2>"$tmp/err" || {
  echo "ERR ytdlp: $(tail -n 1 "$tmp/err" 2>/dev/null)"
  exit 1
}
f=$(ls "$tmp"/song.* 2>/dev/null | head -1)
[ -n "$f" ] && [ -s "$f" ] || { echo "ERR no output"; exit 1; }
mv -f "$f" "$out" || { echo "ERR mv $out"; exit 1; }
echo "OK $out $(wc -c < "$out" | tr -d ' ')"
