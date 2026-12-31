// MyGo Music 插件 — 音乐下载 / Music Download
// 数据来源：https://flac.music.hi.cn/ （网易云 wyy / 酷我 kuwo）
// 导出能力：browse, search, album, stream, lyrics，以及「我的歌单」增删改查
//
// 架构说明：
//   search —— 固定「多站合一」（网易云 + 酷我）检索歌曲，支持分页（offset）。
//   stream —— 播放 / 下载共用。默认音质为无损：
//             lossless → FLAC；没有 FLAC 时自动回退到最高音质 MP3（320）。
//             可在插件设置里用 quality 覆盖（high = MP3 320，standard = MP3 128）。
//             返回的 type 决定下载文件扩展名，因此“无损”质量会下载到 .flac 文件。
//   lyrics —— 拉取 LRC 歌词。
//   album  —— 专辑详情 + 曲目。
//   browse —— 榜单页（网易云歌单链接带封面）+「我的歌单」。
//
// 反爬要点：getUrl / getLyric 需要 time + sign，且会过期；每次调用前先用
// act=song 取一次最新的 time/sign/minfo。直链音频需要带 Referer 才能下载。

const API_BASE = "https://flac.music.hi.cn/ajax.php?act=";
const PAGE = 20;
const REQUEST_TIMEOUT = 8000; // 单次外部请求超时（毫秒）
const STREAM_DEADLINE = 25000; // stream 整体预算，须小于宿主 30s 调用超时
const LYRICS_DEADLINE = 18000; // lyrics 整体预算
const SEARCH_DEADLINE = 25000; // search 整体预算（totalOf + 两站 fetchRange）
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

// 网易云榜单（歌单 id）
const CHARTS = [
  { title: "热歌榜", id: "3778678" },
  { title: "新歌榜", id: "3779629" },
  { title: "飙升榜", id: "19723756" },
  { title: "原创榜", id: "2884035" },
];

// 供 host.t 翻译
function t(s) {
  try {
    return host.t(s);
  } catch (e) {
    return s;
  }
}

function fail(code, message) {
  const e = new Error(message);
  e.code = code; // 当前只用 unavailable
  return e;
}

// 轻量调试环：出错时把原因写进插件 storage 的 "dbg" 键（最多 30 条），
// 方便在真机上看不到控制台时排查（读 plugin-data/<id>/storage.json）。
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

// 表单编码（不依赖 URLSearchParams）
function enc(params) {
  return Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== "")
    .map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(String(params[k])))
    .join("&");
}

// timeoutMs：本次请求的独立超时；缺省用 REQUEST_TIMEOUT，且不会超过它。
async function api(act, params, timeoutMs) {
  const to =
    typeof timeoutMs === "number"
      ? Math.max(1000, Math.min(timeoutMs, REQUEST_TIMEOUT))
      : REQUEST_TIMEOUT;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), to);
  let res;
  try {
    res = await fetch(API_BASE + act, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        Accept: "application/json",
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

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// 对上游偶发抖动做有限次重试（用于 search 这类可幂等请求）。
// timeoutMs 同 api()；remain() 可选，返回距总 deadline 的剩余毫秒，
// 每次尝试（含重试）都用当时的剩余值作为本次超时，剩余预算不足以再试时提前放弃。
async function apiRetry(act, params, timeoutMs, tries, remain) {
  tries = tries || 3;
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await api(act, params, remain ? remain() : timeoutMs);
    } catch (e) {
      last = e;
      if (i < tries - 1) {
        const wait = 200 * (i + 1);
        if (remain && remain() < wait + 1000) break;
        await sleep(wait);
      }
    }
  }
  throw last;
}

// 限制并发地 map：最多 limit 个 fn 同时在飞，保持结果顺序；单项失败记为 null。
async function mapLimit(items, limit, fn) {
  const res = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        res[i] = await fn(items[i], i);
      } catch (e) {
        res[i] = null;
      }
    }
  };
  const n = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: n }, () => worker()));
  return res;
}

// 插件内“下载音质”设置：覆盖 App 的全局音质；默认（留空）= 无损。
function settingQuality() {
  let v = "";
  try {
    v = String(host.setting("quality") || "").trim().toLowerCase();
  } catch (e) {}
  if (/^(high|320|hq|高音质|高)$/.test(v)) return "high";
  if (/^(standard|128|std|标准)$/.test(v)) return "standard";
  // 默认（含 lossless / 留空）：优先无损 FLAC；没有 FLAC 时由 pickMinfo 回退到最高 MP3
  return "lossless";
}

