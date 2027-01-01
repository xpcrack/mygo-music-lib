// SongVault — MyGo Music 插件 v0.6.0
// 统一收藏清单（插件自持）+ 点赞自动下载 + 可选远程保险库（音乐留 PC）。
// 数据源：flac.music.hi.cn 的 myhkw 平台（wy / kw 两路）+ YouTube（yt-dlp，补下架/无版权的歌）。
// 注意：上游已弃用平台的旧直连（wyy 已挂）；搜索 / 取流都要带 UA + Referer。

const API_BASE = "https://flac.music.hi.cn/ajax.php?act=";
const SITE = "https://flac.music.hi.cn/";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const PAGE = 20;
const REQ_TIMEOUT = 9000;

function t(s) {
  try {
    return host.t(s);
  } catch (e) {
    return s;
  }
}

function fail(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

// 轻量调试环：出错原因写进插件 storage 的 dbg 键（最多 30 条）。
function dbg(msg) {
  try {
    const a = host.storage.get("dbg");
    const arr = Array.isArray(a) ? a : [];
    arr.push(new Date().toISOString().slice(11, 19) + " " + String(msg).slice(0, 260));
    while (arr.length > 30) arr.shift();
    host.storage.set("dbg", arr);
  } catch (e) {}
  try {
    console.log("[SongVault]", msg);
  } catch (e) {}
}

function enc(params) {
  return Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== "")
    .map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(String(params[k])))
    .join("&");
}

async function api(act, params, timeoutMs) {
  const to = typeof timeoutMs === "number" ? Math.min(Math.max(timeoutMs, 1000), 15000) : REQ_TIMEOUT;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), to);
  let res;
  try {
    res = await fetch(API_BASE + act, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        Accept: "application/json",
        "User-Agent": UA,
        Referer: SITE,
        Origin: SITE,
      },
      body: enc(params || {}),
      signal: ctrl.signal,
    });
  } catch (e) {
    const msg = act + ": " + ((e && e.message) || e);
    dbg("api " + msg);
    throw fail("unavailable", msg);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    dbg("api " + act + ": HTTP " + res.status);
    throw fail("unavailable", act + ": HTTP " + res.status);
  }
  let json;
  try {
    json = await res.json();
  } catch (e) {
    dbg("api " + act + ": invalid JSON");
    throw fail("unavailable", act + ": invalid JSON");
  }
  if (!json || json.code !== 0) {
    dbg("api " + act + ": code=" + (json && json.code) + " " + ((json && json.msg) || ""));
    throw fail("unavailable", (json && json.msg) || act + " failed");
  }
  return json.data;
}

// id 形如 "myhkw:wy:3465688742"（上游 media_id）
function typeOfId(id) {
  const p = String(id == null ? "" : id).split(":");
  return p.length >= 3 ? p[1] : "";
}

// RAW: id → { media_id, time, sign, minfo, type }（取流/歌词要 time+sign，会过期）
// KNOWN: id → Track（点赞时做元数据快照）
const RAW = new Map();
const KNOWN = new Map();

function rememberRaw(id, raw) {
  RAW.set(id, raw);
  if (RAW.size > 400) RAW.delete(RAW.keys().next().value);
}

function songToTrack(it) {
  const id = String(it.media_id || "");
  if (!id) return null;
  rememberRaw(id, {
    media_id: id,
    time: it.time,
    sign: it.sign,
    minfo: Array.isArray(it.minfo) ? it.minfo : [],
    type: typeOfId(id),
  });
  const tr = {
    id: id,
    name: it.name || "",
    artists: [{ id: "", name: it.artist || "", imageUrl: "" }],
    album: { id: "", name: it.album_name || "", imageUrl: it.pic_url || "" },
    duration: Math.round(Number(it.duration || 0) * 1000),
    url: "",
    unavailable: false,
  };
  KNOWN.set(id, tr);
  if (KNOWN.size > 800) KNOWN.delete(KNOWN.keys().next().value);
  return tr;
}

async function upstreamSearch(type, keyword, page, timeoutMs) {
  return api("search", { platform: "myhkw", type: type, keyword: keyword, page: page, size: PAGE }, timeoutMs || 9000);
}

// 搜索分页状态：上游没给 total（has_more 布尔），而且第一页可能不足 20 条，
// 所以不能靠 offset/PAGE 算页；按 query 记 cursor，下一页跟着上一次返回的条数走。
const searchState = new Map(); // q → { type, page, nextOffset }
const searchType = new Map(); // q → "wy" | "kw"
const seenIds = new Map(); // q → Set<trackId>（翻页去重）

export async function search({ query, kind, offset }) {
  kind = kind || "tracks";
  const q = String(query == null ? "" : query).trim();
  const off = Math.max(0, Number(offset) || 0);
  if (!q) return { [kind]: [], more: false };
  if (kind === "artists" || kind === "albums") {
    // 只有 YouTube Music 有歌手/专辑数据；聚合站只有歌
    let list = [];
    try {
      list = kind === "artists" ? await ytmSearchArtists(q, 20) : await ytmSearchAlbums(q, 20);
    } catch (e) {
      dbg("ytm " + kind + ": " + ((e && e.message) || e));
    }
    const res = {};
    res[kind] = list;
    res.more = false;
    return res;
  }
  if (kind !== "tracks") return { [kind]: [], more: false };
  let type = searchType.get(q) || "wy";
  const st = searchState.get(q);
  let page;
  if (off === 0) page = 1;
  else if (st && st.type === type && off === st.nextOffset) page = st.page + 1;
  else page = Math.floor(off / PAGE) + 1;

  let d = null;
  try {
    d = await upstreamSearch(type, q, page);
  } catch (e) {
    dbg("search " + type + " p" + page + " failed: " + ((e && e.message) || e));
  }
  let list = (d && d.list) || [];
  let more = !!(d && d.has_more);

  // 第一页 wy 一条都没有 → 换 kw 再试（两路曲库不完全一样）
  if (off === 0 && list.length === 0 && type === "wy") {
    try {
      d = await upstreamSearch("kw", q, 1);
      list = (d && d.list) || [];
      more = !!(d && d.has_more);
      if (list.length) {
        type = "kw";
        searchType.set(q, "kw");
      }
    } catch (e) {
      dbg("search kw failed: " + ((e && e.message) || e));
    }
  }

  let tracks = [];
  for (const it of list) {
    const tr = songToTrack(it);
    if (tr) tracks.push(tr);
  }
  await fillDurations(tracks);

  // 第一页顺带查 YouTube Music（结构化歌曲：艺人 / 专辑 / 时长），排在聚合站结果前面；
  // 被下架的歌（聚合站没有、YT Music 也没有）才退回 YouTube 视频搜索。
  if (off === 0) {
    let ytm = [];
    try {
      ytm = await ytmSearch(q, 20);
    } catch (e) {
      dbg("ytm search: " + ((e && e.message) || e));
    }
    let ytv = [];
    if (!ytm.length) {
      // YouTube Music 搜不到（没上架的歌）→ 退回 YouTube 视频搜索（标题/频道名）
      try {
        ytv = await ytSearch(q, 10);
      } catch (e) {
        dbg("yt search: " + ((e && e.message) || e));
      }
    }
    if (ytm.length) {
      // YouTube Music 的歌是结构化的（艺人 / 专辑 / 时长）→ 排前面
      tracks = ytm.concat(tracks);
    } else if (ytv.length) {
      // 视频搜索：聚合站命中（艺人名等于查询词之一，或歌名等于查询词）就排后面，否则排前面
      const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
      const artistHit = tracks.some((tr) => {
        const ar = ((tr.artists && tr.artists[0] && tr.artists[0].name) || "").toLowerCase();
        const words = ar.split(/[\s,，、&/+]+/).filter(Boolean);
        return words.some((w) => tokens.indexOf(w) >= 0);
      });
      const nameExact = tracks.some((tr) => String(tr.name || "").toLowerCase().trim() === q.toLowerCase());
      tracks = artistHit || nameExact ? tracks.concat(ytv) : ytv.concat(tracks);
    }
  } else if (ytmState.has(q)) {
    // 翻页：接着问 YouTube Music 要下一页（token 链），排前面
    let ytm = [];
    try {
      ytm = await ytmMore(q, 20);
    } catch (e) {
      dbg("ytm more: " + ((e && e.message) || e));
    }
    if (ytm.length) tracks = ytm.concat(tracks);
  }

  // 去重：同一查询翻页时 YouTube Music / 聚合站可能重复给同一首
  let seen = seenIds.get(q);
  if (!seen || off === 0) seen = new Set();
  tracks = tracks.filter((tr) => !seen.has(tr.id));
  for (const tr of tracks) seen.add(tr.id);
  seenIds.set(q, seen);
  if (seenIds.size > 60) seenIds.delete(seenIds.keys().next().value);

  searchState.set(q, { type: type, page: page, nextOffset: off + tracks.length });
  if (searchState.size > 60) searchState.delete(searchState.keys().next().value);
  return { tracks: tracks, more: (more || ytmState.has(q)) && tracks.length > 0 };
}

