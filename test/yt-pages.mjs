// YouTube Music 歌手页 / 专辑页 / 分类搜索验证：node test/yt-pages.mjs
// 只用到 network，不下载任何东西（不需要 yt-dlp / cookies）。
// 需要本机有 yt-dlp（PATH 或 /opt/homebrew/bin），可选 YT_COOKIES 指向 cookies.txt。
// 远程保险库模式：VAULT_SSH=my-pc VAULT_DIR=/data/music VAULT_URL=http://100.64.0.1:8899
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn as spawnProc, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "songvault-yt-"));
const src = fs.readFileSync(path.join(ROOT, "index.js"), "utf8");

const VAULT_SSH = process.env.VAULT_SSH || "";
const SETTINGS = {};
if (process.env.YT_COOKIES) SETTINGS.ytCookies = process.env.YT_COOKIES;
if (VAULT_SSH) {
  SETTINGS.sshHost = VAULT_SSH;
  SETTINGS.remoteDir = process.env.VAULT_DIR || "/data/music";
  SETTINGS.remoteURL = process.env.VAULT_URL || "";
}
const store = new Map();

function spawnStub(command, args = []) {
  const cmdPath = command.startsWith("/") ? command : command.includes("/") ? path.join(ROOT, command) : command;
  const child = spawnProc(cmdPath, args, { cwd: ROOT });
  const lines = [];
  let buf = "";
  let errOut = "";
  let waiter = null;
  const lineWaiters = [];
  let ended = false;
  child.stdout.on("data", (d) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      lines.push(buf.slice(0, i));
      buf = buf.slice(i + 1);
    }
    while (lineWaiters.length && lines.length) lineWaiters.shift()(lines.shift());
  });
  child.stderr.on("data", (d) => (errOut += d.toString()));
  child.on("error", (e) => {
    errOut += String(e && e.message);
    ended = true;
    while (lineWaiters.length) lineWaiters.shift()(null);
    if (waiter) waiter(1);
  });
  child.on("close", (code) => {
    if (buf) lines.push(buf);
    ended = true;
    while (lineWaiters.length) lineWaiters.shift()(lines.length ? lines.shift() : null);
    if (waiter) waiter(code ?? 1);
  });
  return {
    readLine() {
      if (lines.length) return Promise.resolve(lines.shift());
      if (ended) return Promise.resolve(null);
      return new Promise((r) => lineWaiters.push(r));
    },
    wait() {
      if (ended) return Promise.resolve(child.exitCode ?? 1);
      return new Promise((r) => (waiter = r));
    },
    errorOutput() {
      return Promise.resolve(errOut);
    },
    closeStdin() {
      try {
        child.stdin.end();
      } catch (e) {}
    },
    kill() {
      try {
        child.kill();
      } catch (e) {}
    },
  };
}

globalThis.host = {
  setting: (k) => SETTINGS[k],
  t: (s) => s,
  dir: ROOT,
  dataDir: DATA_DIR,
  storage: {
    get: (k) => (store.has(k) ? structuredClone(store.get(k)) : undefined),
    set: (k, v) => store.set(k, structuredClone(v)),
    remove: (k) => store.delete(k),
  },
  spawn: spawnStub,
};

const mod = await import("data:text/javascript;base64," + Buffer.from(src, "utf8").toString("base64"));
let failures = 0;
function check(ok, label, extra) {
  console.log((ok ? "  ok: " : "  FAIL: ") + label + (extra ? "  [" + extra + "]" : ""));
  if (!ok) failures++;
}

console.log("== 1. 歌曲搜索带艺人/专辑 id（点击歌手 / 专辑能跳页）");
const s = await mod.search({ query: "周杰伦", kind: "tracks", offset: 0 });
const t0 = s.tracks[0];
check(s.tracks.length > 0, "有结果", String(s.tracks.length));
check(t0 && t0.artists[0].id.indexOf("UC") === 0, "第一首的歌手有 browseId", t0 && t0.artists[0].id);
check(t0 && t0.album.id.indexOf("MPREb_") === 0, "第一首的专辑有 browseId", t0 && t0.album.id);
check(t0 && t0.duration > 0, "时长有值", String(t0 && t0.duration));

console.log("== 2. 分类搜索：歌手 / 专辑");
const ar = await mod.search({ query: "周杰伦", kind: "artists", offset: 0 });
check(Array.isArray(ar.artists) && ar.artists.length > 0, "歌手 tab 有结果", String(ar.artists.length));
check(ar.artists.some((a) => a.name.indexOf("周杰") === 0 && a.id.indexOf("UC") === 0 && a.imageUrl), "歌手字段齐全");
const al = await mod.search({ query: "周杰伦", kind: "albums", offset: 0 });
check(Array.isArray(al.albums) && al.albums.length > 0, "专辑 tab 有结果", String(al.albums.length));
check(al.albums.every((a) => a.id.indexOf("MPREb_") === 0 && a.name), "专辑 id/名字齐全");
check(al.albums.some((a) => a.released), "专辑有年份");

