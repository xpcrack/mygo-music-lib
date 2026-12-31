#!/bin/sh
# 下载一条直链到本地文件（MyGo Music 插件「我的收藏」用）
# 用法: fetch.sh <out> <url> <referer> <user-agent>
set -u
out="$1"; url="$2"; referer="$3"; ua="$4"
dir=$(dirname "$out")
mkdir -p "$dir" || { echo "ERR mkdir $dir"; exit 1; }
tmp="$out.part"
err="$out.err"
if curl -fL --retry 2 --retry-delay 1 --connect-timeout 15 --max-time 900 \
  -A "$ua" -e "$referer" -o "$tmp" "$url" 2>"$err"; then
  mv -f "$tmp" "$out" || { echo "ERR mv $out"; exit 1; }
  rm -f "$err"
  sz=$(wc -c < "$out" | tr -d ' ')
  echo "OK $out $sz"
  exit 0
else
  echo "ERR curl failed: $(tail -n 1 "$err" 2>/dev/null)"
  rm -f "$tmp" "$err"
  exit 1
fi