// 时长：myhkw 的搜索结果里没有 duration 字段，
// wy 的 id 就是网易云歌曲 id，用网易云公开的 song detail 批量补上（一次请求 20 个）。
async function fillDurations(tracks) {
  const ids = [];
  for (const tr of tracks) {
    const sid = String(tr.id).split(":").pop();
    if (typeOfId(tr.id) === "wy" && /^\d+$/.test(sid)) ids.push(Number(sid));
  }
  if (!ids.length) return;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch("https://music.163.com/api/v3/song/detail", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": UA,
        Referer: "https://music.163.com/",
      },
      body: "c=" + encodeURIComponent(JSON.stringify(ids.map((id) => ({ id: id })))),
      signal: ctrl.signal,
    });
    if (!res.ok) return;
    const j = await res.json();
    const map = new Map();
    for (const so of (j && j.songs) || []) {
      const dt = Number(so && so.dt);
      if (dt > 0) map.set(String(so.id), dt);
    }
    for (const tr of tracks) {
      const sid = String(tr.id).split(":").pop();
      if (map.has(sid)) tr.duration = map.get(sid);
    }
  } catch (e) {
  } finally {
    clearTimeout(timer);
  }
}

// ===================== YouTube 源（yt-dlp） =====================
// 国内聚合站没有的歌（被下架 / 无版权）走 YouTube：id 形如 "yt:<videoId>"。
// 搜索用 ytsearch（flat playlist，一两秒）；播放取 140(m4a) 直链；
// 点赞下载用 yt-dlp 转成 mp3 再放进保险库（远端就 ssh 送过去）。
const YT_PREFIX = "yt:";
const YTDLP_PLACES = ["/opt/homebrew/bin/yt-dlp", "/usr/local/bin/yt-dlp", "/usr/bin/yt-dlp", "yt-dlp"];
const NODE_PLACES = ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"];
const FFMPEG_PLACES = ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"];
let YTDLP = "";
let NODE_BIN = "";
let FFMPEG = "";

function ytVideoId(id) {
  const s = String(id == null ? "" : id);
  return s.indexOf(YT_PREFIX) === 0 ? s.slice(YT_PREFIX.length) : "";
}

async function probeProgram(places, flag) {
  for (const p of places) {
    let proc;
    try {
      proc = host.spawn(p, [flag]);
    } catch (e) {
      continue;
    }
    try {
      proc.closeStdin();
    } catch (e) {}
    try {
      while ((await proc.readLine()) !== null) {}
      if ((await proc.wait()) === 0) return p;
    } catch (e) {}
  }
  return "";
}

async function ytTools() {
  if (!YTDLP) YTDLP = await probeProgram(YTDLP_PLACES, "--version");
  if (!NODE_BIN) NODE_BIN = await probeProgram(NODE_PLACES, "--version");
  if (!FFMPEG) FFMPEG = await probeProgram(FFMPEG_PLACES, "-version");
  return { ytdlp: YTDLP, node: NODE_BIN, ffmpeg: FFMPEG };
}

// cookies：优先设置里的 ytCookies；否则用同级 youtube-music 插件导出的 cookies.txt
function ytCookies() {
  try {
    const s = String(host.setting("ytCookies") || "").trim();
    if (s) return s;
  } catch (e) {}
  const dd = String(host.dataDir || host.dir || "");
  const parent = dd.replace(/[\\/][^\\/]+[\\/]?$/, "");
  return parent ? parent + "/youtube-music/cookies.txt" : "";
}

// 跑一次 yt-dlp，返回 { code, out, err }；带 cookies 失败且报 cookie 错时自动不带重试。
async function ytRun(args, timeoutMs) {
  const tools = await ytTools();
  if (!tools.ytdlp) throw fail("setup", "没找到 yt-dlp（brew install yt-dlp 或 pip install yt-dlp）");
  const base = ["--no-warnings", "--no-playlist"];
  if (tools.node) base.push("--js-runtimes", "node:" + tools.node);
  const ck = ytCookies();
  const once = async (withCk) => {
    const a = base.concat(withCk && ck ? ["--cookies", ck] : [], args);
    const proc = host.spawn(tools.ytdlp, a);
    const out = [];
    let killed = false;
    const timer = setTimeout(() => {
      killed = true;
      try {
        proc.kill();
      } catch (e) {}
    }, Math.max(2000, timeoutMs || 20000));
    try {
      for (;;) {
        const line = await proc.readLine();
        if (line === null || line === undefined) break;
        out.push(line);
      }
    } finally {
      clearTimeout(timer);
    }
    const code = await proc.wait();
    let err = "";
    try {
      err = String((await proc.errorOutput()) || "");
    } catch (e) {}
    return { code: code, out: out, err: err, killed: killed };
  };
  let r = await once(true);
  // 只有 cookies 文件本身读不了才去掉 cookies 重试；别把 bot 校验的提示当成 cookie 问题
  if (r.code !== 0 && ck && /(Netscape|unable to open|no such file|cookies file)/i.test(r.err)) r = await once(false);
  return r;
}

function ytTrack(vid, title, channel, dur) {
  const tid = YT_PREFIX + vid;
  const tr = {
    id: tid,
    name: String(title || vid).replace(/\s+/g, " ").trim(),
    artists: [{ id: "", name: String(channel || "YouTube").replace(/\s+/g, " ").trim(), imageUrl: "" }],
    album: { id: "", name: "YouTube", imageUrl: "https://i.ytimg.com/vi/" + vid + "/hqdefault.jpg" },
    duration: Math.round((Number(dur) || 0) * 1000),
    url: "",
    unavailable: false,
  };
  KNOWN.set(tid, tr);
  if (KNOWN.size > 800) KNOWN.delete(KNOWN.keys().next().value);
  return tr;
}

// YouTube Music（music.youtube.com）结构化数据：搜索 / 歌手页 / 专辑页。
// 匿名就能用（WEB_REMIX 客户端），不需要登录。
const YTM_CLIENT = { clientName: "WEB_REMIX", clientVersion: "1.20250101.01.00", hl: "zh-CN", gl: "US" };
const YTM_SONGS = "EgWKAQIIAWoMEA4QChADEAQQCRAF"; // 搜索过滤：歌曲
const YTM_ARTISTS = "EgWKAQIgAWoMEA4QChADEAQQCRAF"; // 搜索过滤：歌手
const YTM_ALBUMS = "EgWKAQIYAWoMEA4QChADEAQQCRAF"; // 搜索过滤：专辑

function ytmFind(node, key, acc) {
  if (Array.isArray(node)) {
    for (const x of node) ytmFind(x, key, acc);
  } else if (node && typeof node === "object") {
    for (const k of Object.keys(node)) {
      if (k === key) acc.push(node[k]);
      ytmFind(node[k], key, acc);
    }
  }
  return acc;
}

function ytmRuns(col) {
  const t = ((col || {}).musicResponsiveListItemFlexColumnRenderer || {}).text || {};
  return (t.runs || []).map((x) => String(x.text == null ? "" : x.text));
}

function ytmTextRuns(o) {
  return ((o || {}).runs || []).map((x) => String(x.text == null ? "" : x.text)).join("").trim();
}

function ytmDurationMs(s) {
  const p = String(s || "").split(":").map((x) => Number(x));
  if (!p.length || p.some((x) => !isFinite(x))) return 0;
  let sec = 0;
  for (const x of p) sec = sec * 60 + x;
  return Math.round(sec * 1000);
}

// node 里最大的一张缩略图（thumbnails 是 [{url,width,height},...] 的若干数组）
function ytmThumbs(node) {
  let best = "";
  let bestW = -1;
  for (const list of ytmFind(node, "thumbnails", [])) {
    if (!Array.isArray(list)) continue;
    for (const t of list) {
      const w = Number((t || {}).width) || 0;
      if (t && t.url && w >= bestW) {
        bestW = w;
        best = String(t.url);
      }
    }
  }
  return best;
}

