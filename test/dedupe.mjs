// 去重规则离线单测：不联网，直接把 index.js 里的去重段抠出来跑
// 跑法：node test/dedupe.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = fs.readFileSync(path.join(ROOT, "index.js"), "utf8");
const i = src.indexOf("// ===================== 歌曲去重");
const j = src.indexOf("function enc(params) {");
if (i < 0 || j < 0) throw new Error("找不到去重段");
const slice = src.slice(i, j) + "\nexport { songSig, sameSong, uniqueBySong, albumEarlier, normText };\n";
const m = await import("data:text/javascript;base64," + Buffer.from(slice, "utf8").toString("base64"));
const { sameSong, uniqueBySong, albumEarlier, normText } = m;

let failures = 0;
function check(ok, label, extra) {
  if (!ok) failures++;
  console.log((ok ? "ok   " : "FAIL ") + label + (extra !== undefined ? "  " + extra : ""));
}

const mk = (id, name, artists, album, year, duration) => ({
  id,
  name,
  artists: artists.map((a) => ({ id: "", name: a, imageUrl: "" })),
  album: { id: "", name: album, imageUrl: "", year },
  duration,
  url: "",
  unavailable: false,
});

// 同一首歌，两个专辑（原专 2003 / 精选 2007）
const orig = mk("wy:1", "说爱你", ["蔡依林"], "看我72变", 2003, 226533);
const comp = mk("wy:2", "说爱你", ["蔡依林"], "K情歌2", 2007, 226533);
check(sameSong(orig, comp), "同歌异专辑（艺人+时长一致）判为同一首");
check(!albumEarlier(orig, comp), "早专辑不会被晚专辑替换");
check(albumEarlier(comp, orig), "晚专辑遇到早专辑会被替换");
const kept = uniqueBySong([comp, orig]);
check(kept.length === 1 && kept[0].album.name === "看我72变", "uniqueBySong 只留一条，且是最早那张专辑", kept.map((t) => t.album.name + t.album.year).join(","));
const kept2 = uniqueBySong([orig, comp]);
check(kept2.length === 1 && kept2[0].album.name === "看我72变", "顺序反过来也留最早的");

// 不该合并的
check(!sameSong(mk("c1", "胭脂泪", ["景随风"], "胭脂泪", 0, 205238), mk("c2", "胭脂泪(DJ版)", ["景随风"], "胭脂泪", 0, 144000)), "带括号的 DJ 版不合并");
check(!sameSong(mk("c3", "洛神赋", ["戎六"], "洛神赋", 0, 239832), mk("c4", "洛神赋", ["聆兮"], "翻唱", 0, 240218)), "翻唱（不同艺人）不合并");
check(!sameSong(mk("c5", "Say Something", ["A Great Big World", "Christina Aguilera"], "Is There Anybody Out There?", 2014, 227000), mk("c6", "Say Something", ["A Great Big World"], "Is There Anybody Out There?", 2014, 230560)), "时长差 >3s 的 feat./剪辑版不合并");
check(sameSong(mk("c7", "Butter-Fly", ["和田光司"], "デジモンムービーソングコレクション", 2016, 257000), mk("c8", "Butter-Fly", ["和田光司"], "Butter-Fly", 1999, 258093)), "同艺人同长（差 1.1s）异专辑算同一首");
check(normText("デジモンムービーソングコレクション") !== "", "假名/拉丁都保留在归一化文本里");
check(normText("周杰倫") === normText("周杰伦"), "繁简归一");

// 去重后条数
const mixed = uniqueBySong([comp, orig, mk("wy:3", "胭脂泪", ["景随风"], "胭脂泪", 0, 205238), mk("wy:4", "胭脂泪(DJ版)", ["景随风"], "胭脂泪", 0, 144000)]);
check(mixed.length === 3, "2 条同歌异专辑并 1 + DJ 版单独留 = 3 条", String(mixed.length));

console.log(failures ? "FAILED: " + failures : "ALL PASSED");
process.exit(failures ? 1 : 0);