console.log("== 3. 歌手页（热门歌曲 + 专辑）");
const aid = ar.artists.find((a) => a.name.indexOf("周杰") === 0).id;
const ap = await mod.artist({ id: aid });
check(ap.artist.name.indexOf("周杰") === 0 && ap.artist.imageUrl, "歌手名 / 头像", ap.artist.name);
check(ap.tracks.length > 0 && ap.tracks.every((t) => t.id.indexOf("yt:") === 0), "热门歌曲", String(ap.tracks.length));
check(ap.tracks.every((t) => t.artists.some((x) => x.id === ap.artist.id)), "每首歌都署名该歌手", ap.tracks[0] && ap.tracks[0].name);
check(ap.tracks.every((t) => t.duration > 0), "歌曲列表带时长");
check(ap.tracks.length >= 50, "歌曲列表不是只有 5 首", String(ap.tracks.length));
check(ap.albums.length > 20, "专辑是完整 discography（多于 20 张）", String(ap.albums.length));
const yrs = ap.albums.map((a) => Number(a.released) || 0);
check(yrs.every((n, i) => i === 0 || yrs[i - 1] >= n), "专辑按年份倒序", yrs[0] + " → " + yrs[yrs.length - 1]);
check(ap.albums.length > 0 && ap.albums.every((a) => a.id.indexOf("MPREb_") === 0), "专辑货架", String(ap.albums.length));
check(ap.albums.every((a) => a.imageUrl && a.released), "专辑带封面/年份");

console.log("== 4. 专辑页（曲目 + 时长）");
const alid = ap.albums[0].id;
const alp = await mod.album({ id: alid });
check(alp.album.name.length > 0 && alp.album.imageUrl, "专辑名 / 封面", alp.album.name);
check(alp.album.artists.some((a) => a.name.indexOf("周杰") === 0), "专辑歌手", alp.album.artists.map((a) => a.name).join(","));
check(alp.tracks.length > 0, "曲目", String(alp.tracks.length));
check(alp.tracks.every((t) => t.duration > 0), "每首都有时长");
check(alp.tracks.every((t) => t.album.id === alid && t.album.name === alp.album.name), "曲目回填专辑");

console.log("== 5. 关注歌手 → 侧栏入口（虚拟歌单）+ 他的点赞歌单");
const fAid = ap.artist.id;
await mod.followArtist({ id: fAid, on: true });
check(((store.get("followed") || []).some((a) => a.id === fAid && a.name.indexOf("周杰") === 0)), "followArtist 落盘");
const ap2 = await mod.artist({ id: fAid });
check(ap2.artist.following === true, "artist() 返回 following");

// 造 3 条点赞：两条是这个歌手（一条靠 id 匹配、一条只有名字），一条别人
const mineA = ap.tracks[0];
const mineB = { id: "wy:1", name: "測試歌", artists: [{ id: "", name: ap.artist.name, imageUrl: "" }], album: { id: "", name: "", imageUrl: "" }, duration: 1000 };
const other = { id: "yt:other1", name: "别人的歌", artists: [{ id: "UCotherxxxxxxxxxxxxxxxxxx", name: "別人", imageUrl: "" }], album: { id: "", name: "", imageUrl: "" }, duration: 1000 };
store.set("liked", [{ id: mineA.id, track: mineA, addedAt: 1, status: "done" }, { id: mineB.id, track: mineB, addedAt: 2, status: "done" }, { id: other.id, track: other, addedAt: 3, status: "done" }]);

const pls = await mod.playlists();
check(Array.isArray(pls) && pls.length === 1 && pls[0].mine === true, "侧栏有 1 个歌手入口", JSON.stringify(pls.map((p) => p.name)));
check(pls[0].id === "artist:" + fAid && pls[0].name.indexOf("周杰") === 0 && pls[0].imageUrl, "入口 id/名字/头像", pls[0].id.slice(0, 20));
check(pls[0].trackCount === 2, "入口曲目数 = 2", String(pls[0].trackCount));
const pl = await mod.playlist({ id: pls[0].id });
check(pl.tracks.length === 2 && pl.tracks.some((t) => t.id === mineA.id) && pl.tracks.some((t) => t.id === mineB.id), "歌单 = 该歌手我点过赞的歌（id + 名字两种匹配）", pl.tracks.map((t) => t.name).join(" / "));
check(!pl.tracks.some((t) => t.id === other.id), "不含别人的歌");

mod.deletePlaylist({ id: pls[0].id });
check((await mod.playlists()).length === 0, "删除歌单 = 取消关注");