// 一行的所有文本 run（flexColumns + fixedColumns；不同页面列布局不一样，所以按内容找）
function ytmRowParts(row) {
  const runs = [];
  for (const c of row.flexColumns || []) {
    const t = ((c || {}).musicResponsiveListItemFlexColumnRenderer || {}).text || {};
    for (const x of t.runs || []) runs.push(x);
  }
  for (const c of row.fixedColumns || []) {
    const t = ((c || {}).musicResponsiveListItemFixedColumnRenderer || {}).text || {};
    for (const x of t.runs || []) runs.push(x);
  }
  return runs;
}

function ytmRunNav(x) {
  const be = ((x || {}).navigationEndpoint || {}).browseEndpoint || {};
  const cfg = ((be.browseEndpointContextSupportedConfigs || {}).browseEndpointContextMusicConfig) || {};
  return { id: String(be.browseId || ""), type: String(cfg.pageType || "") };
}

function ytmTrack(vid, title, artists, album, durMs) {
  const tid = YT_PREFIX + vid;
  const tr = {
    id: tid,
    name: title,
    artists: artists,
    album: album,
    duration: durMs || 0,
    url: "",
    unavailable: false,
  };
  KNOWN.set(tid, tr);
  if (KNOWN.size > 800) KNOWN.delete(KNOWN.keys().next().value);
  return tr;
}

// 一行 → track：歌名 = 第 1 列；艺人 = 带 browseId(UC…) 的 run；专辑 = 带 MPREb_ 的 run；时长 = m:ss 的 run。
// 搜索结果 / 歌手页「热门歌曲」/ 专辑页曲目都能用；缺的字段用 ctx 补（歌手页、专辑页）。
function ytmRowTrack(row, ctx) {
  const fc = row.flexColumns || [];
  if (!fc.length) return null;
  const title = ytmRuns(fc[0]).join("").trim();
  if (!title) return null;
  let vid = "";
  try {
    vid = String(row.playlistItemData.videoId || "");
  } catch (e) {}
  if (!vid) {
    try {
      vid = String(row.navigationEndpoint.watchEndpoint.videoId || "");
    } catch (e) {}
  }
  if (!vid) {
    const r0 = (((((fc[0] || {}).musicResponsiveListItemFlexColumnRenderer || {}).text || {}).runs) || []);
    for (const x of r0) {
      try {
        const v = String(x.navigationEndpoint.watchEndpoint.videoId || "");
        if (v) {
          vid = v;
          break;
        }
      } catch (e) {}
    }
  }
  if (!vid) return null;

  const artists = [];
  const seenA = {};
  let album = null;
  let dur = 0;
  for (const x of ytmRowParts(row)) {
    const tx = String(x.text == null ? "" : x.text).trim();
    const nav = ytmRunNav(x);
    if (nav.type === "MUSIC_PAGE_TYPE_ARTIST" || (nav.id.indexOf("UC") === 0 && nav.id.length >= 20)) {
      if (nav.id && !seenA[nav.id]) {
        seenA[nav.id] = 1;
        artists.push({ id: nav.id, name: tx, imageUrl: "" });
      }
      continue;
    }
    if (nav.type === "MUSIC_PAGE_TYPE_ALBUM" || nav.id.indexOf("MPREb_") === 0) {
      if (!album && tx) album = { id: nav.id, name: tx, imageUrl: "" };
      continue;
    }
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(tx)) dur = ytmDurationMs(tx);
  }
  const cover = ytmThumbs(row) || "https://i.ytimg.com/vi/" + vid + "/hqdefault.jpg";
  const outArtists = artists.length ? artists : (ctx && ctx.artists) || [{ id: "", name: "YouTube", imageUrl: "" }];
  const outAlbum = album || (ctx && ctx.album) || { id: "", name: "", imageUrl: "" };
  if (!outAlbum.imageUrl) outAlbum.imageUrl = cover;
  return ytmTrack(vid, title, outArtists, outAlbum, dur);
}

