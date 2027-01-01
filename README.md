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
- **YouTube 兜底**：国内站搜不到的歌（被下架 / 没版权）同一次搜索里用 `yt-dlp` 搜 YouTube，结果直接混在列表里；点赞照样落盘到保险库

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
| `ytCookies` | yt-dlp 用的 Netscape `cookies.txt`（可选）。留空 = 用同级 `youtube-music` 插件导出的 `cookies.txt`；YouTube 要登录/防 bot 校验时带上更稳 |

## YouTube 源（被下架的歌）

搜索时除了 myhkw，还会查 **YouTube Music**（`music.youtube.com` 的 innertube `search`，WEB_REMIX 客户端 + 歌曲过滤，匿名可用），结果并进同一个列表，id 形如 `yt:<videoId>`：

- 结果就是结构化歌曲：歌名 / 艺人 / 专辑 / 时长（与聚合站字段一致），**排在聚合站结果前面**
- **翻页**：YouTube Music 一次 20 条，用响应里的 `nextContinuationData.continuation` token 接着要下一页；app 的「加载更多」（offset）会跟着要，每页 20 条并去重，直到没有 token
- YouTube Music 也搜不到时，退回 `yt-dlp "ytsearch10:<关键词>"` 视频搜索（标题 / 频道名 / 时长），只在聚合站没命中时才排前面
- **播放**：googlevideo 直链会被 403，所以 `stream()` 先让 `yt-dlp` 把音频（`140` m4a）落到 `plugin-data/my-lib/yt-cache/<videoId>.m4a`，返回 `file://` 给 App 播
- **点赞下载**：`yt-dlp` 转成 mp3 → 本机 `downloadDir`，或（远程保险库模式）ssh 送过去，文件名同样按 `<艺人>/<专辑>/<歌名>.mp3`

### 歌手页 / 专辑页 / 分类搜索

YouTube Music 的 innertube 还有 `browse` 接口，所以能像主流音乐软件那样点进去看：

- 搜索结果里的 `artists[].id` 是 YouTube 频道 id（`UC…`）、`album.id` 是专辑 id（`MPREb_…`）；App 点歌手名 / 专辑名会调插件导出的 `artist({id})` / `album({id})`
- `artist(id)` → `{artist:{id,name,imageUrl}, tracks, albums}`：`tracks` 取歌手页「热门歌曲」shelf 的 `bottomEndpoint` 播放列表（最多 100 首，带时长）；`albums` 取货架「更多」的 discography 网格（专辑 + 单曲/EP，周杰伦 45 张），按发行年份**倒序**
- `album(id)` → `{album:{id,name,imageUrl,artists,released}, tracks (曲目，含时长)}`
- 搜索 tab 的 `kind: "artists"` / `"albums"` 也走 YouTube Music（聚合站只有歌）；专辑 tab 同样按年份倒序
- 聚合站（网易云）来的歌没有艺人/专辑 id，歌手名不可点

### 收藏歌手 → 侧栏入口

点歌手页的「关注」会调插件 `followArtist({id,on})`，关注的歌手存在插件 storage（键 `followed`）；同时导出 `playlists()` 把每位关注的歌手做成一个 `mine: true` 的虚拟歌单（id `artist:<browseId>`），App 会把它列在侧栏 **My Playlists** 下：

- 点侧栏里的歌手 = `playlist({id})` → 该歌手名下**我点过赞的歌**（先按艺人 id `UC…` 匹配，再按艺人名兜底，兼容聚合站来的歌）
- 侧栏右键删除该条目 → `deletePlaylist` = 取消关注；歌手页「Following」也能取消
- App 的侧栏清单是缓存的（`loadMine` 只在启动 / 窗口切回前台超过 30 秒 / 歌单变动时跑），所以刚点完关注要切一下别的窗口再回来，侧栏才刷新

### 导入别家的歌单（网易云 / Spotify）

插件设置里多一项 `importPlaylists`：把歌单链接粘进去（空格或换行分隔，可写 `名字|链接`，`#` 开头是注释），侧栏 **My Playlists** 就会多出这些歌单。

- **网易云**：`https://music.163.com/playlist?id=123456`（或直接写 id）。自己的「我喜欢的音乐」这类私有歌单要在插件设置 `netease cookie` 里填网页版 Cookie，否则拉不到。曲目映射成 `myhkw:wy:<网易云 id>`，走已有的聚合站取流，能播能下；上限 5000 首（4000 首 ≈ 2.6s，存进缓存后二次打开 ~10ms）。聚合站里没有的歌，播放时会退一步用 YouTube 搜同名曲。
- **Spotify**：`https://open.spotify.com/playlist/XXXX`（匿名读 embed 页拿曲目表，不需要账号）。曲目 id 是 `sp:<trackId>`，列表里先按原名/原艺人显示；**不批量预搜**（连续几十次搜索会被 YouTube 判成机器人，出口 IP 会被 403），播放或下载那一刻才去 YouTube Music 搜一条并记住 videoId，之后秒播。
- 歌单信息 / 曲目缓存 12 小时；Spotify 曲目没有专辑封面（只有歌名、艺人、时长）。
- 侧栏右键可以删掉导入的歌单（插件会把它藏起来并清缓存；设置里那一行保留）。想再次导入同一歌单：把设置里那一行删掉保存、再粘回去保存（或改个名字）即可；打开歌单时缓存超过 1 分钟也会在后台自动重拉一次，不用手动刷新。

### 网易云 VIP 歌只给 30 秒试听 → 换酷我