await mod.followArtist({ id: fAid, on: true });
await mod.followArtist({ id: fAid, on: false });
check((await mod.playlists()).length === 0 && (await mod.artist({ id: fAid })).artist.following !== true, "followArtist(on:false) 取消关注");

console.log("== 6. 导入歌单（网易云 / Spotify）");
const NE_PL = "3778678";
const SP_PL = "37i9dQZF1DXcBWIGoYBM5M";
SETTINGS.importPlaylists = "热歌榜|https://music.163.com/playlist?id=" + NE_PL + "\n我的Test|https://open.spotify.com/playlist/" + SP_PL;
const pls2 = await mod.playlists();
const neEntry = pls2.find((p) => p.id === "import:netease:" + NE_PL);
check(!!neEntry && neEntry.mine === true && neEntry.name === "热歌榜", "网易云歌单入口进侧栏（名字可自定义）", JSON.stringify(neEntry && { name: neEntry.name, count: neEntry.trackCount }));
let q0 = Date.now();
const nePl = await mod.playlist({ id: neEntry.id });
check(nePl.tracks.length > 50 && nePl.tracks.every((t) => /^myhkw:wy:\d+$/.test(t.id)), "网易云曲目映射成聚合站 id", nePl.tracks.length + " 首, " + (Date.now() - q0) + "ms");
check(nePl.tracks.every((t) => t.name && t.artists[0].name && t.album.name && t.duration > 0), "元数据齐全（名/艺人/专辑/时长）", nePl.tracks[0].name + " / " + nePl.tracks[0].artists[0].name + " / " + nePl.tracks[0].album.name + " / " + nePl.tracks[0].duration);
check(!!nePl.tracks[0].album.imageUrl, "带专辑封面");
let neUrl = "";
try {
  const stn = await mod.stream({ id: nePl.tracks[0].id });
  neUrl = (stn && stn.url) || "";
} catch (e) {
  neUrl = "ERR " + ((e && e.message) || e);
}
check(/^https?:/.test(neUrl), "网易云导入曲目能取到播放地址（聚合站取流）", neUrl.slice(0, 50));
let q1 = Date.now();
const nePl2 = await mod.playlist({ id: neEntry.id });
check(Date.now() - q1 < 500 && nePl2.tracks.length === nePl.tracks.length, "第二次打开走缓存", (Date.now() - q1) + "ms");

const spEntry = pls2.find((p) => p.id.indexOf("import:spotify:") === 0);
check(!!spEntry && spEntry.name === "我的Test" && spEntry.trackCount === 50, "Spotify 歌单入口进侧栏", JSON.stringify(spEntry && { name: spEntry.name, count: spEntry.trackCount }));
let q2 = Date.now();
const spPl = await mod.playlist({ id: spEntry.id });
check(spPl.tracks.length === 50 && spPl.tracks.every((t) => /^sp:[A-Za-z0-9]+$/.test(t.id)), "Spotify 曲目原样展示（id=sp:<trackId>，不批量预搜）", (Date.now() - q2) + "ms");
check(spPl.tracks[0].name === "BbY WOW" && spPl.tracks[0].artists[0].name === "KAROL G" && spPl.tracks[0].duration > 0, "曲目名/艺人/时长来自 Spotify", spPl.tracks[0].name + " / " + spPl.tracks[0].artists[0].name + " / " + spPl.tracks[0].duration);
let q3 = Date.now();
const spPl2 = await mod.playlist({ id: spEntry.id });
check(Date.now() - q3 < 500, "Spotify 二次打开走缓存", (Date.now() - q3) + "ms");