async function ytmApi(endpoint, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try {
    const res = await fetch("https://music.youtube.com/youtubei/v1/" + endpoint + "?prettyPrint=false", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": UA,
        origin: "https://music.youtube.com",
        "x-origin": "https://music.youtube.com",
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error("ytm " + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function ytmToken(r) {
  for (const c of ytmFind(r, "nextContinuationData", [])) {
    if (c && c.continuation) return String(c.continuation);
  }
  return "";
}

function ytmParse(r, limit) {
  const rows = ytmFind(r, "musicResponsiveListItemRenderer", []);
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    const tr = ytmRowTrack(row, null);
    if (!tr || seen.has(tr.id)) continue;
    seen.add(tr.id);
    out.push(tr);
    if (out.length >= limit) break;
  }
  return { tracks: out, token: ytmToken(r) };
}

// 不碰翻页状态的一次性搜索：只要第一条（Spotify 曲目映射用）
async function ytmTopTrack(q) {
  const r = await ytmApi("search", { context: { client: YTM_CLIENT }, query: q, params: YTM_SONGS });
  const p = ytmParse(r, 1);
  return p.tracks[0] || null;
}

// 每个查询的 YouTube Music 翻页 token（下一页靠它，一次 20 条）
const ytmState = new Map();

async function ytmSearch(query, limit) {
  const r = await ytmApi("search", { context: { client: YTM_CLIENT }, query: query, params: YTM_SONGS });
  const p = ytmParse(r, limit);
  if (p.token) {
    ytmState.set(query, p.token);
    if (ytmState.size > 30) ytmState.delete(ytmState.keys().next().value);
  } else {
    ytmState.delete(query);
  }
  return p.tracks;
}

async function ytmMore(query, limit) {
  const token = ytmState.get(query);
  if (!token) return [];
  const r = await ytmApi("search", { context: { client: YTM_CLIENT }, continuation: token });
  const p = ytmParse(r, limit);
  if (p.token) ytmState.set(query, p.token);
  else ytmState.delete(query);
  return p.tracks;
}

function ytmBrowseId(row, prefix) {
  let id = "";
  try {
    id = String(row.navigationEndpoint.browseEndpoint.browseId || "");
  } catch (e) {}
  if (id && (!prefix || id.indexOf(prefix) === 0)) return id;
  for (const x of ytmRowParts(row)) {
    const nav = ytmRunNav(x);
    if (nav.id && (!prefix || nav.id.indexOf(prefix) === 0)) return nav.id;
  }
  return "";
}

async function ytmSearchArtists(query, limit) {
  const r = await ytmApi("search", { context: { client: YTM_CLIENT }, query: query, params: YTM_ARTISTS });
  const out = [];
  const seen = new Set();
  for (const row of ytmFind(r, "musicResponsiveListItemRenderer", [])) {
    const fc = row.flexColumns || [];
    if (!fc.length) continue;
    const name = ytmRuns(fc[0]).join("").trim();
    const id = ytmBrowseId(row, "UC");
    if (!name || !id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id: id, name: name, imageUrl: ytmThumbs(row) });
    if (out.length >= limit) break;
  }
  return out;
}

async function ytmSearchAlbums(query, limit) {
  const r = await ytmApi("search", { context: { client: YTM_CLIENT }, query: query, params: YTM_ALBUMS });
  const out = [];
  const seen = new Set();
  for (const row of ytmFind(r, "musicResponsiveListItemRenderer", [])) {
    const fc = row.flexColumns || [];
    if (!fc.length) continue;
    const name = ytmRuns(fc[0]).join("").trim();
    const id = ytmBrowseId(row, "MPREb_");
    if (!name || !id || seen.has(id)) continue;
    seen.add(id);
    const artists = [];
    let released = "";
    for (const x of ytmRowParts(row)) {
      const tx = String(x.text == null ? "" : x.text).trim();
      const nav = ytmRunNav(x);
      if (nav.id.indexOf("UC") === 0 && nav.id.length >= 20) artists.push({ id: nav.id, name: tx, imageUrl: "" });
      else if (/^\d{4}年?$/.test(tx)) released = tx;
    }
    out.push({ id: id, name: name, imageUrl: ytmThumbs(row), artists: artists, released: released });
    if (out.length >= limit) break;
  }
  return ytmSortAlbums(out);
}

function ytmHeader(r) {
  for (const k of ["musicResponsiveHeaderRenderer", "musicImmersiveHeaderRenderer", "musicDetailHeaderRenderer", "musicVisualHeaderRenderer"]) {
    const h = ytmFind(r, k, []);
    if (h.length) return h[0];
  }
  return null;
}

function ytmDecParams(be) {
  // JSON 里的 params 是 URL 编码过的（ggM…%3D），传回服务端前要 decode
  const p = (be || {}).params;
  if (!p) return "";
  try {
    return decodeURIComponent(String(p));
  } catch (e) {
    return String(p);
  }
}

function ytmGridAlbums(r, me) {
  const out = [];
  for (const g of ytmFind(r, "gridRenderer", [])) {
    for (const it of g.items || []) {
      const two = (it || {}).musicTwoRowItemRenderer;
      if (!two) continue;
      const be = (two.navigationEndpoint || {}).browseEndpoint || {};
      const id = String(be.browseId || "");
      if (id.indexOf("MPREb_") !== 0) continue;
      const m = ytmTextRuns(two.subtitle).match(/\d{4}/);
      out.push({
        id: id,
        name: ytmTextRuns(two.title),
        imageUrl: ytmThumbs(two),
        artists: [me],
        released: m ? m[0] : "",
      });
    }
  }
  return out;
}

function ytmYear(a) {
  const m = String((a || {}).released || "").match(/\d{4}/);
  return m ? Number(m[0]) : 0;
}

// 按发行年份倒序（没年份的排最后）
function ytmSortAlbums(list) {
  return list
    .map((a, i) => ({ a: a, i: i }))
    .sort((x, y) => ytmYear(y.a) - ytmYear(x.a) || x.i - y.i)
    .map((x) => x.a);
}

// 歌手页：名字 / 头像 + 全部歌曲（带时长）+ 全部专辑（专辑 + 单曲/EP）
export async function artist({ id }) {
  const bid = String(id == null ? "" : id).trim();
  if (!bid) throw fail("unavailable", "没有歌手 id");
  const r = await ytmApi("browse", { context: { client: YTM_CLIENT }, browseId: bid });
  const header = ytmHeader(r);
  const name = header ? ytmTextRuns(header.title) : "";
  const me = { id: bid, name: name || bid, imageUrl: header ? ytmThumbs(header) : "" };
  me.following = loadFollowed().some((a) => a.id === bid);
  if (me.name && me.name !== bid) ARTIST_INFO.set(bid, { id: bid, name: me.name, imageUrl: me.imageUrl });
  const ctx = { artists: [me], album: null };

  // 首页只有 5 首「热门歌曲」；shelf 的 bottomEndpoint 才是完整歌曲列表（一首带时长）
  let homeTracks = [];
  let songsEp = null;
  for (const s of ytmFind(r, "musicShelfRenderer", [])) {
    const got = [];
    for (const row of ytmFind(s, "musicResponsiveListItemRenderer", [])) {
      const tr = ytmRowTrack(row, ctx);
      if (tr) got.push(tr);
    }
    if (!got.length) continue;
    if (!homeTracks.length) homeTracks = got.slice(0, 12);
    const be = (((s.bottomEndpoint || {}).browseEndpoint) || {});
    if (!songsEp && be.browseId) songsEp = { browseId: String(be.browseId), params: ytmDecParams(be) };
    if (homeTracks.length && songsEp) break;
  }

  // 专辑货架 header 的「更多」→ discography 页（专辑一个参数、单曲和迷你专辑另一个参数）
  const discoEps = [];
  for (const c of ytmFind(r, "musicCarouselShelfRenderer", [])) {
    const h = (((c || {}).header || {}).musicCarouselShelfBasicHeaderRenderer) || {};
    const btn = ((h.moreContentButton || {}).buttonRenderer) || {};
    const be = (((btn.navigationEndpoint || {}).browseEndpoint) || {});
    const dbid = String(be.browseId || "");
    const params = ytmDecParams(be);
    if (dbid.indexOf("MPAD") !== 0) continue;
    if (discoEps.some((e) => e.browseId === dbid && e.params === params)) continue;
    discoEps.push({ browseId: dbid, params: params });
  }

  const jobs = [];
  jobs.push(songsEp ? ytmApi("browse", { context: { client: YTM_CLIENT }, browseId: songsEp.browseId, params: songsEp.params }) : Promise.resolve(null));
  for (const ep of discoEps) jobs.push(ytmApi("browse", { context: { client: YTM_CLIENT }, browseId: ep.browseId, params: ep.params }));
  let results = [];
  try {
    results = await Promise.all(jobs.map((p) => p.catch((e) => (dbg("artist sub: " + ((e && e.message) || e)), null))));
  } catch (e) {
    dbg("artist sub: " + ((e && e.message) || e));
  }

  // 歌曲：完整列表（最多 100 首），带时长
  let tracks = [];
  const songsRes = results[0];
  if (songsRes) {
    const seen = new Set();
    for (const row of ytmFind(songsRes, "musicResponsiveListItemRenderer", [])) {
      const tr = ytmRowTrack(row, ctx);
      if (!tr || seen.has(tr.id)) continue;
      seen.add(tr.id);
      tracks.push(tr);
      if (tracks.length >= 100) break;
    }
  }
  if (!tracks.length) tracks = homeTracks;

  // 专辑：discography 网格（全部），失败就退回首页货架
  const albums = [];
  const seenAlb = new Set();
  for (const res of results.slice(1)) {
    if (!res) continue;
    for (const a of ytmGridAlbums(res, me)) {
      if (seenAlb.has(a.id)) continue;
      seenAlb.add(a.id);
      albums.push(a);
    }
  }
  if (!albums.length) {
    for (const c of ytmFind(r, "musicCarouselShelfRenderer", [])) {
      for (const it of c.contents || []) {
        const two = (it || {}).musicTwoRowItemRenderer;
        if (!two) continue;
        const be = (two.navigationEndpoint || {}).browseEndpoint || {};
        const aid = String(be.browseId || "");
        if (aid.indexOf("MPREb_") !== 0 || seenAlb.has(aid)) continue;
        seenAlb.add(aid);
        const m = ytmTextRuns(two.subtitle).match(/\d{4}/);
        albums.push({
          id: aid,
          name: ytmTextRuns(two.title),
          imageUrl: ytmThumbs(two),
          artists: [me],
          released: m ? m[0] : "",
        });
      }
    }
  }
  return { artist: me, tracks: tracks, albums: ytmSortAlbums(albums) };
}

// 专辑页：专辑信息 + 曲目（这一页的时长在 fixedColumns 里）
export async function album({ id }) {
  const bid = String(id == null ? "" : id).trim();
  if (!bid) throw fail("unavailable", "没有专辑 id");
  const r = await ytmApi("browse", { context: { client: YTM_CLIENT }, browseId: bid });
  const header = ytmHeader(r);
  const name = header ? ytmTextRuns(header.title) : "";
  // 专辑页 header 里有两张图：thumbnail（专辑封面）+ straplineThumbnail（歌手头像）→ 只要封面
  const image = header ? ytmThumbs(header.thumbnail || null) || ytmThumbs(header) : "";
  // 0.6.x 曾把歌手头像当成专辑封面写进点赞快照，这里顺手修正
  try {
    if (image) {
      const lk = loadLiked();
      let ch = false;
      for (const rec of lk) {
        const t = rec && rec.track;
        if (t && t.album && t.album.id === bid && t.album.imageUrl !== image) {
          t.album.imageUrl = image;
          ch = true;
        }
      }
      if (ch) saveLiked(lk);
    }
  } catch (e) {}
  const artists = [];
  const seenA = {};
  let released = "";
  const runs = [];
  if (header) {
    for (const list of ytmFind(header, "runs", [])) {
      for (const x of list || []) runs.push(x);
    }
  }
  for (const x of runs) {
    const tx = String(x.text == null ? "" : x.text).trim();
    const nav = ytmRunNav(x);
    if (nav.id.indexOf("UC") === 0 && nav.id.length >= 20) {
      if (!seenA[nav.id]) {
        seenA[nav.id] = 1;
        artists.push({ id: nav.id, name: tx, imageUrl: "" });
      }
    } else if (/^\d{4}年?$/.test(tx)) {
      released = tx;
    }
  }
  const al = { id: bid, name: name || bid, imageUrl: image, artists: artists, released: released };
  const tracks = [];
  const seen = new Set();
  for (const s of ytmFind(r, "musicShelfRenderer", [])) {
    for (const row of ytmFind(s, "musicResponsiveListItemRenderer", [])) {
      const tr = ytmRowTrack(row, { artists: artists, album: al });
      if (!tr || seen.has(tr.id)) continue;
      seen.add(tr.id);
      tracks.push(tr);
    }
  }
  return { album: al, tracks: tracks };
}

async function ytSearch(query, limit) {
  const r = await ytRun(
    ["--flat-playlist", "--skip-download", "--print", "%(id)s\t%(title)s\t%(channel)s\t%(duration)s", "ytsearch" + limit + ":" + query],
    9000
  );
  if (r.code !== 0) {
    dbg("yt search failed: " + String(r.err).slice(-160));
    return [];
  }
  const out = [];
  for (const line of r.out) {
    const p = String(line).split("\t");
    const vid = p[0] || "";
    if (!/^[A-Za-z0-9_-]{6,20}$/.test(vid)) continue;
    out.push(ytTrack(vid, p[1], p[2], p[3]));
  }
  return out;
}

// 直链会被 googlevideo 403（TV 客户端签的链接要带 range 参数），
// 所以播放改成先用 yt-dlp 落到本机缓存文件，返回 file:// 让 App 直接播。
const YT_FILES = new Map(); // videoId → 本地缓存文件

function ytCacheDir() {
  return String(host.dataDir || host.dir || ".") + "/yt-cache";
}

function fileURL(p) {
  const parts = String(p).split("/");
  return "file://" + parts.map((s, i) => (i === 0 ? s : encodeURIComponent(s))).join("/");
}

async function runScript(cmd, args, timeoutMs) {
  const proc = host.spawn(cmd, args);
  const out = [];
  const timer = setTimeout(() => {
    try {
      proc.kill();
    } catch (e) {}
  }, Math.max(2000, timeoutMs || 25000));
  try {
    for (;;) {
      const line = await proc.readLine();
      if (line === null || line === undefined) break;
      out.push(line);
    }
  } finally {
    clearTimeout(timer);
  }
  const code = await proc.wait();
  let err = "";
  try {
    err = String((await proc.errorOutput()) || "");
  } catch (e) {}
  return { code: code, out: out, err: err };
}

async function ytPlayable(videoId) {
  const cached = YT_FILES.get(videoId);
  if (cached) return { url: fileURL(cached), type: "m4a", quality: "high" };
  const tools = await ytTools();
  if (!tools.ytdlp) throw fail("setup", "没找到 yt-dlp（brew install yt-dlp）");
  const out = ytCacheDir() + "/" + videoId + ".m4a";
  const r = await runScript("bin/yt-get.sh", [out, videoId, ytCookies(), tools.ytdlp, tools.node, tools.ffmpeg, "m4a"], 22000);
  if (r.code !== 0) {
    const why = (r.out && r.out.length ? r.out[r.out.length - 1] : "") || r.err;
    throw fail("unavailable", "YouTube 取流失败: " + String(why).slice(0, 160));
  }
  if (YT_FILES.size > 60) YT_FILES.delete(YT_FILES.keys().next().value);
  YT_FILES.set(videoId, out);
  return { url: fileURL(out), type: "m4a", quality: "high" };
}

// 搜索框下拉建议：只需快（wy 单路、4s 超时）
export async function suggest({ query } = {}) {
  const q = String(query == null ? "" : query).trim();
  if (!q) return [];
  try {
    const d = await upstreamSearch("wy", q, 1, 4000);
    const list = (d && d.list) || [];
    const out = [];
    for (const it of list) {
      const nm = String((it && it.name) || "").trim();
      if (!nm) continue;
      const ar = String((it && it.artist) || "").trim();
      out.push(ar ? nm + " - " + ar : nm);
      if (out.length >= 8) break;
    }
    return out;
  } catch (e) {
    return [];
  }
}

// 用收藏快照（歌名 + 艺人）重新搜一次，拿新的 time/sign。
// time/sign 会过期，所以播放/下载收藏歌时要能刷新。
async function findRaw(id, force) {
  if (ytVideoId(id) || String(id).indexOf("sp:") === 0) return null;
  if (!force) {
    const r = RAW.get(id);
    if (r) return r;
  }
  const rec = loadLiked().find((r) => r.id === id);
  let tr = rec && rec.track;
  if (!tr || !tr.name) tr = importSnap(id);
  if (!tr || !tr.name) return null;
  const ar = (tr.artists && tr.artists[0] && tr.artists[0].name) || "";
  const kw = (tr.name + " " + ar).trim();
  const ty = typeOfId(id);
  for (const t2 of [ty, ty === "wy" ? "kw" : "wy"]) {
    if (!t2) continue;
    for (let p = 1; p <= 2; p++) {
      let d;
      try {
        d = await upstreamSearch(t2, kw, p);
      } catch (e) {
        continue;
      }
      const list = (d && d.list) || [];
      for (const it of list) {
        if (String(it.media_id) === id) {
          songToTrack(it);
          return RAW.get(id);
        }
      }
      if (!d || !d.has_more) break;
    }
  }
  return null;
}

async function getPlayable(id) {
  const key = String(id == null ? "" : id);
  const vid = ytVideoId(key);
  if (vid) return ytPlayable(vid);
  if (key.indexOf("sp:") === 0) {
    const rec0 = loadLiked().find((r) => r.id === key);
    const tr0 = KNOWN.get(key) || (rec0 && rec0.track) || importSnap(key);
    const sv = await spResolveVid(key, tr0);
    if (!sv) throw fail("unavailable", "YouTube Music 上没搜到这首歌");
    return ytPlayable(sv);
  }
  let raw = RAW.get(key);
  if (!raw) raw = await findRaw(key, false);
  if (!raw) {
    // 聚合站没有这首歌（导入的网易云歌单里常见）→ 退一步用 YouTube 搜同名曲
    const rec = loadLiked().find((r) => r.id === key);
    const tr = importSnap(key) || (rec && rec.track);
    const nm = tr && tr.name ? (tr.name + " " + ((tr.artists && tr.artists[0] && tr.artists[0].name) || "")).trim() : "";
    if (nm) {
      let hit = null;
      try {
        hit = await ytmTopTrack(nm);
      } catch (e) {}
      const hv = hit ? ytVideoId(hit.id) : "";
      if (hv) return ytPlayable(hv);
    }
    throw fail("unavailable", "找不到这首歌的取流信息，请重新搜索一次");
  }
  const q = { platform: "myhkw", songid: raw.media_id, format: "mp3", bitrate: "" };
  let d;
  try {
    d = await api("getUrl", { ...q, time: raw.time, sign: raw.sign }, 12000);
  } catch (e) {
    const again = await findRaw(key, true);
    if (!again) throw e;
    d = await api("getUrl", { ...q, time: again.time, sign: again.sign }, 12000);
  }
  if (!d || !d.url) throw fail("unavailable", "没拿到播放地址");
  return { url: d.url, type: d.format || "mp3", quality: "standard" };
}

export async function lyrics({ id }) {
  const key = String(id == null ? "" : id);
  if (ytVideoId(key)) return { lrc: "" };
  let raw = RAW.get(key) || (await findRaw(key, false));
  if (!raw) return { lrc: "" };
  try {
    const d = await api("getLyric", { platform: "myhkw", songid: raw.media_id, time: raw.time, sign: raw.sign }, 8000);
    const lrc = typeof d === "string" ? d : (d && (d.lrc || d.lyric)) || "";
    return { lrc: lrc };
  } catch (e) {
    return { lrc: "" };
  }
}

// ===================== 我的收藏（统一清单 + 点赞自动下载） =====================
const LIKED_KEY = "liked";
const DL_CONCURRENCY = 1;

function loadLiked() {
  try {
    const v = host.storage.get(LIKED_KEY);
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

function saveLiked(list) {
  try {
    host.storage.set(LIKED_KEY, list);
  } catch (e) {}
}

export function liked({ offset } = {}) {
  const off = Math.max(0, Number(offset) || 0);
  const all = loadLiked();
  const page = all.slice(off, off + PAGE);
  return { tracks: page.map((r) => r.track), more: off + PAGE < all.length };
}

export function isLiked({ ids } = {}) {
  const set = new Set(loadLiked().map((r) => r.id));
  const out = {};
  for (const id of Array.isArray(ids) ? ids : []) out[String(id)] = set.has(String(id));
  return out;
}

// ===================== 关注的歌手（收藏歌手 → 侧栏入口 = 他的点赞歌单） =====================
// App 的侧栏把插件 `playlists()` 里 mine:true 的条目列在 "My Playlists" 下，
// 所以每位关注的歌手做成一个虚拟歌单（id = "artist:<browseId>"），点开就是该歌手名下我点过赞的歌。
const FOLLOW_KEY = "followed";
const ARTIST_PL = "artist:";
const ARTIST_INFO = new Map(); // browseId → {id,name,imageUrl}

function loadFollowed() {
  try {
    const v = host.storage.get(FOLLOW_KEY);
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

function saveFollowed(list) {
  try {
    host.storage.set(FOLLOW_KEY, list);
  } catch (e) {}
}

function nameKey(s) {
  return String(s == null ? "" : s).toLowerCase().replace(/\s+/g, "");
}

// 某歌手名下我点过赞的歌：先按歌手 id（YouTube 的 UC…）匹配，再按名字兜底（聚合站的歌没 id）
export function likedByArtist(ar) {
  const id = String((ar || {}).id || "");
  const nk = nameKey((ar || {}).name);
  const out = [];
  for (const r of loadLiked()) {
    const tr = (r || {}).track;
    if (!tr) continue;
    const arts = Array.isArray(tr.artists) ? tr.artists : [];
    const hit = arts.some((a) => (id && String((a || {}).id || "") === id) || (nk && nameKey((a || {}).name) === nk));
    if (hit) out.push(tr);
  }
  return out;
}

export async function followArtist({ id, on } = {}) {
  const aid = String(id == null ? "" : id).trim();
  if (!aid) throw fail("unavailable", "没有歌手 id");
  const list = loadFollowed();
  const i = list.findIndex((a) => a.id === aid);
  if (!on) {
    if (i >= 0) {
      list.splice(i, 1);
      saveFollowed(list);
    }
    return;
  }
  if (i >= 0) return;
  let info = ARTIST_INFO.get(aid) || null;
  if (!info || !info.name || info.name === aid) {
    try {
      const r = await ytmApi("browse", { context: { client: YTM_CLIENT }, browseId: aid });
      const header = ytmHeader(r);
      info = {
        id: aid,
        name: (header && ytmTextRuns(header.title)) || (info && info.name) || aid,
        imageUrl: (header && ytmThumbs(header)) || (info && info.imageUrl) || "",
      };
    } catch (e) {
      if (!info) info = { id: aid, name: aid, imageUrl: "" };
    }
  }
  list.unshift({ id: aid, name: info.name, imageUrl: info.imageUrl || "" });
  saveFollowed(list);
  ARTIST_INFO.set(aid, info);
}

// 侧栏 "My Playlists"：每位关注的歌手 + 每个导入的歌单
export async function playlists() {
  const out = [];
  for (const a of loadFollowed()) {
    out.push({
      id: ARTIST_PL + a.id,
      name: a.name || a.id,
      imageUrl: a.imageUrl || "",
      mine: true,
      trackCount: likedByArtist(a).length,
    });
  }
  for (const ref of importRefs()) {
    const meta = await importMeta(ref);
    out.push({
      id: ref.pid,
      name: meta.name || ref.title || ref.sid,
      imageUrl: meta.imageUrl || "",
      mine: true,
      trackCount: meta.count || 0,
    });
  }
  return out;
}

// 点开侧栏里的歌手 = 他名下我点赞过的歌；点开导入歌单 = 那个平台的曲目
export async function playlist({ id } = {}) {
  const pid = String(id == null ? "" : id);
  if (pid.indexOf(ARTIST_PL) === 0) {
    const aid = pid.slice(ARTIST_PL.length);
    const ar = loadFollowed().find((a) => a.id === aid) || { id: aid, name: "" };
    const tracks = likedByArtist(ar);
    return {
      id: pid,
      name: ar.name || aid,
      imageUrl: ar.imageUrl || "",
      mine: true,
      trackCount: tracks.length,
      tracks: tracks,
    };
  }
  if (pid.indexOf(IMPORT_PL) === 0) return importPlaylist(pid);
  throw fail("unavailable", "没有这个歌单");
}

// 侧栏里右键删除这些虚拟歌单 = 取消关注（导入歌单要去设置里删）
export function deletePlaylist({ id } = {}) {
  const pid = String(id == null ? "" : id);
  if (pid.indexOf(ARTIST_PL) === 0) {
    const aid = pid.slice(ARTIST_PL.length);
    saveFollowed(loadFollowed().filter((a) => a.id !== aid));
    return;
  }
  if (pid.indexOf(IMPORT_PL) === 0) throw fail("unavailable", "导入的歌单：到插件设置 importPlaylists 里删掉那一行");
  throw fail("unavailable", "没有这个歌单");
}

// ===================== 导入歌单（网易云 / Spotify） =====================
// 设置项 importPlaylists：粘贴歌单链接（空格或换行分隔，可写「名字|链接」）。
// 网易云：曲目映射成 myhkw:wy:<网易云 id>，走已有的聚合站取流（能播能下）。
// Spotify：embed 页拿曲目表，逐首搜 YouTube Music 取第一条（结果缓存，第一次打开慢，之后秒开）。
const IMPORT_PL = "import:";
const IMPORT_SETTING = "importPlaylists";
const IMP_CACHE_KEY = "impCache"; // pid → { metaAt, at, name, imageUrl, count, tracks }
const IMP_TTL = 12 * 3600 * 1000;
const NE_CAP = 300;

function loadJSON(key, def) {
  try {
    const v = host.storage.get(key);
    return v == null ? def : v;
  } catch (e) {
    return def;
  }
}

function saveJSON(key, v) {
  try {
    host.storage.set(key, v);
  } catch (e) {}
}

function remember(tr) {
  if (!tr || !tr.id) return;
  KNOWN.set(tr.id, tr);
  if (KNOWN.size > 800) KNOWN.delete(KNOWN.keys().next().value);
}

function parseImportRef(s) {
  const str = String(s || "").trim();
  let m = str.match(/(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?playlist\/|spotify:playlist:)([A-Za-z0-9]+)/);
  if (m) return { kind: "spotify", sid: m[1] };
  m = str.match(/music\.163\.com\/(?:#\/)?(?:m\/)?playlist[^\s]*?[?&]id=(\d+)/);
  if (m) return { kind: "netease", sid: m[1] };
  if (/^\d{5,}$/.test(str)) return { kind: "netease", sid: str };
  m = str.match(/^netease:(\d+)$/);
  if (m) return { kind: "netease", sid: m[1] };
  return null;
}

function importRefs() {
  let raw = "";
  try {
    raw = String(host.setting(IMPORT_SETTING) || "");
  } catch (e) {}
  const out = [];
  const seen = {};
  for (const line of raw.split(/\r?\n/)) {
    for (const tok of line.split(/\s+/)) {
      let s = tok.trim();
      if (!s || s.charAt(0) === "#") continue;
      let title = "";
      const bar = s.indexOf("|");
      if (bar > 0) {
        title = s.slice(0, bar).trim();
        s = s.slice(bar + 1).trim();
      }
      const ref = parseImportRef(s);
      if (!ref) continue;
      const pid = IMPORT_PL + ref.kind + ":" + ref.sid;
      if (seen[pid]) continue;
      seen[pid] = 1;
      out.push({ pid: pid, kind: ref.kind, sid: ref.sid, title: title });
    }
  }
  return out;
}

async function impFetch(url, opts, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms || 12000);
  try {
    const o = opts || {};
    const headers = Object.assign({ "user-agent": UA }, o.headers || {});
    return await fetch(url, Object.assign({}, o, { headers: headers, signal: ctrl.signal }));
  } finally {
    clearTimeout(timer);
  }
}

// 导入歌单里的网易云曲目快照（findRaw / getPlayable 兜底要用）
function importSnap(id) {
  const cache = loadJSON(IMP_CACHE_KEY, {});
  for (const k of Object.keys(cache || {})) {
    const trs = (cache[k] && cache[k].tracks) || [];
    for (const t of trs) if (t && t.id === id) return t;
  }
  return null;
}

function neSongTrack(so) {
  const nid = String((so && so.id) || "");
  if (!nid) return null;
  const id = "myhkw:wy:" + nid;
  const ars = (Array.isArray(so.ar) ? so.ar : [])
    .map((a) => ({ id: "", name: String((a && a.name) || ""), imageUrl: "" }))
    .filter((a) => a.name);
  const al = so.al || {};
  const tr = {
    id: id,
    name: String(so.name || ""),
    artists: ars.length ? ars : [{ id: "", name: "", imageUrl: "" }],
    album: { id: "", name: String(al.name || ""), imageUrl: String(al.picUrl || "") },
    duration: Number(so.dt) || 0,
    url: "",
    unavailable: false,
  };
  if (!tr.name) return null;
  remember(tr);
  return tr;
}

async function neDetail(id, n) {
  const res = await impFetch(
    "https://music.163.com/api/v6/playlist/detail?id=" + encodeURIComponent(id) + "&n=" + (n || 1000),
    { headers: { referer: "https://music.163.com/" } }
  );
  if (!res.ok) throw new Error("netease " + res.status);
  const j = await res.json();
  return (j && j.playlist) || {};
}

async function neSongs(ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    try {
      const res = await impFetch(
        "https://music.163.com/api/v3/song/detail",
        {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded", referer: "https://music.163.com/" },
          body: "c=" + encodeURIComponent(JSON.stringify(chunk.map((x) => ({ id: Number(x) })))),
        },
        15000
      );
      if (!res.ok) continue;
      const j = await res.json();
      for (const so of (j && j.songs) || []) out.push(so);
    } catch (e) {}
  }
  return out;
}

async function neResolve(pl) {
  const order = [];
  const seen = new Set();
  const got = {};
  for (const x of pl.trackIds || []) {
    const id = String((x && x.id) || "");
    if (id && !seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  for (const s of pl.tracks || []) {
    const id = String((s && s.id) || "");
    if (!id) continue;
    got[id] = s;
    if (!seen.has(id)) {
      seen.add(id);
      order.push(id);
    }
  }
  const wanted = order.slice(0, NE_CAP);
  const missing = wanted.filter((id) => !got[id]);
  if (missing.length) {
    for (const so of await neSongs(missing)) got[String(so.id)] = so;
  }
  const tracks = [];
  for (const id of wanted) {
    const t = got[id] ? neSongTrack(got[id]) : null;
    if (t) tracks.push(t);
  }
  return tracks;
}

function spArtistNames(s) {
  return String(s || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

async function spEmbed(sid) {
  const res = await impFetch("https://open.spotify.com/embed/playlist/" + encodeURIComponent(sid), {
    headers: { accept: "text/html" },
  });
  if (!res.ok) throw new Error("spotify " + res.status);
  const html = await res.text();
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("spotify: 页面里没有曲目数据");
  const j = JSON.parse(m[1]);
  const pp = (j && j.props && j.props.pageProps) || {};
  const data = (pp.state && pp.state.data) || {};
  const ent = data.entity || {};
  const items = [];
  for (const t of ent.trackList || []) {
    const title = String((t && t.title) || "").trim();
    if (!title) continue;
    const uri = String(t.uri || "");
    const tid = uri.split(":").pop() || String(t.uid || "");
    items.push({ tid: tid, title: title, artists: spArtistNames(t.subtitle), duration: Number(t.duration) || 0 });
  }
  let imageUrl = "";
  const srcs = (ent.coverArt && ent.coverArt.sources) || [];
  if (srcs.length && srcs[0] && srcs[0].url) imageUrl = String(srcs[0].url);
  return { name: String(ent.name || ""), imageUrl: imageUrl, items: items };
}

// Spotify 曲目 → 列表里先按原样显示（id = sp:<spotify trackId>），播放/下载时才去 YouTube Music 搜一条并记住 vid。
// 不做批量预搜：连续 50+ 次搜索会被 YouTube 判成机器人，把出口 IP 拉黑（403 "Sorry..." 页）。
function spCache() {
  const m = loadJSON("spMap", {});
  return m && typeof m === "object" ? m : {};
}

function spVid(key) {
  const h = spCache()[key];
  return (h && h.vid) || "";
}

function spSetVid(key, vid) {
  const m = spCache();
  m[key] = { at: Date.now(), vid: vid };
  saveJSON("spMap", m);
}

function spPlaceholder(it) {
  const id = "sp:" + it.tid;
  const ars = (it.artists || []).map((n) => ({ id: "", name: n, imageUrl: "" }));
  const tr = {
    id: id,
    name: it.title,
    artists: ars.length ? ars : [{ id: "", name: "", imageUrl: "" }],
    album: { id: "", name: "", imageUrl: "" },
    duration: Number(it.duration) || 0,
    url: "",
    unavailable: false,
  };
  remember(tr);
  return tr;
}

// 播放 sp: 曲目时现搜一条 YouTube Music（1 次搜索），命中就缓存 videoId
async function spResolveVid(key, tr) {
  const old = spVid(key);
  if (old) return old;
  const nm = tr && tr.name ? (tr.name + " " + ((tr.artists && tr.artists[0] && tr.artists[0].name) || "")).trim() : "";
  if (!nm) return "";
  let hit = null;
  try {
    hit = await ytmTopTrack(nm);
  } catch (e) {}
  const vid = hit ? ytVideoId(hit.id) : "";
  if (vid) spSetVid(key, vid);
  return vid;
}

function impCache() {
  const c = loadJSON(IMP_CACHE_KEY, {});
  return c && typeof c === "object" ? c : {};
}

async function importMeta(ref) {
  const cache = impCache();
  const hit = cache[ref.pid] || {};
  if (hit.metaAt && Date.now() - hit.metaAt < IMP_TTL) return hit;
  const meta = Object.assign({}, hit);
  try {
    if (ref.kind === "netease") {
      const pl = await neDetail(ref.sid, 1);
      meta.name = ref.title || String(pl.name || ref.sid);
      meta.imageUrl = String(pl.coverImgUrl || "");
      meta.count = Number(pl.trackCount) || (pl.trackIds || []).length;
    } else {
      const sp = await spEmbed(ref.sid);
      meta.name = ref.title || sp.name || ref.sid;
      meta.imageUrl = sp.imageUrl || "";
      meta.count = sp.items.length;
    }
  } catch (e) {
    dbg("导入歌单信息失败 " + ref.pid + ": " + ((e && e.message) || e));
  }
  meta.metaAt = Date.now();
  cache[ref.pid] = meta;
  saveJSON(IMP_CACHE_KEY, cache);
  return meta;
}

async function importPlaylist(pid) {
  const ref = importRefs().find((r) => r.pid === pid);
  if (!ref) throw fail("unavailable", "设置里已经没有这个歌单了（importPlaylists）");
  const cache = impCache();
  const hit = cache[pid];
  if (hit && hit.at && Array.isArray(hit.tracks) && hit.tracks.length && Date.now() - hit.at < IMP_TTL) {
    for (const t of hit.tracks) remember(t);
    return {
      id: pid,
      name: hit.name || ref.sid,
      imageUrl: hit.imageUrl || "",
      mine: true,
      trackCount: hit.tracks.length,
      tracks: hit.tracks,
    };
  }
  let name = (hit && hit.name) || ref.title || ref.sid;
  let imageUrl = (hit && hit.imageUrl) || "";
  let count = (hit && hit.count) || 0;
  let tracks = [];
  try {
    if (ref.kind === "netease") {
      const pl = await neDetail(ref.sid, 1000);
      name = ref.title || String(pl.name || name);
      imageUrl = String(pl.coverImgUrl || imageUrl);
      count = Number(pl.trackCount) || count;
      tracks = await neResolve(pl);
    } else {
      const sp = await spEmbed(ref.sid);
      name = ref.title || sp.name || name;
      imageUrl = sp.imageUrl || imageUrl;
      count = sp.items.length || count;
      tracks = [];
      for (const it of sp.items) tracks.push(spPlaceholder(it));
    }
  } catch (e) {
    if (hit && Array.isArray(hit.tracks) && hit.tracks.length) {
      for (const t of hit.tracks) remember(t);
      return { id: pid, name: hit.name || name, imageUrl: hit.imageUrl || imageUrl, mine: true, trackCount: hit.tracks.length, tracks: hit.tracks };
    }
    throw fail("unavailable", "导入歌单拉不下来：" + ((e && e.message) || e));
  }
  // Spotify 没匹配完（超时）：at 记 0，下次打开接着匹配（已查过的在 spMap 里）
  cache[pid] = { metaAt: Date.now(), at: Date.now(), name: name, imageUrl: imageUrl, count: count, tracks: tracks };
  saveJSON(IMP_CACHE_KEY, cache);
  return { id: pid, name: name, imageUrl: imageUrl, mine: true, trackCount: tracks.length, tracks: tracks };
}

export async function like({ id, on } = {}) {
  const key = String(id == null ? "" : id);
  if (!key) return;
  const all = loadLiked();
  const i = all.findIndex((r) => r.id === key);
  if (!on) {
    if (i >= 0) {
      all.splice(i, 1);
      saveLiked(all);
    }
    return; // 本地/远端文件保留，不删
  }
  if (i >= 0) {
    if (all[i].status !== "downloaded") queueDownload(all[i]);
    return;
  }
  const tr = KNOWN.get(key) || null;
  if (!tr) throw fail("unavailable", "找不到这首歌的资料，请重新搜索后再点红心");
  const rec = { id: key, track: tr, addedAt: Date.now(), status: "pending" };
  const fresh = loadLiked();
  if (!fresh.some((r) => r.id === key)) {
    fresh.unshift(rec);
    saveLiked(fresh);
  }
  queueDownload(rec);
}

function patchRecord(id, patch) {
  const all = loadLiked();
  const rec = all.find((r) => r.id === id);
  if (!rec) return null;
  Object.assign(rec, patch);
  saveLiked(all);
  return rec;
}

// 文件布局（主流本地音乐库约定：按标签分艺人/专辑目录，文件名用歌名）：
//   <根>/<艺人>/<专辑>/<歌名>.<ext>
// 路径段做文件系统清洗（去掉 \ / : * ? " < > | 和控制字符，限长）。
function sanitizeSeg(x, maxLen) {
  let s = String(x == null ? "" : x)
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "");
  if (!s) s = "Unknown";
  if (s.length > maxLen) s = s.slice(0, maxLen).trim();
  return s;
}

function relPathFor(track, ext) {
  const tr = track || {};
  const ar = (tr.artists && tr.artists[0] && tr.artists[0].name) || "";
  const al = (tr.album && tr.album.name) || "";
  const nm = tr.name || "";
  return (
    sanitizeSeg(ar || "Unknown Artist", 60) +
    "/" +
    sanitizeSeg(al || "Unknown Album", 80) +
    "/" +
    sanitizeSeg(nm || "Unknown Title", 90) +
    "." +
    String(ext || "mp3").toLowerCase()
  );
}

function urlForRemote(base, rel) {
  const parts = String(rel || "").split("/").map(encodeURIComponent);
  return base.replace(/\/+$/, "") + "/" + parts.join("/");
}

function downloadDir() {
  let d = "";
  try {
    d = String(host.setting("downloadDir") || "").trim();
  } catch (e) {}
  if (!d) d = String(host.dataDir || host.dir || ".") + "/downloads";
  return d.replace(/[\\/]+$/, "");
}

function localFileFor(id, type) {
  const safe = String(id).replace(/[^A-Za-z0-9_-]/g, "_");
  return downloadDir() + "/" + safe + "." + String(type || "mp3").toLowerCase();
}

const dlQueue = [];
let dlRunning = 0;

function queueDownload(rec) {
  if (!rec || rec.status === "downloaded") return;
  if (dlQueue.some((q) => q.id === rec.id)) return;
  dlQueue.push({ id: rec.id, track: rec.track });
  pump();
}

function pump() {
  while (dlRunning < DL_CONCURRENCY && dlQueue.length > 0) {
    const job = dlQueue.shift();
    dlRunning++;
    downloadJob(job)
      .catch((e) => patchRecord(job.id, { status: "failed", error: String((e && e.message) || e) }))
      .then(() => {
        dlRunning--;
        pump();
      });
  }
}

// 远程保险库（音乐存 PC，不占 Mac 磁盘）：
//   sshHost 非空 → 下载走 ssh 在远端 curl，播放用 remoteURL 的 http 地址
//   sshHost 留空 → 下载到本机 downloadDir，播放用 file://
function remoteConfig() {
  let hostName = "";
  let dir = "";
  let base = "";
  try {
    hostName = String(host.setting("sshHost") || "").trim();
    dir = String(host.setting("remoteDir") || "").trim() || "/data/music";
    base = String(host.setting("remoteURL") || "").trim().replace(/\/+$/, "");
  } catch (e) {}
  if (!hostName) return null;
  return { hostName: hostName, dir: dir, base: base };
}

function fileNameFor(id, type) {
  const safe = String(id).replace(/[^A-Za-z0-9_-]/g, "_");
  return safe + "." + String(type || "mp3").toLowerCase();
}

async function downloadJob(job) {
  patchRecord(job.id, { status: "downloading", error: "" });
  const vid = ytVideoId(job.id);
  if (vid) {
    await downloadYtJob(job, vid);
    return;
  }
  let st;
  try {
    st = await getPlayable(job.id);
  } catch (e) {
    patchRecord(job.id, { status: "failed", error: "取流失败: " + String((e && e.message) || e) });
    return;
  }
  const type = String(st.type || "mp3").toLowerCase();
  const name = relPathFor(job.track, type);
  const referer = (st.headers && (st.headers.Referer || st.headers.referer)) || "";
  const agent = (st.headers && (st.headers["User-Agent"] || st.headers["user-agent"])) || UA;
  const remote = remoteConfig();
  let proc;
  try {
    if (remote) {
      proc = host.spawn("bin/fetch-remote.sh", [remote.hostName, remote.dir, name, st.url, referer, agent]);
    } else {
      proc = host.spawn("bin/fetch.sh", [downloadDir() + "/" + name, st.url, referer, agent]);
    }
  } catch (e) {
    patchRecord(job.id, { status: "failed", error: "启动下载失败: " + String((e && e.message) || e) });
    return;
  }
  for (;;) {
    const line = await proc.readLine();
    if (line === null || line === undefined) break;
    console.log("fetch:", line);
  }
  const code = await proc.wait();
  if (code === 0) {
    if (remote) {
      patchRecord(job.id, { status: "downloaded", via: "remote", remote: name, file: "", type, quality: st.quality || "" });
    } else {
      patchRecord(job.id, { status: "downloaded", via: "local", file: downloadDir() + "/" + name, type, quality: st.quality || "" });
    }
  } else {
    let why = "";
    try {
      why = String((await proc.errorOutput()) || "");
    } catch (e) {}
    patchRecord(job.id, { status: "failed", error: "下载失败" + (why ? ": " + why.slice(0, 200) : "") });
  }
}

// YouTube 曲目：yt-dlp 转 mp3 → 本机 downloadDir 或 ssh 送到远端保险库
async function downloadYtJob(job, videoId) {
  const tools = await ytTools();
  if (!tools.ytdlp) {
    patchRecord(job.id, { status: "failed", error: "没找到 yt-dlp" });
    return;
  }
  const name = relPathFor(job.track, "mp3");
  const remote = remoteConfig();
  const ck = ytCookies();
  let proc;
  try {
    if (remote) {
      proc = host.spawn("bin/fetch-yt-remote.sh", [remote.hostName, remote.dir, name, videoId, ck, tools.ytdlp, tools.node, tools.ffmpeg]);
    } else {
      proc = host.spawn("bin/fetch-yt.sh", [downloadDir() + "/" + name, videoId, ck, tools.ytdlp, tools.node, tools.ffmpeg]);
    }
  } catch (e) {
    patchRecord(job.id, { status: "failed", error: "启动下载失败: " + String((e && e.message) || e) });
    return;
  }
  for (;;) {
    const line = await proc.readLine();
    if (line === null || line === undefined) break;
    console.log("fetch-yt:", line);
  }
  const code = await proc.wait();
  if (code === 0) {
    if (remote) {
      patchRecord(job.id, { status: "downloaded", via: "remote", remote: name, file: "", type: "mp3", quality: "high" });
    } else {
      patchRecord(job.id, { status: "downloaded", via: "local", file: downloadDir() + "/" + name, type: "mp3", quality: "high" });
    }
  } else {
    let why = "";
    try {
      why = String((await proc.errorOutput()) || "");
    } catch (e) {}
    patchRecord(job.id, { status: "failed", error: "下载失败" + (why ? ": " + why.slice(0, 200) : "") });
  }
}

// 播放：收藏过且已下好 → 播保险库里的那一份；否则走在线源。
export async function stream({ id, quality }) {
  try {
    return await streamPick({ id, quality });
  } catch (e) {
    dbg("stream " + id + " failed: " + ((e && e.message) || e));
    throw e;
  }
}

async function streamPick({ id, quality }) {
  const rec = loadLiked().find((r) => r.id === String(id));
  if (rec && rec.status === "downloaded") {
    if (rec.via === "remote" && rec.remote) {
      const rc = remoteConfig();
      if (rc && rc.base) {
        return { url: urlForRemote(rc.base, rec.remote), type: rec.type || "mp3", quality: rec.quality || "standard" };
      }
    }
    if (rec.file) {
      return { url: "file://" + rec.file, type: rec.type || "mp3", quality: rec.quality || "standard" };
    }
  }
  return getPlayable(id);
}

// 插件加载时：上次没下完 / 下失败的收藏，接着再试一次。
try {
  for (const r of loadLiked()) {
    if (r && r.status !== "downloaded") queueDownload(r);
  }
} catch (e) {}

try {
  dbg("boot v0.7.0 fetch=" + typeof fetch + " host.spawn=" + typeof host.spawn);
} catch (e) {}
