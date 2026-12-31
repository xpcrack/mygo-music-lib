#!/bin/sh
# 点赞下载（远端保险库）：YouTube 音频转 mp3，再 ssh 送到远端（音乐留 PC）
# 用法: fetch-yt-remote.sh <sshHost> <remoteDir> <relPath.mp3> <videoId> <cookies> <ytdlp> <node> <ffmpeg>
set -u
host="$1"; dir="$2"; rel="$3"; vid="$4"; ck="$5"; yt="$6"; node="$7"; ff="$8"
case "$host$dir$rel$vid" in
  *"'"*) echo "ERR unsafe argument"; exit 1 ;;
esac
tmp=$(mktemp -d "${TMPDIR:-/tmp}/songvault-yt.XXXXXX") || exit 1
trap 'rm -rf "$tmp"' EXIT
here=$(dirname "$0")
"$here/yt-get.sh" "$tmp/song.mp3" "$vid" "$ck" "$yt" "$node" "$ff" mp3 || exit 1
out="$dir/$rel"
updir=$(dirname "$out")
ssh -o BatchMode=yes -o ConnectTimeout=10 "$host" \
  "mkdir -p '$updir' && cat > '$out.part' && mv -f '$out.part' '$out' && echo OK && stat -c %s '$out'" < "$tmp/song.mp3"