console.log("== 7. 跨平台同一首歌去重");
store.set("liked", []);
SETTINGS.importPlaylists = "eason|https://music.163.com/playlist?id=7662651829";
const neEason = await mod.playlist({ id: "import:netease:7662651829" });
const neHit = neEason.tracks.find((t) => t.name === "好久不见" && t.artists[0].name === "陈奕迅");
check(!!neHit, "网易云歌单里有陈奕迅《好久不见》（简体）", neHit && neHit.name + " / " + neHit.artists[0].name + " / " + neHit.album.name + " / " + neHit.duration);
const eArtist = await mod.search({ query: "陈奕迅", kind: "artists", offset: 0 });
const eAid = eArtist.artists[0].id;
const eap = await mod.artist({ id: eAid });
const ytHit = eap.tracks.find((t) => /^(好久不见|好久不見)$/.test(String(t.name).replace(/\s+/g, "")));
check(!!ytHit && ytHit.id !== neHit.id, "YouTube Music 那边是同一首（id 不同）", ytHit && ytHit.name + " / " + ytHit.artists[0].name + " / " + ytHit.album.name + " / " + ytHit.duration + " | " + ytHit.id);
store.set("liked", [{ id: ytHit.id, track: ytHit, addedAt: Date.now(), status: "downloaded", file: "/tmp/fake.m4a", type: "m4a" }]);
const il = mod.isLiked({ ids: [ytHit.id, neHit.id] });
check(il[ytHit.id] === true && il[neHit.id] === true, "赞了 YouTube 那条 → 网易云那条也显示已赞", JSON.stringify(il));
await mod.like({ id: neHit.id, on: true });
const lk1 = mod.liked({ offset: 0 });
check(lk1.tracks.length === 1, "再点同一首（网易云那条）→ 收藏里仍只有 1 条", String(lk1.tracks.length));
const stDup = await mod.stream({ id: neHit.id });
check(stDup && /tmp\/fake\.m4a$/.test(String(stDup.url || "")), "播网易云那条也复用已下载的那份", String(stDup && stDup.url));
await mod.like({ id: neHit.id, on: false });
check(mod.liked({ offset: 0 }).tracks.length === 0 && mod.isLiked({ ids: [ytHit.id] })[ytHit.id] === false, "取消任意一条 = 同一首的两个来源都没了");
const sr = await mod.search({ query: "好久不见 陈奕迅", kind: "tracks", offset: 0 });
const hits = sr.tracks.filter((t) => /^(好久不见|好久不見)$/.test(String(t.name).replace(/\s+/g, "")) && String(t.artists[0].name).indexOf("陈") === 0 && t.album && t.album.name === "认了吧");
check(hits.length === 1 && !sr.tracks.some((t) => t.id === neHit.id), "搜索结果里《好久不见》(认了吧) 只有一条，网易云那条已去掉", hits.map((t) => t.id + "@" + t.artists[0].name).join(" | ") + " / 共 " + sr.tracks.length + " 条");
console.log("  （同名不同版本/DJ 版不合并：", sr.tracks.filter((t) => String(t.name).indexOf("好久不见") >= 0).length, "条 好久不见 相关结果）");

console.log("== 8. 大歌单（4000+ 首）");
SETTINGS.importPlaylists = "big|https://music.163.com/playlist?id=6850340508";
const bigEntry = (await mod.playlists()).find((p) => p.id === "import:netease:6850340508");
check(!!bigEntry && bigEntry.name === "big" && bigEntry.trackCount > 3000, "大歌单入口", JSON.stringify(bigEntry && { name: bigEntry.name, count: bigEntry.trackCount }));
let b0 = Date.now();
const bigPl = await mod.playlist({ id: bigEntry.id });
let bMs = Date.now() - b0;
check(bigPl.tracks.length > 3000, "曲目全量，不截断在 300", bigPl.tracks.length + " 首, " + bMs + "ms");
check(bMs < 28000, "在 30s 插件调用超时内返回", bMs + "ms");
check(bigPl.tracks.every((t) => /^myhkw:wy:\d+$/.test(t.id) && t.name && t.duration >= 0), "曲目字段齐全", bigPl.tracks[0].name);
let b1 = Date.now();
const bigPl2 = await mod.playlist({ id: bigEntry.id });
check(Date.now() - b1 < 3000 && bigPl2.tracks.length === bigPl.tracks.length, "二次打开走缓存", (Date.now() - b1) + "ms");
let b2 = Date.now();
const bigLike = mod.isLiked({ ids: bigPl.tracks.slice(0, 50).map((t) => t.id) });
check(Date.now() - b2 < 2000 && Object.keys(bigLike).length === 50, "isLiked 查 50 个 id 不慢", (Date.now() - b2) + "ms");

console.log("== 9. 删除导入歌单 / 重新导入");
const delLink = "https://music.163.com/playlist?id=7662651829";
const delPid = "import:netease:7662651829";
SETTINGS.importPlaylists = delLink;
mod.setSetting({ key: "importPlaylists", value: delLink });
check((await mod.playlists()).some((p) => p.id === delPid), "导入后出现在侧栏");
check((await mod.playlist({ id: delPid })).tracks.length > 10, "能拿到曲目");
mod.deletePlaylist({ id: delPid });
check(!(await mod.playlists()).some((p) => p.id === delPid), "侧栏删除成功（不再出现）");
let gone = false;
try {
  await mod.playlist({ id: delPid });
} catch (e) {
  gone = true;
}
check(gone, "删掉后再打开同 id 报错");
check(!((store.get("impCache") || {})[delPid]), "该歌单缓存已清");
SETTINGS.importPlaylists = "";
mod.setSetting({ key: "importPlaylists", value: "" });
SETTINGS.importPlaylists = delLink;
mod.setSetting({ key: "importPlaylists", value: delLink });
check((await mod.playlists()).some((p) => p.id === delPid), "设置里重新粘一遍 → 又能导入");
check((await mod.playlist({ id: delPid })).tracks.length > 10, "重新拉取成功");

console.log("\n" + (failures ? "FAILED: " + failures : "ALL PASSED"));
process.exit(failures ? 1 : 0);
