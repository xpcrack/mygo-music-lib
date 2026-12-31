#!/bin/sh
# 点赞下载（本机）：YouTube 音频转成 mp3 存到 out
# 用法: fetch-yt.sh <out.mp3> <videoId> <cookies> <ytdlp> <node> <ffmpeg>
set -u
here=$(dirname "$0")
exec "$here/yt-get.sh" "$1" "$2" "$3" "$4" "$5" "$6" mp3