// id 形如 "<platform>:<songId>" / "<platform>:<albumId>"
function parseId(id) {
  const s = String(id == null ? "" : id);
  const i = s.indexOf(":");
  if (i < 0) return { platform: "", id: s };
  return { platform: s.slice(0, i), id: s.slice(i + 1) };
}

// 见过的曲目（id → Track）：点赞时直接用它做元数据快照，不再问上游。
const KNOWN = new Map();
function remember(tr) {
  if (tr && tr.id) {
    KNOWN.set(tr.id, tr);
    if (KNOWN.size > 1000) KNOWN.delete(KNOWN.keys().next().value);
  }
  return tr;
}

// 接口歌曲对象 → MyGo Track
function songToTrack(platform, it) {
  const albumId = it.album_id ? platform + ":" + it.album_id : "";
  return remember({
    id: platform + ":" + it.id,
    name: it.name || "",
    artists: [{ id: "", name: it.artist || "", imageUrl: "" }],
    album: {
      id: albumId,
      name: it.album_name || "",
      imageUrl: it.pic_url || "",
    },
    duration: Math.round(Number(it.duration || 0) * 1000), // 秒 → 毫秒
    url: it.link || "",
    unavailable: false,
  });
}

// 搜索结果短缓存：避免 all 模式为拿 total 而重复拉 page1。
const searchCache = new Map(); // key -> { list, total, exp }
const SEARCH_CACHE_TTL = 5 * 60 * 1000;

function cacheGet(platform, keyword, page) {
  if (page !== 1) return null;
  const c = searchCache.get(platform + "|" + keyword);
  return c && c.exp > Date.now() ? c : null;
}
function cacheSetPage1(platform, keyword, list, total) {
  // 不做空结果负缓存：冷启动/瞬时失败返回的空列表不应被记住，否则会抵消重试。
  if (!Array.isArray(list) || list.length === 0) return;
  // Map 保持插入序：容量满时逐条淘汰最旧项，而不是全量清空
  while (searchCache.size >= 100) searchCache.delete(searchCache.keys().next().value);
  searchCache.set(platform + "|" + keyword, {
    list: list,
    total: total,
    exp: Date.now() + SEARCH_CACHE_TTL,
  });
}

// 按绝对下标 [start, start+count) 拉取某平台搜索结果。remain 同 apiRetry。
// 返回的 total 统一处理站点怪癖：total>0 但列表为空 → 0；接口未给 total → 以列表长度兜底。
async function fetchRange(platform, keyword, start, count, remain) {
  const out = [];
  let total = 0;
  const firstPage = Math.floor(start / PAGE) + 1;
  const lastPage = Math.floor((start + count - 1) / PAGE) + 1;
  for (let p = firstPage; p <= lastPage; p++) {
    let list;
    let pageTotal = 0;
    const cached = cacheGet(platform, keyword, p);
    if (cached) {
      list = cached.list;
      pageTotal = cached.total;
    } else {
      let d;
      try {
        d = await apiRetry("search", { platform: platform, keyword: keyword, page: p, size: PAGE }, undefined, 3, remain);
      } catch (e) {
        dbg("search " + platform + " failed: " + ((e && e.message) || e));
        break; // 某站失败不影响另一站
      }
      list = (d && d.list) || [];
      pageTotal = Number(d && d.total) || 0;
      if (p === 1) cacheSetPage1(platform, keyword, list, pageTotal);
    }
    if (pageTotal) total = pageTotal;
    if (list.length === 0) {
      if (p === firstPage) total = 0; // 站点怪癖：total>0 但列表为空
      break;
    }
    if (!total) total = list.length; // 接口未给 total 时以列表长度兜底
    for (let i = 0; i < list.length; i++) {
      const abs = (p - 1) * PAGE + i;
      if (abs >= start && abs < start + count) out.push(list[i]);
    }
    if (list.length < PAGE) break;
  }
  return { items: out, total: total };
}

