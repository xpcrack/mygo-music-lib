#!/bin/sh
# 在远端主机上 curl 下载（音乐留 PC，不占 Mac 磁盘）
# 用法: fetch-remote.sh <sshHost> <remoteDir> <fileName> <url> <referer> <user-agent>
set -u
host="$1"; dir="$2"; name="$3"; url="$4"; referer="$5"; ua="$6"
case "$dir$name$url$referer$ua" in
  *"'"*) echo "ERR unsafe argument"; exit 1 ;;
esac
out="$dir/$name"
updir=$(dirname "$out")
res=$(ssh -o BatchMode=yes -o ConnectTimeout=10 "$host" \
  "mkdir -p '$updir' && curl -fsSL --retry 2 --retry-delay 1 --connect-timeout 15 --max-time 900 -A '$ua' -e '$referer' -o '$out.part' '$url' && mv -f '$out.part' '$out' && echo OK && stat -c %s '$out'" 2>&1)
rc=$?
echo "$res"
exit "$rc"
