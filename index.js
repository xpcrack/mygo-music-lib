// SongVault — MyGo Music 插件 v0.3.0
// 统一收藏清单（插件自持）+ 点赞自动下载 + 可选远程保险库（音乐留 PC）。
// 数据源：flac.music.hi.cn 的 myhkw 平台（wy / kw 两路）。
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

export async function search({ query, kind, offset }) {
  kind = kind || "tracks";
  const q = String(query == null ? "" : query).trim();
  const off = Math.max(0, Number(offset) || 0);
  if (!q || kind !== "tracks") return { [kind]: [], more: false };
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

  const tracks = [];
  for (const it of list) {
    const tr = songToTrack(it);
    if (tr) tracks.push(tr);
  }
  await fillDurations(tracks);
  searchState.set(q, { type: type, page: page, nextOffset: off + tracks.length });
  if (searchState.size > 60) searchState.delete(searchState.keys().next().value);
  return { tracks: tracks, more: more && tracks.length > 0 };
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
  if (!force) {
    const r = RAW.get(id);
    if (r) return r;
  }
  const rec = loadLiked().find((r) => r.id === id);
  const tr = rec && rec.track;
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
  let raw = RAW.get(key);
  if (!raw) raw = await findRaw(key, false);
  if (!raw) throw fail("unavailable", "找不到这首歌的取流信息，请重新搜索一次");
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
  dbg("boot v0.3.0 fetch=" + typeof fetch + " host.spawn=" + typeof host.spawn);
} catch (e) {}