// 某站搜索总数：委托 fetchRange 取第一页的 total（缓存命中时不再发请求）。
async function totalOf(platform, keyword, remain) {
  try {
    return (await fetchRange(platform, keyword, 0, 1, remain)).total;
  } catch (e) {
    return 0;
  }
}

// 固定「多站合一」：先网易云，再酷我，连续无空洞，保证 offset 分页语义正确。
// 两站的 totalOf 与 fetchRange 均并行执行，整体限时 SEARCH_DEADLINE（须小于宿主 30s 超时）。
async function doSearch(keyword, offset) {
  const deadline = Date.now() + SEARCH_DEADLINE;
  const remain = () => deadline - Date.now();
  const count = PAGE;
  const totals = await Promise.all([totalOf("wyy", keyword, remain), totalOf("kuwo", keyword, remain)]);
  const wyyTotal = totals[0];
  const kuwoTotal = totals[1];
  const combinedTotal = wyyTotal + kuwoTotal;
  const end = Math.min(offset + count, combinedTotal);
  const wa0 = offset;
  const wa1 = Math.min(end, wyyTotal);
  const ka0 = Math.max(offset, wyyTotal);
  const ka1 = end;
  const [wyyR, kuwoR] = await Promise.all([
    wa1 > wa0 ? fetchRange("wyy", keyword, wa0, wa1 - wa0, remain) : null,
    ka1 > ka0 ? fetchRange("kuwo", keyword, ka0 - wyyTotal, ka1 - ka0, remain) : null,
  ]);
  const tracks = [];
  if (wyyR) for (const it of wyyR.items) tracks.push(songToTrack("wyy", it));
  if (kuwoR) for (const it of kuwoR.items) tracks.push(songToTrack("kuwo", it));
  return { tracks: tracks, more: offset + count < combinedTotal };
}

export async function search({ query, kind, offset }) {
  kind = kind || "tracks";
  offset = Math.max(0, Number(offset) || 0);
  const q = String(query == null ? "" : query).trim();
  if (!q || kind !== "tracks") return { [kind]: [], more: false };
  const r = await doSearch(q, offset);
  return { [kind]: r.tracks, more: r.more };
}

// 搜索框输入时的下拉建议（App 会 220ms 防抖后调用；只挑酷我单站、4s 超时）
export async function suggest({ query } = {}) {
  const q = String(query == null ? "" : query).trim();
  if (!q) return [];
  try {
    const d = await api("search", { platform: "kuwo", keyword: q, page: 1, size: 8 }, 4000);
    const list = (d && d.list) || [];
    const out = [];
    for (const it of list) {
      const name = String((it && it.name) || "").trim();
      if (!name) continue;
      const artist = String((it && it.artist) || "").trim();
      out.push(artist ? name + " - " + artist : name);
      if (out.length >= 8) break;
    }
    return out;
  } catch (e) {
    return [];
  }
}

export async function album({ id }) {
  const p = parseId(id);
  if (p.platform !== "wyy" && p.platform !== "kuwo") {
    throw fail("unavailable", "invalid album id");
  }
  const d = await api("album", { platform: p.platform, id: p.id, page: 1, size: 100 });
  const info = (d && d.info) || {};
  const tracks = ((d && d.list) || []).map((it) => songToTrack(p.platform, it));
  return {
    album: {
      id: String(id),
      name: info.name || "",
      imageUrl: info.pic_url || "",
      artists: [{ id: "", name: info.artist || "" }],
      released: "",
    },
    tracks: tracks,
  };
}

// 依据质量给出“有序候选音源”列表（前一个取流失败会继续试后面的）：
//   lossless → flac(s) → mp3（320 优先）
//   high     → mp3 320 → 其它 mp3 → flac（兜底）
//   standard → mp3 128 → 其它 mp3 → flac（兜底）
// 这样既能在“根本没有无损”时回退 MP3，也能在“有无损但该无损取流失败”时继续退到 MP3。
function pickCandidates(minfo, quality) {
  const list = Array.isArray(minfo) ? minfo.filter((m) => m && m.format) : [];
  const flacs = list.filter((m) => m.format === "flac");
  const mp3s = list
    .filter((m) => m.format === "mp3")
    .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0)); // 高码率优先
  const byBitrate = (br) => mp3s.find((m) => String(m.bitrate) === String(br));
  const order = [];
  const add = (m) => {
    if (m && order.indexOf(m) < 0) order.push(m);
  };
  if (quality === "high") {
    add(byBitrate(320) || mp3s[0]);
    mp3s.forEach(add);
    flacs.forEach(add);
  } else if (quality === "standard") {
    add(byBitrate(128) || mp3s[mp3s.length - 1]);
    mp3s.forEach(add);
    flacs.forEach(add);
  } else {
    // lossless（默认）
    flacs.forEach(add);
    mp3s.forEach(add);
  }
  return order;
}

