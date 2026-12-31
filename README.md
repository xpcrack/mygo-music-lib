# SongVault — MyGo Music 插件

[English](#english) · 给 [MyGo Music](https://github.com/egoist/mygo-music) 的**统一收藏清单**：
收藏不落在任何音乐平台账号里，点红心就自动下载一份音频到本地。

## 它解决什么

MyGo Music 的收藏是按插件分的——每个插件的「我的收藏」就是那个平台的账号收藏。
平台下架一首歌，那一行就灰了／没了，而且你没法在一个地方看到自己所有的喜欢。

这个插件把收藏放在**它自己这边**：

- **点赞 = 收藏 + 落盘**：点红心时把曲目元数据（歌名 / 艺人 / 专辑 / 封面 / 时长）写进插件自己的 storage，并在后台下载一份音频到本地
- **我的收藏**：读的是插件自己的清单，不随任何平台下架而消失
- **播放优先本地**：已下好的歌直接播本地文件（离线也能听）；没下好就走在线源
- **取消点赞**只从清单移除，**不删本地文件**
- 搜索 / 取流走 `flac.music.hi.cn` 的 **myhkw 平台**（`wy` / `kw` 两路，2026-12 上游改版后的新接口；旧的 wyy/kuwo 直连已失效）

## 安装

在 MyGo Music 里：

```
mygo-music://install-plugin?repo=xpcrack/mygo-music-lib
```

或者：设置 → 插件 → `+` → 填仓库地址 `https://github.com/xpcrack/mygo-music-lib`。

装好后去 **设置 → 插件 → My Library → Allow Programs** 点允许（下载用的 `bin/fetch.sh` 要这个权限，
不点的话点赞会失败并提示 `spawn needs the process permission ...`）。

## 设置

| key | 说明 |
|---|---|
| `downloadDir` | 下载目录。留空 = 插件数据目录下的 `downloads/`；填绝对路径就存到那里（如外置盘） |
| `sshHost` | **远程保险库**（可选）：填了 ssh 主机名（如 `my-pc`）就不存本机，而是 ssh 过去在远端 curl 落盘；留空 = 存本机 |
| `remoteDir` | 远端存放目录，默认 `/data/music` |
| `remoteURL` | 远端对应这个目录的 http 地址（带 Range 的静态文件服务），播放时用。如 `http://100.64.0.1:8899` |

## 文件布局

下载落盘的路径按主流本地音乐库的约定（按标签分目录，文件名用歌名）：

```
<根>/<艺人>/<专辑>/<歌名>.<ext>
例：/data/music/周国贤/地下街/地下街.mp3
```

- 路径段会清洗掉 `/ \ : * ? " < > |` 和控制字符并限长；空字段写 `Unknown Artist` 等占位
- 上游不给曲目序号 / 年份，所以没有 `NN - ` 前缀；同名同艺人同专辑会覆盖
- 这类布局 Navidrome / Jellyfin / Plex / beets 都能直接扫（管库时真正起作用的是 MP3 的 ID3 标签；
  想要自动打标签整理可以用 beets）
- 已下载的旧文件不会被改名，收藏记录里存的就是当时文件名

## 远程保险库：音乐存另一台机器（可选）

> 下面示例里的 `my-pc` / `100.64.0.1` / `192.168.1.10` / `/data/music` 都是占位符，换成你自己的。

Mac 磁盘小、PC 硬盘大：可以把 mp3/flac 全放 PC，Mac 上一个字节都不存。

1. PC 上开一个只读静态文件服务（**要支持 Range**，否则不能拖进度条），见 [`examples/`](examples/)（Caddy 配置 + systemd 单元），目录设为 `/data/music`
2. 确认 Mac 能 `ssh my-pc` 免密登录 PC
3. 插件设置里填：`sshHost=my-pc`、`remoteDir=/data/music`、`remoteURL=http://100.64.0.1:8899`

之后：点赞 → Mac 上跑 `ssh my-pc "curl … -o /data/music/xxx.flac"`（下载直接落在 PC）→ 播放 → 返回
`http://100.64.0.1:8899/xxx.flac` 由 MyGo 直接拉流。PC 睡眠时下载会失败（下次插件加载自动重试），播放会出错。

## 已知边界

- `bin/fetch.sh` 依赖 `/bin/sh` + `curl`（macOS / Linux 自带）；Windows 不支持
- 时长：myhkw 搜索结果里没有 duration，wy 的 id 就是网易云 id，用 music.163.com 的 song/detail 批量补（一次 20 个）
- 上游是第三方聚合站：只提供 MP3（`getUrl` 传 flac 会报「仅支持 MP3 音频」）；
  取流要用搜索结果里的 `time`/`sign`（会过期，插件会在播放/下载时按歌名重搜刷新）；
  部分关键词被上游屏蔽（实测 `周杰伦` 两路都返回 0，`七里香`/`稻香`/`邓紫棋` 正常）
- 取消点赞不删文件；要清磁盘自己去下载目录删
- 曲目 id 形如 `wyy:<id>` / `kuwo:<id>`：**同一首歌在不同平台是两条记录**（按 ISRC / 歌名去重还没做）
- 插件没有文件系统 API，所以没法检查本地文件是否还在：删了文件会播失败，重新取消再点赞即可重下

## 开发 / 测试

```bash
node --check index.js
node test/harness.mjs     # 本机模式：搜索 → 点赞 → 下载 → liked/isLiked → stream file:// → 取消点赞

# 远程保险库模式（在 Mac 上跑，ssh 到 PC 下载、从 http 拉流）
VAULT_SSH=my-pc VAULT_DIR=/data/music VAULT_URL=http://100.64.0.1:8899 node test/harness.mjs
```

`test/harness.mjs` 用 `node:child_process` 真起 `bin/fetch.sh` / `bin/fetch-remote.sh`，不需要开 GUI。

## 许可与致谢

MIT。搜索 / 取流 / 榜单 / 歌单部分改写自 [yunforge/mygo-music-download](https://github.com/yunforge/mygo-music-download)（MIT）。
本项目不提供、不托管任何音乐内容；仅调用第三方公开接口，供个人学习与自用。喜欢请支持正版。

---

## English

**SongVault** — a [MyGo Music](https://github.com/egoist/mygo-music) plugin that gives you one liked list
that belongs to you, not to a streaming service.

Liking a song snapshots its metadata into the plugin's own storage and downloads the audio to disk in the
background. Playback prefers the local file (`file://`) and falls back to the online source. Unliking only
removes the entry — local files are kept.

Optional **remote vault**: set `sshHost` / `remoteDir` / `remoteURL` and the download runs on another machine
over ssh (files never touch this Mac's disk), with playback streaming from that machine's static file server.
See `examples/` for a Caddy config + systemd unit. Search aggregates NetEase Cloud Music and Kuwo
(via `flac.music.hi.cn`). Install with the `mygo-music://` link above, then grant **Allow Programs** in
Settings → Plugins → My Library. macOS / Linux only. MIT.
