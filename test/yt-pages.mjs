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

console.log("\n" + (failures ? "FAILED: " + failures : "ALL PASSED"));
process.exit(failures ? 1 : 0);