function parseSize(s) {
  if (typeof s === "number" && isFinite(s)) return Math.round(s);
  const m = /([\d.]+)\s*([KMGT]?B)/i.exec(String(s == null ? "" : s));
  if (!m) return undefined;
  const n = parseFloat(m[1]);
  if (!isFinite(n)) return undefined;
  const mult =
    { B: 1, KB: 1024, MB: 1024 * 1024, GB: 1024 * 1024 * 1024, TB: 1024 * 1024 * 1024 * 1024 }[
      m[2].toUpperCase()
    ] || 1;
  return Math.round(n * mult);
}

// 反复取最新的 act=song（time/sign 会过期、偶发一次无效），再执行 fn(item, remain)。
// remain() 返回“距总 deadline 的剩余毫秒”，供后续请求作为超时，保证整体不超宿主调用上限。
async function withFreshSong(platform, songId, attempts, deadlineMs, fn) {
  let lastErr;
  const deadline = Date.now() + deadlineMs;
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt > 0) {
      const wait = 300 * attempt;
      if (Date.now() + wait >= deadline) break;
      await new Promise((r) => setTimeout(r, wait));
    }
    const rem = deadline - Date.now();
    if (rem < 1500) break;
    try {
      const d = await api("song", { platform: platform, id: songId }, rem);
      const item = ((d && d.list) || [])[0];
      if (!item) throw fail("unavailable", "song not found");
      return await fn(item, () => Math.max(1000, deadline - Date.now()));
    } catch (e) {
      lastErr = e;
      if (e && e.noRetry) throw e; // 永久性错误（如无任何音源）：不再重试
    }
  }
  throw lastErr || fail("unavailable", "request failed");
}