聚合站的网易云曲目对没登录的 VIP 歌有时只给 30s 试听（同一首歌同一时间取两次结果也可能不一样）。`getPlayable()` 拿到 wy 的地址后用 `Range: bytes=0-1` 看总字节：`总字节 / 时长秒 < 8KB` 且时长 ≥ 90s 就判定为试听（30s 试听约 480KB，完整 320kbps 约 8.6MB），然后 `kwPlayableFor()` 去搜同名的 kw 源、用 `sameSong()` 对齐（歌名+艺人+时长）、取流再验一次不是试听就用它；kw 也没有就退 YouTube Music 搜同名曲。另外 `songToTrack()`（搜索结果）**不会再把 KNOWN 里已有的导入曲目（带时长/专辑/歌手 id）冲掉**，否则判定会因为时长为 0 失效。

### 网易云歌单里的歌手/专辑可点

导入的网易云曲目带 `artists[].id = wy:ar:<id>`、`album.id = wy:al:<id>`，插件的 `artist()` / `album()` 按前缀分流：`wy:ar:` 走网易云 `/api/v1/artist/<id>`（50 首热门 + `/api/artist/albums/<id>` 前 100 张专辑，按年份倒序），`wy:al:` 走 `/api/v1/album/<id>`（专辑信息 + 曲目，曲目年份用专辑的 `publishTime` 补上）。YTM 的 `UC…` / `MPREb_…` 仍走原来的 innertube browse。搜出来的聚合站曲目（`myhkw:`）没有这两个 id，点不了。

### 同一首歌只算一条（跨平台去重）

同一个歌在 YouTube Music（`yt:…`）和聚合站/网易云（`myhkw:wy:…`）是两个 id。插件按「同一首歌」归一化后去重：

- 归一化：繁→简（内置 OpenCC 常用字表，`周杰倫` = `周杰伦`）、小写、去标点空白（保留汉字/假名/韩文/拉丁所有文字）；**保留括号里的版本说明**（`(DJ版)`、`(Live)`、`(伴奏)` 是不同的歌，不合并）。
- 判同一首：歌名一样 + 艺人名有交集 + 时长差 ≤ 3s（有一边没艺人时 ≤ 1.2s）。翻唱、DJ 版、feat./剪辑版（时长差太多）都分开。
- 专辑不同也算同一首（原专 vs 精选集）：只留一条，**留专辑年份最早的那张**（网易云曲目带 `album.year`，取自歌曲的 `publishTime`）；两边年份都不知道就留先出现的那条。
- 生效位置：搜索结果（同一页里 YT 那条留下、聚合站那条去掉，翻页也继续去重）、导入歌单、`liked()` 收藏列表、歌手虚拟歌单。
- 点赞状态按「同一首歌」共享：赞了其中一条，另一条也显示已赞；再点同一首不会多出一条收藏；播放另一条来源会复用已下载的那份；取消赞则同一首的所有来源都没了。

依赖（都在本机，插件用 `host.spawn` 起）：

| 工具 | 用途 | 找不到时 |
|---|---|---|
| `yt-dlp` | 搜索 / 取流 / 下载 | 只走 myhkw，不报错 |
| `node` | 解 YouTube 的 JS 挑战（`--js-runtimes node:<path>`） | 可能 bot 校验失败 |
| `ffmpeg` | 下载时转 mp3（`-x --audio-format mp3`） | 下载失败 |

查找顺序：`/opt/homebrew/bin`、`/usr/local/bin`、`/usr/bin`、`PATH`。`plugin.json` 的 `process` 权限里列了 `yt-dlp` / `node` / `ffmpeg` 的这几个路径（缺一个 `node` 就会报 `Requested format is not available`：解不了 YouTube 的 JS 挑战），装好后要 **Allow Programs**。`network` 权限里要有 `music.youtube.com`。

cookies：YouTube 会要求「Sign in to confirm you're not a bot」。登录态放在 `ytCookies` 指的 Netscape cookies.txt 里；
留空时默认用 `plugin-data/youtube-music/cookies.txt`（即同级目录，装了官方 YouTube Music 插件并登录过就自动有）。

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
- YouTube 曲目：标题/艺人是视频原样（频道名），没有歌词；`yt-cache/` 里是播放缓存（m4a），不会自动清
- YouTube 可能要求登录（bot 校验）；没装 yt-dlp 时搜索只返回 myhkw 结果

## 开发 / 测试

```bash
node --check index.js
node test/harness.mjs     # 本机模式：搜索 → 点赞 → 下载 → liked/isLiked → stream file:// → 取消点赞

# 远程保险库模式（在 Mac 上跑，ssh 到 PC 下载、从 http 拉流）
VAULT_SSH=my-pc VAULT_DIR=/data/music VAULT_URL=http://100.64.0.1:8899 node test/harness.mjs

# YouTube 源：搜索 → stream(file:// m4a) → 点赞下载 mp3 → 保险库
YT_COOKIES=/path/to/cookies.txt node test/yt-harness.mjs

# YouTube Music 歌手页/专辑页/分类搜索（只走 network，不下载）
node test/yt-pages.mjs
```

`test/harness.mjs` / `test/yt-harness.mjs` 用 `node:child_process` 真起 `bin/*.sh` 和 `yt-dlp`，不需要开 GUI。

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
(via `flac.music.hi.cn`), plus a **YouTube fallback** via `yt-dlp` (`ytsearch`) for tracks the Chinese
sources don't carry; those play from a local `yt-cache/` file and download to mp3 on like
(set `ytCookies` to a Netscape cookies.txt if YouTube asks you to sign in). Install with the `mygo-music://`
link above, then grant **Allow Programs** in Settings → Plugins → My Library. macOS / Linux only. MIT.