async function streamOnline(id) {
  // 音质策略由插件设置决定：默认（未设置）= 无损；high = MP3 320；standard = MP3 128。
  // 这是本插件的产品选择（默认无损并覆盖 App 全局音质），因此不再读取 App 传入的 quality。
  const want = settingQuality();
  const p = parseId(id);
  if (p.platform !== "wyy" && p.platform !== "kuwo") {
    throw fail("unavailable", "invalid track id");
  }
  const songId = p.id;
  const referer = p.platform === "kuwo" ? "https://www.kuwo.cn/" : "https://music.163.com/";
  // 总耗时限制在 STREAM_DEADLINE 内，避免超过宿主 30s 调用超时。
  return withFreshSong(p.platform, songId, 4, STREAM_DEADLINE, async (item, remain) => {
    const candidates = pickCandidates(item.minfo, want);
    if (candidates.length === 0) {
      // 确实没有任何可用音源：重新取签名也没用，直接放弃（不触发 4 次重试）
      const e = fail("unavailable", "no source for quality: " + want);
      e.noRetry = true;
      throw e;
    }
    let lastErr;
    // 依次尝试每个候选音源：某档取流失败（无版权/VIP/瞬时）就退到下一档
    for (const info of candidates) {
      try {
        const u = await api(
          "getUrl",
          {
            platform: p.platform,
            songid: songId,
            format: info.format,
            bitrate: info.bitrate,
            time: item.time,
            sign: item.sign,
          },
          remain()
        );
        if (!u || !u.url) throw fail("unavailable", "no download url");
        // 实际音质（可能回退：例如没有 FLAC 或 FLAC 取流失败时下载到 MP3 320）
        const actualQuality =
          info.format === "flac"
            ? "lossless"
            : String(info.bitrate) === "320"
            ? "high"
            : "standard";
        return {
          url: u.url,
          type: u.format || info.format || "mp3",
          quality: actualQuality,
          bitRate: Number(info.bitrate) || undefined,
          size: parseSize(info.size),
          headers: { Referer: referer, "User-Agent": UA },
        };
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || fail("unavailable", "no download url");
  });
}

export async function lyrics({ id }) {
  const p = parseId(id);
  if (p.platform !== "wyy" && p.platform !== "kuwo") return { lrc: "" };
  try {
    return await withFreshSong(p.platform, p.id, 3, LYRICS_DEADLINE, async (item, remain) => {
      const data = await api(
        "getLyric",
        { platform: p.platform, songid: p.id, time: item.time, sign: item.sign },
        remain()
      );
      const lrc = typeof data === "string" ? data : (data && (data.lrc || data.lyric || "")) || "";
      if (!lrc) throw fail("unavailable", "no lyrics"); // 空歌词视为失败，继续重试
      return { lrc: lrc };
    });
  } catch (e) {
    return { lrc: "" };
  }
}

// 网易云榜单链接（带封面，向接口取每个歌单的 pic_url）
async function wyyChartLinks() {
  return Promise.all(
    CHARTS.map(async (c) => {
      let title = c.title;
      let imageUrl = "";
      try {
        const d = await api("playlist", { platform: "wyy", id: c.id, page: 1, size: 1 });
        const info = (d && d.info) || {};
        if (info.name) title = info.name;
        if (info.pic_url) imageUrl = info.pic_url;
      } catch (e) {}
      return {
        title: t(title),
        subtitle: t("NetEase Cloud Music"),
        imageUrl: imageUrl,
        page: "playlist:wyy:" + c.id,
      };
    })
  );
}

// 榜单页缓存：榜单标题/封面基本不变，避免每次进页都向 4 个歌单各发一次请求。
// 封面全部缺失（上游抖动）时不缓存，下次进页重试。
// 只缓存 links；sections 数组每次新建，防止调用方 push「我的歌单」分区时污染缓存。
let chartsCache = null; // { links, exp }
const CHARTS_CACHE_TTL = 10 * 60 * 1000;

// 榜单页分栏：网易云榜单
async function chartSections() {
  let links;
  if (chartsCache && chartsCache.exp > Date.now()) {
    links = chartsCache.links;
  } else {
    links = await wyyChartLinks();
    if (links.some((l) => l.imageUrl)) {
      chartsCache = { links: links, exp: Date.now() + CHARTS_CACHE_TTL };
    }
  }
  return [{ title: t("NetEase Cloud Music"), links: links }];
}

export async function browse({ page }) {
  const s = String(page == null ? "" : page);
  if (s === "charts") {
    const sections = await chartSections();
    // 热门榜单下面就是「我的歌单」
    sections.push({
      title: t("My Playlists"),
      playlists: listPlaylistsMeta(),
    });
    return {
      title: t("Charts"),
      sections: sections,
    };
  }
  if (s.indexOf("playlist:") === 0) {
    const rest = s.slice("playlist:".length);
    const parts = rest.split(":");
    const platform = parts[0];
    const pid = parts[1];
    const pageNum = Math.max(1, Number(parts[2]) || 1);
    const d = await api("playlist", {
      platform: platform,
      id: pid,
      page: pageNum,
      size: PAGE,
    });
    const info = (d && d.info) || {};
    const tracks = ((d && d.list) || []).map((it) => songToTrack(platform, it));
    const total = Number(d && d.total) || 0;
    const section = { title: t("Songs"), tracks: tracks };
    if (pageNum * PAGE < total) {
      section.morePage = "playlist:" + platform + ":" + pid + ":" + (pageNum + 1);
    }
    return {
      title: info.name || t("Playlist"),
      subtitle: info.description || "",
      sections: [section],
    };
  }
  throw fail("unavailable", "no such page");
}

// ===================== 歌单（我的歌单，本地保存于 host.storage） =====================
// 右键歌曲 → 「添加到歌单」由 App 调用 addToPlaylist；歌单数据存在本插件 storage。
const PL_KEY = "playlists";

function loadPlaylists() {
  try {
    const v = host.storage.get(PL_KEY);
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

function savePlaylists(list) {
  try {
    host.storage.set(PL_KEY, list);
  } catch (e) {}
}

function newPlaylistId() {
  return "pl_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
}

function playlistMeta(pl) {
  return {
    id: pl.id,
    name: pl.name,
    imageUrl: pl.imageUrl || "",
    description: pl.description || "",
    owner: pl.owner || "",
    trackCount: Array.isArray(pl.tracks) ? pl.tracks.length : pl.trackCount || 0,
    mine: true,
  };
}

function listPlaylistsMeta() {
  return loadPlaylists().map(playlistMeta);
}

function findPlaylist(list, id) {
  return list.find((pl) => pl.id === id) || null;
}

function refreshPlaylistCover(pl) {
  if (pl.tracks && pl.tracks.length > 0) {
    const t0 = pl.tracks[0];
    if (t0 && t0.album && t0.album.imageUrl) pl.imageUrl = t0.album.imageUrl;
  } else {
    pl.imageUrl = ""; // 空歌单不留已删歌曲的封面
  }
}

// 把 track id 还原成完整 Track（加入歌单时保存元数据，供歌单页展示/播放）
async function resolveTrackById(id) {
  const p = parseId(id);
  if (!p.id || (p.platform !== "wyy" && p.platform !== "kuwo")) return null;
  try {
    const d = await apiRetry("song", { platform: p.platform, id: p.id });
    const it = d && d.list && d.list[0];
    if (it) return songToTrack(p.platform, it);
  } catch (e) {}
  return null;
}

export async function playlists() {
  return listPlaylistsMeta();
}

export async function playlist({ id }) {
  const pl = findPlaylist(loadPlaylists(), String(id));
  if (!pl) throw fail("unavailable", "playlist not found");
  return Object.assign(playlistMeta(pl), { tracks: pl.tracks || [] });
}

export async function createPlaylist({ name }) {
  const list = loadPlaylists();
  const nm = String(name == null ? "" : name).trim() || t("New Playlist");
  const pl = {
    id: newPlaylistId(),
    name: nm,
    imageUrl: "",
    description: "",
    owner: "",
    mine: true,
    tracks: [],
  };
  list.unshift(pl);
  savePlaylists(list);
  return Object.assign(playlistMeta(pl), { tracks: [] });
}

export async function renamePlaylist({ id, name }) {
  const list = loadPlaylists();
  const pl = findPlaylist(list, String(id));
  if (!pl) throw fail("unavailable", "playlist not found");
  const nm = String(name == null ? "" : name).trim();
  if (nm) pl.name = nm;
  savePlaylists(list);
}

export async function deletePlaylist({ id }) {
  const list = loadPlaylists();
  if (!findPlaylist(list, String(id))) throw fail("unavailable", "playlist not found");
  savePlaylists(list.filter((pl) => pl.id !== String(id)));
}

export async function addToPlaylist({ id, trackIds }) {
  const plId = String(id);
  // 第一次读盘只为了找出缺失 id；随后的网络解析不再持有这份快照，
  // 避免“解析期间其他调用改了歌单，最后被本调用整体写回覆盖”的丢失更新。
  const first = findPlaylist(loadPlaylists(), plId);
  if (!first) throw fail("unavailable", "playlist not found");
  if (!Array.isArray(first.tracks)) first.tracks = [];
  const have = new Set(first.tracks.map((tr) => tr.id));
  const missing = [];
  for (const tid of Array.isArray(trackIds) ? trackIds : []) {
    const key = String(tid);
    if (!have.has(key) && missing.indexOf(key) < 0) missing.push(key);
  }
  // 有界并发解析缺失曲目（每批 5 个），避免一次性几十个请求触发限流
  const resolved = missing.length
    ? await mapLimit(missing, 5, (k) => resolveTrackById(k))
    : [];
  // 解析完成后重新读盘并只更新目标歌单：load→save 之间无 await，单线程下原子。
  const list = loadPlaylists();
  const pl = findPlaylist(list, plId);
  if (!pl) throw fail("unavailable", "playlist not found"); // 解析期间歌单可能已被删除
  if (!Array.isArray(pl.tracks)) pl.tracks = [];
  const haveNow = new Set(pl.tracks.map((tr) => tr.id));
  let added = 0;
  let failed = 0;
  for (let i = 0; i < missing.length; i++) {
    const tr = resolved[i];
    if (tr && !haveNow.has(tr.id)) {
      pl.tracks.push(tr);
      haveNow.add(tr.id);
      added++;
    } else if (!tr) {
      failed++;
    }
  }
  refreshPlaylistCover(pl);
  savePlaylists(list);
  return { added, failed };
}

export async function removeFromPlaylist({ id, trackIds }) {
  const list = loadPlaylists();
  const pl = findPlaylist(list, String(id));
  if (!pl) throw fail("unavailable", "playlist not found");
  const drop = new Set((Array.isArray(trackIds) ? trackIds : []).map(String));
  pl.tracks = (pl.tracks || []).filter((tr) => !drop.has(tr.id));
  refreshPlaylistCover(pl);
  savePlaylists(list);
}

export async function movePlaylistTrack({ id, from, to }) {
  const list = loadPlaylists();
  const pl = findPlaylist(list, String(id));
  if (!pl) throw fail("unavailable", "playlist not found");
  const tracks = pl.tracks || [];
  const a = Number(from);
  const b = Number(to);
  if (!(a >= 0 && a < tracks.length && b >= 0 && b < tracks.length)) {
    throw fail("unavailable", "invalid track index");
  }
  const moved = tracks.splice(a, 1)[0];
  tracks.splice(b, 0, moved);
  pl.tracks = tracks;
  savePlaylists(list);
}


// ===================== 我的收藏（统一清单 + 点赞自动下载到本地） =====================
// 收藏清单存在插件自己的 storage（liked 键），不写回任何音乐平台：
//   平台下架不影响清单；每条收藏都带一份元数据快照（track）。
// 点赞时后台下载一份音频到本地（downloadDir，默认 <插件数据目录>/downloads）：
//   之后 stream 优先播本地文件（file://），离线也能听。
// 取消点赞只从清单移除，不删本地文件。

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
    return; // 本地文件保留，不删
  }
  if (i >= 0) {
    if (all[i].status !== "downloaded") queueDownload(all[i]);
    return;
  }
  let tr = KNOWN.get(key) || null;
  if (!tr) {
    try {
      tr = await resolveTrackById(key);
    } catch (e) {
      tr = null;
    }
  }
  if (!tr) throw fail("unavailable", "找不到这首歌的资料，无法收藏");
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
  return { hostName, dir, base };
}

function fileNameFor(id, type) {
  const safe = String(id).replace(/[^A-Za-z0-9_-]/g, "_");
  return safe + "." + String(type || "mp3").toLowerCase();
}

async function downloadJob(job) {
  patchRecord(job.id, { status: "downloading", error: "" });
  let st;
  try {
    st = await streamOnline(job.id);
  } catch (e) {
    patchRecord(job.id, { status: "failed", error: "取流失败: " + String((e && e.message) || e) });
    return;
  }
  const type = String(st.type || "mp3").toLowerCase();
  const name = fileNameFor(job.id, type);
  const referer = (st.headers && (st.headers.Referer || st.headers.referer)) || "";
  const agent = (st.headers && (st.headers["User-Agent"] || st.headers["user-agent"])) || UA;
  const remote = remoteConfig();
  let proc;
  try {
    if (remote) {
      proc = host.spawn("bin/fetch-remote.sh", [remote.hostName, remote.dir, name, st.url, referer, agent]);
    } else {
      proc = host.spawn("bin/fetch.sh", [localFileFor(job.id, type), st.url, referer, agent]);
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
      patchRecord(job.id, { status: "downloaded", via: "local", file: localFileFor(job.id, type), type, quality: st.quality || "" });
    }
  } else {
    let why = "";
    try {
      why = String((await proc.errorOutput()) || "");
    } catch (e) {}
    patchRecord(job.id, {
      status: "failed",
      error: "下载失败" + (why ? ": " + why.slice(0, 200) : ""),
    });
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
        return { url: rc.base + "/" + encodeURIComponent(rec.remote), type: rec.type || "mp3", quality: rec.quality || "lossless" };
      }
    }
    if (rec.file) {
      return { url: "file://" + rec.file, type: rec.type || "mp3", quality: rec.quality || "lossless" };
    }
  }
  return streamOnline(id);
}

// 插件加载时：上次没下完 / 下失败的收藏，接着再试一次。
try {
  for (const r of loadLiked()) {
    if (r && r.status !== "downloaded") queueDownload(r);
  }
} catch (e) {}

try { dbg("boot fetch=" + typeof fetch + " host.fetch=" + typeof host.fetch + " host.spawn=" + typeof host.spawn); } catch (e) {}
