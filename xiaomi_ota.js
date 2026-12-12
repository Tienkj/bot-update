"use strict";
/**
 * xiaomi_ota.js — Module kiểm tra cập nhật OTA Xiaomi cho bot Messenger.
 * CHỈ ĐỌC: chỉ hỏi server xem có bản mới không, không flash / không tải gì.
 *
 *   /ota             → kiểm tra bản mới (các vùng đã cài), tin ngắn gọn
 *   /linktairom      → quét & chỉ hiện link tải ROM truy cập được (200); chỉ hiện khi gõ lệnh này
 *   Báo tự động mỗi ngày: có bản mới thì báo bản mới, không thì báo "vẫn bản cũ".
 *
 * Không cần cài thêm package: dùng crypto/https có sẵn của Node.
 * Key/IV/payload theo các tool mã nguồn mở, đã chạy được với degas (SG).
 * Không gửi IMEI/serial thật: mỗi request dùng ID ngẫu nhiên.
 */

const https = require("https");
const http = require("http");
const crypto = require("crypto");

// ---------------------------------------------------------------- mặc định
const DEFAULT_REGIONS = {
    // code = 2 chữ vùng trong đuôi build (WNE[MI]XM), mod = ro.product.mod_device
    SG:  { code: "MI", mod: "{d}_global",     r: "SG",  zone: 2 },
    GL:  { code: "MI", mod: "{d}_global",     r: "GL",  zone: 2 },
    VN:  { code: "MI", mod: "{d}_global",     r: "VN",  zone: 2 },
    RU:  { code: "RU", mod: "{d}_ru_global",  r: "RU",  zone: 2 },
    IN:  { code: "IN", mod: "{d}_in_global",  r: "IN",  zone: 3 },
    EEA: { code: "EU", mod: "{d}_eea_global", r: "EEA", zone: 2 },
    ID:  { code: "ID", mod: "{d}_id_global",  r: "ID",  zone: 2 },
    TR:  { code: "TR", mod: "{d}_tr_global",  r: "TR",  zone: 2 },
    TW:  { code: "TW", mod: "{d}_tw_global",  r: "TW",  zone: 2 }
};

const DEFAULT_SETTINGS = {
    device: "degas",
    model: "2406APNFAG",
    version: "OS3.0.310.0.WNEMIXM",   // bản ĐANG CÀI trên máy bạn
    android: "16",
    sdk: "36",
    language: "en_US",
    branch: "F",                      // F = ổn định, X = beta
    endpoint: "https://update.miui.com/updates/miotaV3.php",
    key: "miuiotavalided11",
    iv: "0102030405060708",
    userAgent: "MiTunes_UserAgent_v3.0",
    versionPrefix: "MIUI-",
    extraPayload: {},
    timeoutMs: 15000,
    regions: ["SG", "RU", "IN"],      // các vùng dò
    linkHosts: ["bigota.d.miui.com", "hugeota.d.miui.com"],
    dailyEnabled: true,
    checkHour: 8,
    checkMinute: 0
};

const ALL_HOSTS = [
    "bigota.d.miui.com",
    "hugeota.d.miui.com",
    "bn.d.miui.com",
    "cdnorg.d.miui.com"
];

const MANUAL_CACHE_MS = 60 * 1000;   // /ota gõ dồn trong 60s dùng lại kết quả
const RETRY_GAP_MS = 30 * 60 * 1000; // check hằng ngày lỗi thì thử lại sau 30 phút
const MAX_ATTEMPTS = 3;

// ---------------------------------------------------------------- state
let ctx = null;       // { db, saveDB, isAdmin, getDefaultThread }
let postFn = httpPostForm;
let running = false;
let cache = { at: 0, key: "", results: null };

function clone(x) {
    return JSON.parse(JSON.stringify(x));
}

function init(c) {
    ctx = c;
    state();
}

function state() {
    if (!ctx) throw new Error("xiaomi_ota chưa được init()");

    const db = ctx.db;

    if (!db.ota || typeof db.ota !== "object") db.ota = {};

    const o = db.ota;

    o.settings = Object.assign(clone(DEFAULT_SETTINGS), o.settings || {});

    if (!Array.isArray(o.settings.regions)) o.settings.regions = clone(DEFAULT_SETTINGS.regions);
    if (!Array.isArray(o.settings.linkHosts)) o.settings.linkHosts = clone(DEFAULT_SETTINGS.linkHosts);
    if (!o.settings.extraPayload || typeof o.settings.extraPayload !== "object") o.settings.extraPayload = {};
    if (!o.regionDb || typeof o.regionDb !== "object") o.regionDb = {};
    if (!o.lastSeen || typeof o.lastSeen !== "object") o.lastSeen = {};
    if (!Array.isArray(o.threads)) o.threads = [];
    if (!Array.isArray(o.history)) o.history = [];
    if (typeof o.lastCheckDate !== "string") o.lastCheckDate = "";
    if (!Number.isFinite(o.attempts)) o.attempts = 0;
    if (!Number.isFinite(o.lastTryAt)) o.lastTryAt = 0;

    return o;
}

function save() {
    if (ctx && typeof ctx.saveDB === "function") ctx.saveDB();
}

function regionDbOf(o) {
    return Object.assign(clone(DEFAULT_REGIONS), o.regionDb);
}

// ---------------------------------------------------------------- version
function isValidVersion(v) {
    return /^OS\d+(\.\d+){3}\.[A-Z]{7}$/.test(String(v || ""));
}

// OS3.0.310.0.WNEMIXM + "RU" -> OS3.0.310.0.WNERUXM
function swapRegionCode(version, code) {
    const idx = version.lastIndexOf(".");
    const head = version.slice(0, idx);
    const tail = version.slice(idx + 1);

    if (tail.length < 7) return version;

    return `${head}.${tail.slice(0, -4)}${code}${tail.slice(-2)}`;
}

function installedCode(version) {
    const tail = String(version).split(".").pop() || "";
    return tail.slice(-4, -2);
}

function versionNums(v) {
    return String(v || "")
        .replace(/^(MIUI-|OS|V)/i, "")
        .split(".")
        .filter(x => /^\d+$/.test(x))
        .map(Number);
}

function cmpVersion(a, b) {
    const x = versionNums(a);
    const y = versionNums(b);
    const n = Math.max(x.length, y.length);

    for (let i = 0; i < n; i++) {
        const d = (x[i] || 0) - (y[i] || 0);
        if (d !== 0) return d > 0 ? 1 : -1;
    }

    return 0;
}

// ---------------------------------------------------------------- crypto
function cipherAlgo(key) {
    const len = Buffer.byteLength(key, "utf8");
    if (len === 16) return "aes-128-cbc";
    if (len === 24) return "aes-192-cbc";
    if (len === 32) return "aes-256-cbc";
    throw new Error("Key phải dài 16, 24 hoặc 32 ký tự.");
}

function encryptPayload(obj, s) {
    const c = crypto.createCipheriv(
        cipherAlgo(s.key),
        Buffer.from(s.key, "utf8"),
        Buffer.from(s.iv, "utf8")
    );

    return Buffer.concat([
        c.update(JSON.stringify(obj), "utf8"),
        c.final()
    ]).toString("base64");
}

function decryptResponse(text, s) {
    const t = String(text || "").trim();

    // Có thể server trả JSON thường
    try {
        return JSON.parse(t);
    } catch (e) { /* tiếp tục thử giải mã */ }

    const raw = Buffer.from(t.replace(/-/g, "+").replace(/_/g, "/"), "base64");

    if (raw.length === 0 || raw.length % 16 !== 0) {
        throw new Error("Phản hồi không giải mã được (sai định dạng)");
    }

    try {
        const d = crypto.createDecipheriv(
            cipherAlgo(s.key),
            Buffer.from(s.key, "utf8"),
            Buffer.from(s.iv, "utf8")
        );

        const plain = Buffer.concat([d.update(raw), d.final()]).toString("utf8");

        return JSON.parse(plain);

    } catch (e) {
        throw new Error("Không giải mã được phản hồi (key/IV sai?)");
    }
}

// ---------------------------------------------------------------- HTTP
function httpPostForm(url, body, userAgent, timeoutMs) {
    return new Promise((resolve, reject) => {

        const u = new URL(url);
        const lib = u.protocol === "http:" ? http : https;

        const req = lib.request(
            {
                method: "POST",
                hostname: u.hostname,
                port: u.port || (u.protocol === "http:" ? 80 : 443),
                path: u.pathname + u.search,
                headers: {
                    "User-Agent": userAgent,
                    "Content-Type": "application/x-www-form-urlencoded",
                    "Content-Length": Buffer.byteLength(body)
                },
                timeout: timeoutMs
            },
            res => {
                let data = "";
                res.setEncoding("utf8");
                res.on("data", c => { data += c; });
                res.on("end", () => resolve({ status: res.statusCode, text: data }));
            }
        );

        req.on("timeout", () => req.destroy(new Error("quá thời gian chờ")));
        req.on("error", reject);
        req.write(body);
        req.end();
    });
}

// ---------------------------------------------------------------- truy vấn
const ROM_KEYS = ["LatestRom", "IncrementRom", "MiuiRom", "CrossRom", "CurrentRom"];
const PROBE_TIMEOUT_MS = 8000;
const PROBE_PARALLEL = 6;
const PROBE_UA = "Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Mobile Safari/537.36";

// Gọn lại changelog server trả về: { "Mục": { txt: ["dòng", ...] } } → văn bản ngắn
function flattenChangelog(cl, max) {

    max = max || 1500;

    if (!cl) return "";

    const lines = v => (Array.isArray(v) ? v : [v]).filter(x => typeof x === "string" && x.trim());
    const out = [];

    if (typeof cl === "string") {
        out.push(cl.trim());
    } else if (Array.isArray(cl)) {
        lines(cl).forEach(t => out.push(`• ${t.trim()}`));
    } else if (typeof cl === "object") {
        for (const [title, v] of Object.entries(cl)) {
            const l = lines(v && typeof v === "object" && !Array.isArray(v) ? v.txt : v);

            if (!l.length) continue;

            out.push(`▸ ${title}`);
            l.forEach(t => out.push(`• ${t.trim()}`));
        }
    }

    let text = out.join("\n");

    if (text.length > max) {
        text = text.slice(0, max).replace(/\s+\S*$/, "") + "\n…(cắt bớt)";
    }

    return text;
}

function romInfo(rom) {

    if (!rom || typeof rom !== "object" || !rom.filename) return null;

    const filename = String(rom.filename);
    const fm = filename.match(/(OS[\d.]+\.[A-Z]+|V[\d.]+\.[A-Z]+)/);

    let version = rom.version || rom.name;

    if (!version) version = fm ? fm[1] : "?";

    version = String(version);

    // Thư mục trên CDN thường là bản build KHÔNG có tiền tố "MIUI-"
    const folders = [];
    const addFolder = f => {
        f = String(f || "").trim().replace(/^\/+|\/+$/g, "");
        if (f && !/\s/.test(f) && !folders.includes(f)) folders.push(f);
    };

    addFolder(version.replace(/^MIUI-/i, ""));
    if (fm) addFolder(fm[1]);
    addFolder(rom.version);
    addFolder(rom.name);

    const direct = [rom.url, rom.link, rom.download, rom.path].find(
        x => typeof x === "string" && /^https?:\/\//i.test(x)
    ) || "";

    const logText = rom.changelog ? JSON.stringify(rom.changelog) : "";
    const pm = logText.match(/security patch to ([A-Za-z]+ \d{4})/i);

    return {
        version,
        folder: folders[0] || version,
        folders,
        direct,
        filename,
        size: rom.filesize ? String(rom.filesize) : "",
        md5: rom.md5 ? String(rom.md5) : "",
        patch: pm ? pm[1] : "",
        changelog: flattenChangelog(rom.changelog)
    };
}

async function queryRegion(s, region, rdb) {

    const rp = rdb[region];

    if (!rp) {
        return { region, error: "vùng không tồn tại" };
    }

    // Bản gửi lên: (1) bản đặt riêng cho vùng, (2) với vùng KHÁC loại ROM của máy:
    // bản đã thấy lần trước (chắc chắn có thật), (3) đoán bằng cách đổi đuôi vùng.
    let version = rp.ver;

    if (!version) {
        const seen = state().lastSeen[region];
        const isMain = rp.code === installedCode(s.version);

        version = (!isMain && seen) ? seen : swapRegionCode(s.version, rp.code);
    }

    const mod = String(rp.mod).replace("{d}", s.device);
    const guid = crypto.randomBytes(16).toString("hex");

    // Android/SDK suy ra từ chữ đầu của đuôi build (U=14, V=15, W=16, X=17...),
    // vì bản gửi lên có thể khác Android của máy bạn (vd EEA đã lên Android 17).
    // Không suy ra được thì dùng cài đặt.
    const letter = (String(version).split(".").pop() || "")[0] || "";
    const droid = /^[U-Z]$/.test(letter) ? letter.charCodeAt(0) - 85 + 14 : 0;
    const android = droid ? String(droid) : String(s.android);
    const sdk = droid ? String(droid + 20) : String(s.sdk);

    const payload = {
        a: "0", b: s.branch, c: android, cts: "0",
        d: mod, f: "1", g: guid,
        i: crypto.createHash("md5").update(guid).digest("hex"),
        id: "", isR: "0", l: s.language, n: "",
        ov: version, p: s.device, pn: mod, r: rp.r,
        sn: "0x" + crypto.randomBytes(8).toString("hex"),
        unlock: "0",
        v: s.versionPrefix + version,
        bv: "", sdk,
        options: { zone: rp.zone, hashId: "", ab: "0" }
    };

    Object.assign(payload, s.extraPayload || {});

    // Thông tin để /ota debug cho biết đã gửi gì, server trả gì
    const dbg = {
        sent: { ov: payload.ov, d: payload.d, r: payload.r, c: payload.c, sdk: payload.sdk, zone: rp.zone },
        status: 0, bytes: 0, keys: [], snippet: ""
    };

    const redact = t => String(t).replace(/([?&](?:t|s)=)[0-9A-Za-z]+/g, "$1…");

    try {

        const body = new URLSearchParams({
            q: encryptPayload(payload, s),
            t: "",
            s: "1"
        }).toString();

        const { status, text } = await postFn(s.endpoint, body, s.userAgent, s.timeoutMs);

        dbg.status = status;
        dbg.bytes = String(text || "").length;
        dbg.snippet = redact(String(text || "").slice(0, 300));

        if (status >= 400) {
            return { region, error: `HTTP ${status}`, debug: dbg };
        }

        const data = decryptResponse(text, s);

        dbg.keys = Object.keys(data || {});
        dbg.snippet = redact(JSON.stringify(data)).slice(0, 700);

        // Gom mọi gói ROM server trả về (không trùng tên file)
        const roms = [];

        for (const k of ROM_KEYS) {
            const info = romInfo(data[k]);

            if (info && !roms.some(x => x.info.filename === info.filename)) {
                roms.push({ key: k, info });
            }
        }

        const latest = roms.length ? roms[0].info : null;

        const mirrors = Array.isArray(data.MirrorList)
            ? data.MirrorList.filter(x => typeof x === "string")
            : [];

        return { region, mod, queryVersion: version, latest, roms, mirrors, debug: dbg };

    } catch (e) {
        return { region, error: e.message, debug: dbg };
    }
}

// ---------------------------------------------------------------- quét link
// GET 1 byte (Range) để biết link có sống không mà không tải cả file.
function probeUrl(url, timeoutMs, depth) {

    depth = depth || 0;

    return new Promise(resolve => {

        let done = false;
        const finish = r => { if (!done) { done = true; resolve(r); } };

        let u;

        try {
            u = new URL(url);
        } catch (e) {
            return finish({ url, status: 0, ok: false, error: "URL sai" });
        }

        const lib = u.protocol === "http:" ? http : https;

        const req = lib.request(
            {
                method: "GET",
                hostname: u.hostname,
                port: u.port || (u.protocol === "http:" ? 80 : 443),
                path: u.pathname + u.search,
                headers: { "User-Agent": PROBE_UA, "Range": "bytes=0-0", "Accept": "*/*" },
                timeout: timeoutMs
            },
            res => {

                const st = res.statusCode;
                const loc = res.headers.location;
                const type = String(res.headers["content-type"] || "");
                const range = String(res.headers["content-range"] || "");
                const len = Number(res.headers["content-length"] || 0);

                res.destroy();

                if ([301, 302, 303, 307, 308].includes(st) && loc && depth < 3) {

                    let next;

                    try {
                        next = new URL(loc, url).toString();
                    } catch (e) {
                        return finish({ url, status: st, ok: false, error: "redirect sai" });
                    }

                    return probeUrl(next, timeoutMs, depth + 1)
                        .then(r => finish(Object.assign({}, r, { url })));
                }

                const total = (range.match(/\/(\d+)$/) || [])[1] || (st === 200 ? len : 0);

                finish({
                    url,
                    status: st,
                    // trang lỗi HTML trả 200 thì không tính
                    ok: (st === 200 || st === 206) && !/text\/html/i.test(type),
                    size: Number(total) || 0
                });
            }
        );

        req.on("timeout", () => req.destroy(new Error("quá thời gian chờ")));
        req.on("error", e => finish({ url, status: 0, ok: false, error: e.message }));
        req.end();
    });
}

async function probeMany(urls) {

    const list = [...new Set(urls)];
    const out = new Array(list.length);
    let i = 0;

    async function worker() {
        while (i < list.length) {
            const k = i++;
            out[k] = await probeUrl(list[k], PROBE_TIMEOUT_MS);
        }
    }

    await Promise.all(
        Array.from({ length: Math.min(PROBE_PARALLEL, list.length) }, worker)
    );

    return out;
}

function fmtBytes(n) {
    if (!n) return "";
    if (n >= 1073741824) return (n / 1073741824).toFixed(2) + " GB";
    if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
    return Math.round(n / 1024) + " KB";
}

function summarizeProbe(checked) {

    const count = {};

    for (const c of checked) {
        const k = c.ok ? "OK" : (c.status || c.error || "lỗi");
        count[k] = (count[k] || 0) + 1;
    }

    return Object.entries(count).map(([k, v]) => `${k} ×${v}`).join(", ") || "không có link để thử";
}

// Tìm link sống cho 1 vùng: gói đầy đủ trước, gói incremental sau
async function findWorkingLinks(res, hosts) {

    const hostList = [];

    for (const h of hosts.concat(res.mirrors || [])) {
        const n = String(h || "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
        if (n && !hostList.includes(n)) hostList.push(n);
    }

    let roms = (res.roms || []).slice();

    // Bỏ "CurrentRom" nếu nó là bản cũ hơn; giữ lại nếu cùng bản với bản mới nhất
    // (lúc đó link không token của nó có thể là link sống duy nhất).
    if (roms.length > 1) {
        const lv = roms[0].info.version;
        roms = roms.filter(x => x.key !== "CurrentRom" || x.info.version === lv);
    }

    roms.sort((a, b) => (a.key === "IncrementRom") - (b.key === "IncrementRom"));

    const all = [];

    for (const rom of roms) {

        const urls = [];

        if (rom.info.direct) urls.push(rom.info.direct);

        for (const h of hostList) {
            for (const f of rom.info.folders) {
                urls.push(`https://${h}/${f}/${rom.info.filename}`);
            }
        }

        const checked = await probeMany(urls);

        all.push(...checked);

        const good = checked.filter(c => c.ok);

        if (good.length) return { rom, good, checked: all };
    }

    return { rom: null, good: [], checked: all };
}

async function queryAll(s, regions, rdb) {

    const results = [];

    for (const r of regions) {
        results.push(await queryRegion(s, r, rdb));
        // nghỉ chút giữa các vùng cho nhẹ server
        await new Promise(res => setTimeout(res, 300));
    }

    return results;
}

// ---------------------------------------------------------------- phán đoán
// Trạng thái của 1 vùng so với "bản đã biết" (lastSeen), hoặc so với bản
// đang cài nếu là vùng cùng loại ROM với máy.
function judge(o, res, rdb) {

    const s = o.settings;
    const rp = rdb[res.region];

    let base = o.lastSeen[res.region];

    if (!base && rp && rp.code === installedCode(s.version)) {
        base = s.version;
    }

    if (!base) return { kind: "first" };

    if (res.latest.version === base) return { kind: "same", base };

    const c = cmpVersion(res.latest.version, base);

    if (c > 0) return { kind: "new", base };

    return { kind: "changed", base };
}

function vnNow() {

    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Ho_Chi_Minh",
        year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hour12: false
    }).formatToParts(new Date());

    const g = t => parts.find(p => p.type === t).value;

    let h = Number(g("hour"));
    if (h === 24) h = 0;

    return {
        date: `${g("year")}-${g("month")}-${g("day")}`,
        display: `${g("day")}/${g("month")}/${g("year")}`,
        h,
        m: Number(g("minute"))
    };
}

// ---------------------------------------------------------------- báo cáo
function describeRom(l) {
    const extra = [l.size, l.patch ? `vá ${l.patch}` : ""].filter(Boolean).join(", ");
    return extra ? ` (${extra})` : "";
}

function buildReport(o, results, rdb, title, hint) {

    const s = o.settings;
    const lines = [];
    const noRom = [];
    let hasNew = false;

    for (const r of results) {

        if (r.error) {
            lines.push(`${r.region}: ⚠️ lỗi (${r.error})`);
            continue;
        }

        if (!r.latest) {
            noRom.push(r.region);
            continue;
        }

        const st = judge(o, r, rdb);
        const l = r.latest;

        if (st.kind === "new") {
            hasNew = true;
            lines.push(`${r.region}: 🆕 Có bản mới ${l.version}${describeRom(l)}\n   ↳ trước đó: ${st.base}`);
        } else if (st.kind === "same") {
            lines.push(`${r.region}: ✅ Vẫn bản cũ ${l.version}${describeRom(l)}`);
        } else if (st.kind === "first") {
            lines.push(`${r.region}: 📌 Ghi nhận bản ${l.version}${describeRom(l)}`);
        } else {
            lines.push(`${r.region}: 🔄 Bản đổi thành ${l.version}${describeRom(l)}\n   ↳ trước đó: ${st.base}`);
        }
    }

    if (noRom.length) {
        lines.push(`— Không có ROM: ${noRom.join(", ")}`);

        if (hint) {
            lines.push(`💡 Vùng trống có thể do sai bản gửi lên: /ota vung ver ${noRom[0]} <bản thật>`);
        }
    }

    return (
        `📱 XIAOMI OTA — ${s.device} · ${title}\n\n` +
        lines.join("\n") +
        (hasNew ? `\n\n📥 Gõ /linktairom để lấy link tải.` : "")
    );
}

// Lịch sử: mỗi khi thấy 1 bản MỚI KHÁC bản gần nhất của vùng đó thì ghi 1 dòng
function recordHistory(o, results) {

    const day = vnNow().date;
    let changed = false;

    for (const r of results) {

        if (r.error || !r.latest) continue;

        const last = [...o.history].reverse().find(h => h.r === r.region);

        if (last && last.v === r.latest.version) continue;

        o.history.push({ d: day, r: r.region, v: r.latest.version, p: r.latest.patch || "" });
        changed = true;
    }

    if (o.history.length > 60) o.history = o.history.slice(-60);

    if (changed) save();
}

function cmdHistory(o, args) {

    const region = String(args[0] || "").toUpperCase();
    const list = o.history.filter(h => !region || h.r === region).slice(-10).reverse();

    if (!list.length) {
        return "📜 Chưa có lịch sử. Gõ /ota để bot bắt đầu ghi nhận.";
    }

    return (
        `📜 LỊCH SỬ BẢN CẬP NHẬT${region ? " — " + region : ""}\n\n` +
        list.map(h => `${h.d.slice(8, 10)}/${h.d.slice(5, 7)}/${h.d.slice(0, 4)} · ${h.r} · ${h.v}${h.p ? ` (vá ${h.p})` : ""}`).join("\n") +
        `\n\n(Ngày là lúc bot thấy bản đó lần đầu, không phải ngày Xiaomi phát hành.)`
    );
}

async function cmdChangelog(o, args) {

    const s = o.settings;
    const rdb = regionDbOf(o);
    const wanted = String(args[0] || "").toUpperCase();

    if (wanted && !rdb[wanted]) {
        return `❌ Vùng không tồn tại: ${wanted}\nCó sẵn: ${Object.keys(rdb).join(", ")}`;
    }

    for (const r of (wanted ? [wanted] : s.regions)) {

        // dùng lại kết quả vừa dò (nếu còn mới) cho đỡ gọi server
        const fresh = cache.results && Date.now() - cache.at < MANUAL_CACHE_MS
            ? cache.results.find(x => x.region === r && x.latest)
            : null;

        const res = fresh || await queryRegion(s, r, rdb);

        if (res.error || !res.latest) continue;

        const l = res.latest;

        return l.changelog
            ? `📝 CHANGELOG ${r} — ${l.version}\n\n${l.changelog}`
            : `📝 ${r} — ${l.version}\nServer không trả nội dung cập nhật cho bản này.`;
    }

    return "❌ Không lấy được changelog (vùng không có ROM hoặc server lỗi).";
}

// Ghi nhận bản mới nhất đã thấy (chỉ gọi khi check hằng ngày)
function commitSeen(o, results) {
    for (const r of results) {
        if (!r.error && r.latest) {
            o.lastSeen[r.region] = r.latest.version;
        }
    }
}

// ---------------------------------------------------------------- kiểm tra hằng ngày
function notifyTargets(o) {

    if (o.threads.length) return o.threads.slice();

    const def = ctx.getDefaultThread ? ctx.getDefaultThread() : "";

    return def ? [String(def)] : [];
}

async function dailyCheck(api) {

    if (!ctx || running) return;

    const o = state();
    const s = o.settings;

    if (!s.dailyEnabled) return;

    const now = vnNow();

    if (o.lastCheckDate === now.date) return;

    // Chưa đến giờ (nếu bot tắt qua giờ check thì vẫn bù khi bật lại)
    if (now.h < s.checkHour || (now.h === s.checkHour && now.m < s.checkMinute)) return;

    if (Date.now() - o.lastTryAt < RETRY_GAP_MS) return;

    const targets = notifyTargets(o);

    if (!targets.length) return;

    running = true;

    try {

        o.lastTryAt = Date.now();

        const rdb = regionDbOf(o);
        const results = await queryAll(s, s.regions, rdb);

        const allFailed = results.length > 0 && results.every(r => r.error);

        if (allFailed) {

            o.attempts++;

            if (o.attempts >= MAX_ATTEMPTS) {
                o.lastCheckDate = now.date;
                o.attempts = 0;

                for (const t of targets) {
                    await api.sendMessage(
                        `📱 XIAOMI OTA — ${now.display}\n\n⚠️ Không check được hôm nay (${results[0].error}). Mai mình thử lại.`,
                        t
                    );
                }
            }

            save();
            return;
        }

        const report = buildReport(o, results, rdb, now.display);

        recordHistory(o, results);
        commitSeen(o, results);

        o.lastCheckDate = now.date;
        o.attempts = 0;
        save();

        for (const t of targets) {
            try {
                await api.sendMessage(report, t);
            } catch (e) {
                console.log("OTA gửi tin lỗi:", e.message);
            }
        }

    } finally {
        running = false;
    }
}

// ---------------------------------------------------------------- lệnh
function helpText() {
    return (
        `📱 XIAOMI OTA\n\n` +
        `/ota → kiểm tra bản mới\n` +
        `/ota changelog [vùng] → nội dung bản cập nhật\n` +
        `/ota lichsu [vùng] → các bản bot đã thấy\n` +
        `/linktairom [vùng] [het] → link tải ROM (chỉ hiện khi gõ lệnh này)\n\n` +
        `Admin:\n` +
        `/ota bat | tat → nhận/ngừng báo hằng ngày ở nhóm này\n` +
        `/ota tudong bat|tat → bật/tắt check hằng ngày\n` +
        `/ota gio 08:00 → giờ check\n` +
        `/ota vung → xem vùng đang dò\n` +
        `/ota vung dat SG RU IN → đặt danh sách vùng dò\n` +
        `/ota vung them <TÊN> <code> <mod> <r> <zone>\n` +
        `/ota vung ver <VÙNG> <bản thật> → đặt bản gửi lên riêng cho vùng\n` +
        `/ota vung xoa <TÊN>\n` +
        `/ota set <khoá> <giá trị> → sửa cài đặt\n` +
        `/ota capnhat → máy đã lên bản mới, lưu làm bản đang cài\n` +
        `/ota debug [vùng] → xem đã gửi gì và server trả gì (để tìm lỗi)\n` +
        `/ota cauhinh → xem cài đặt`
    );
}

const SET_KEYS = {
    device:     { key: "device" },
    model:      { key: "model" },
    version:    { key: "version", validate: v => isValidVersion(v) || "Sai định dạng, ví dụ OS3.0.310.0.WNEMIXM" },
    android:    { key: "android", validate: v => /^\d{1,2}$/.test(v) || "Android là số, ví dụ 16" },
    sdk:        { key: "sdk", validate: v => /^\d{2,3}$/.test(v) || "SDK là số, ví dụ 36" },
    language:   { key: "language" },
    branch:     { key: "branch", validate: v => /^[A-Za-z]$/.test(v) || "Branch 1 chữ cái: F (ổn định) hoặc X (beta)" },
    endpoint:   { key: "endpoint", validate: v => /^https?:\/\//.test(v) || "Endpoint phải bắt đầu bằng http(s)://" },
    key:        { key: "key", validate: v => [16, 24, 32].includes(Buffer.byteLength(v)) || "Key phải dài 16/24/32 ký tự" },
    iv:         { key: "iv", validate: v => Buffer.byteLength(v) === 16 || "IV phải dài 16 ký tự" },
    useragent:  { key: "userAgent" },
    prefix:     { key: "versionPrefix" },
    timeout:    { key: "timeoutMs", convert: v => Math.round(Number(v) * 1000), validate: v => (Number(v) >= 3 && Number(v) <= 60) || "Timeout 3-60 (giây)" },
    hosts:      { key: "linkHosts", convert: v => v.split(/[,\s]+/).filter(Boolean), validate: v => v.split(/[,\s]+/).filter(Boolean).length > 0 || "Cần ít nhất 1 host" },
    extra:      { key: "extraPayload", convert: v => JSON.parse(v), validate: v => { try { const j = JSON.parse(v); return (j && typeof j === "object" && !Array.isArray(j)) || "Extra phải là JSON object"; } catch (e) { return "Extra phải là JSON hợp lệ, ví dụ {}"; } } }
};

// đổi các khoá này nghĩa là đổi sang thiết bị khác → xoá bản "đã biết"
const RESET_SEEN_KEYS = new Set(["device", "model", "branch", "android", "endpoint"]);

function settingsText(o) {
    const s = o.settings;
    const rdb = regionDbOf(o);

    return (
        `⚙️ CÀI ĐẶT OTA\n\n` +
        `device: ${s.device} (${s.model})\n` +
        `version: ${s.version}\n` +
        `android: ${s.android} · sdk: ${s.sdk} · branch: ${s.branch}\n` +
        `language: ${s.language}\n` +
        `vùng dò: ${s.regions.join(", ") || "(trống)"}\n` +
        `check hằng ngày: ${s.dailyEnabled ? "BẬT" : "TẮT"} lúc ${String(s.checkHour).padStart(2, "0")}:${String(s.checkMinute).padStart(2, "0")}\n` +
        `báo ở: ${o.threads.length ? o.threads.length + " nhóm" : "nhóm mặc định"}\n` +
        `hosts link: ${s.linkHosts.join(", ")}\n` +
        `timeout: ${Math.round(s.timeoutMs / 1000)}s\n` +
        `extra: ${JSON.stringify(s.extraPayload)}\n\n` +
        `Vùng có sẵn: ${Object.keys(rdb).join(", ")}`
    );
}

function setCommand(o, args) {

    const name = (args[0] || "").toLowerCase();
    const def = SET_KEYS[name];

    if (!def || args.length < 2) {
        return (
            `❌ Dùng: /ota set <khoá> <giá trị>\n\n` +
            `Khoá: ${Object.keys(SET_KEYS).join(", ")}`
        );
    }

    const raw = args.slice(1).join(" ").trim();

    if (def.validate) {
        const ok = def.validate(raw);
        if (ok !== true) return `❌ ${ok}`;
    }

    o.settings[def.key] = def.convert ? def.convert(raw) : raw;

    if (RESET_SEEN_KEYS.has(def.key)) {
        o.lastSeen = {};
    }

    cache = { at: 0, key: "", results: null };
    save();

    return `✅ Đã đặt ${name} = ${raw}`;
}

function regionCommand(o, args) {

    const rdb = regionDbOf(o);
    const s = o.settings;
    const sub = (args[0] || "").toLowerCase();

    if (!sub || sub === "list") {
        return (
            `🌏 VÙNG DÒ\n\n` +
            `Đang dò: ${s.regions.join(", ") || "(trống)"}\n\n` +
            Object.entries(rdb).map(
                ([k, v]) => `${k}: code=${v.code} mod=${v.mod} r=${v.r} zone=${v.zone}${v.ver ? " ver=" + v.ver : ""}`
            ).join("\n")
        );
    }

    if (sub === "dat") {

        const list = args.slice(1)
            .flatMap(x => x.split(/[,;\s]+/))
            .map(x => x.toUpperCase())
            .filter(Boolean);

        if (!list.length) return "❌ Dùng: /ota vung dat SG RU IN";

        const bad = list.filter(x => !rdb[x]);

        if (bad.length) {
            return `❌ Vùng không tồn tại: ${bad.join(", ")}\nCó sẵn: ${Object.keys(rdb).join(", ")}`;
        }

        s.regions = [...new Set(list)];
        cache = { at: 0, key: "", results: null };
        save();

        return `✅ Đã đặt vùng dò: ${s.regions.join(", ")}`;
    }

    if (sub === "them") {

        const [name, code, mod, r, zone, ver] = args.slice(1);

        if (!name || !code || !mod || !r || !/^\d+$/.test(String(zone))) {
            return (
                `❌ Dùng: /ota vung them <TÊN> <code> <mod> <r> <zone>\n` +
                `Ví dụ: /ota vung them JP MI {d}_global JP 2 [bản gửi lên]`
            );
        }

        if (ver && !isValidVersion(ver)) {
            return "❌ Bản gửi lên sai định dạng, ví dụ OS3.0.304.0.WNEEUXM";
        }

        if (!/^[A-Z]{2}$/i.test(code)) return "❌ code gồm 2 chữ cái (vd MI, RU, IN).";

        o.regionDb[name.toUpperCase()] = {
            code: code.toUpperCase(),
            mod,
            r,
            zone: Number(zone)
        };

        if (ver) o.regionDb[name.toUpperCase()].ver = ver;

        save();

        return `✅ Đã lưu vùng ${name.toUpperCase()}. Thêm vào danh sách dò bằng /ota vung dat ...`;
    }

    if (sub === "ver") {

        const name = (args[1] || "").toUpperCase();
        const v = args[2] || "";

        if (!name || !rdb[name] || !v) {
            return (
                `❌ Dùng: /ota vung ver <VÙNG> <bản thật>\n` +
                `Ví dụ: /ota vung ver EEA OS3.0.304.0.WNEEUXM\n` +
                `Xoá: /ota vung ver EEA xoa`
            );
        }

        if (v.toLowerCase() === "xoa") {

            if (o.regionDb[name]) delete o.regionDb[name].ver;

            cache = { at: 0, key: "", results: null };
            save();

            return `✅ Đã xoá bản riêng của ${name} (quay về tự đoán).`;
        }

        if (!isValidVersion(v)) return "❌ Bản sai định dạng, ví dụ OS3.0.304.0.WNEEUXM";

        o.regionDb[name] = Object.assign({}, rdb[name], { ver: v });

        cache = { at: 0, key: "", results: null };
        save();

        return `✅ Vùng ${name} sẽ gửi bản ${v} khi dò.`;
    }

    if (sub === "xoa") {

        const name = (args[1] || "").toUpperCase();

        if (!name) return "❌ Dùng: /ota vung xoa <TÊN>";

        const before = s.regions.length;

        s.regions = s.regions.filter(x => x !== name);
        delete o.regionDb[name];
        delete o.lastSeen[name];

        save();

        return before !== s.regions.length || !DEFAULT_REGIONS[name]
            ? `✅ Đã gỡ ${name} khỏi danh sách dò.`
            : `ℹ️ ${name} không nằm trong danh sách dò.`;
    }

    return "❌ Dùng: /ota vung | vung dat ... | vung them ... | vung ver <VÙNG> <bản> | vung xoa <TÊN>";
}

async function cmdCheck(o) {

    const s = o.settings;
    const rdb = regionDbOf(o);
    const now = vnNow();

    if (!s.regions.length) {
        return "❌ Chưa có vùng nào để dò. Dùng: /ota vung dat SG RU IN";
    }

    const key = s.regions.join(",") + "|" + s.version + "|" + s.device;

    let results;

    if (cache.results && cache.key === key && Date.now() - cache.at < MANUAL_CACHE_MS) {
        results = cache.results;
    } else {
        results = await queryAll(s, s.regions, rdb);
        cache = results.some(r => r.error) ? { at: 0, key: "", results: null } : { at: Date.now(), key, results };
    }

    recordHistory(o, results);

    return buildReport(o, results, rdb, now.display, true);
}

async function cmdDebug(o, args) {

    const s = o.settings;
    const rdb = regionDbOf(o);
    const region = String(args[0] || s.regions[0] || "").toUpperCase();

    if (!rdb[region]) {
        return `❌ Dùng: /ota debug <vùng>\nCó sẵn: ${Object.keys(rdb).join(", ")}`;
    }

    const res = await queryRegion(s, region, rdb);
    const d = res.debug;
    const lines = [`🔧 DEBUG ${region}`];

    if (d) {
        lines.push(`gửi: ov=${d.sent.ov} d=${d.sent.d} r=${d.sent.r} c=${d.sent.c} sdk=${d.sent.sdk} zone=${d.sent.zone}`);
        lines.push(`HTTP ${d.status || "?"} · ${d.bytes} ký tự`);
        lines.push(`khoá trả về: ${d.keys.length ? d.keys.join(", ") : "(rỗng)"}`);
    }

    if (res.error) {
        lines.push(`⚠️ lỗi: ${res.error}`);
    } else if (res.roms && res.roms.length) {
        lines.push(res.roms.map(x => `${x.key}: ${x.info.version}`).join("\n"));
    } else {
        lines.push("không có gói ROM nào trong phản hồi");
    }

    if (d && d.snippet) lines.push(`nội dung (cắt): ${d.snippet}`);

    return lines.join("\n");
}

async function cmdLink(o, args) {

    const s = o.settings;
    const rdb = regionDbOf(o);

    let allHosts = false;
    const wanted = [];

    for (const a of args) {
        const t = a.toLowerCase();

        if (t === "het" || t === "hết" || t === "all") {
            allHosts = true;
        } else {
            wanted.push(a.toUpperCase());
        }
    }

    const bad = wanted.filter(x => !rdb[x]);

    if (bad.length) {
        return `❌ Vùng không tồn tại: ${bad.join(", ")}\nCó sẵn: ${Object.keys(rdb).join(", ")}`;
    }

    const regions = wanted.length ? wanted : s.regions;

    // host ưu tiên theo cài đặt, rồi tới các host còn lại
    const hosts = s.linkHosts.concat(ALL_HOSTS);

    const blocks = [];
    const errors = [];
    const empty = [];
    const dead = [];

    // Link luôn lấy MỚI lúc gõ lệnh (link có token, hết hạn sau một lúc)
    for (const r of regions) {

        const res = await queryRegion(s, r, rdb);

        if (res.error) {
            errors.push(`${r}: ${res.error}`);
            continue;
        }

        if (!res.latest) {
            empty.push(r);
            continue;
        }

        const found = await findWorkingLinks(res, hosts);

        if (!found.good.length) {
            dead.push(`${r} ${res.latest.version}: ${summarizeProbe(found.checked)}`);
            continue;
        }

        const l = found.rom.info;
        const isInc = found.rom.key === "IncrementRom";
        const shown = allHosts ? found.good : found.good.slice(0, 3);

        blocks.push(
            `📥 ${r} — ${l.version}${describeRom(l)}${isInc ? "\n⚠️ Đây là gói cập nhật từng phần (incremental), chỉ dùng được khi máy đang đúng bản gốc của nó." : ""}\n` +
            (l.md5 ? `🔐 md5: ${l.md5}\n` : "") +
            shown.map(c => `✅ ${c.url}${c.size ? ` (${fmtBytes(c.size)})` : ""}`).join("\n")
        );

        // Không chỉ định vùng: lấy vùng đầu tiên có link sống cho ngắn
        if (!wanted.length) break;
    }

    const notes =
        (dead.length ? `\n\n🚫 Đã quét nhưng link chết (không 200):\n${dead.join("\n")}` : "") +
        (empty.length ? `\n\nKhông có ROM ở: ${empty.join(", ")}` : "") +
        (errors.length ? `\n\n⚠️ ${errors.join("; ")}` : "");

    if (!blocks.length) {
        return (
            `❌ Không có link nào truy cập được (HTTP 200).` +
            notes +
            `\n\nThử: /linktairom <vùng> (vd /linktairom ru), hoặc /ota set hosts ... để thêm host khác.`
        ).trim();
    }

    return (
        `🔎 Chỉ hiện link đã quét và truy cập được (200).\n\n` +
        blocks.join("\n\n") +
        notes +
        `\n\n⏳ Link có thể hết hạn sau một lúc — cần thì gõ lại /linktairom.`
    );
}

// Điểm vào chính cho bot.js
async function handleCommand(api, event, user, command, args) {

    const o = state();
    const senderID = event.senderID || "unknown";
    const admin = ctx.isAdmin(senderID, user);

    if (command === "linktairom" || command === "linkrom") {
        try { Promise.resolve(api.sendMessage("🔎 Đang quét link, chờ chút...", event.threadID)).catch(() => {}); } catch (e) { /* bỏ qua */ }
        return cmdLink(o, args);
    }

    // command === "ota" | "otacheck"
    const sub = (args[0] || "").toLowerCase();

    if (!sub || sub === "check") {
        return cmdCheck(o);
    }

    if (sub === "help") {
        return helpText();
    }

    const adminOnly = [
        "bat", "tat", "tudong", "gio", "vung", "set", "capnhat", "cauhinh", "debug"
    ];

    if (adminOnly.includes(sub) && !admin) {
        return "❌ Chỉ ADMIN mới dùng được lệnh này.";
    }

    switch (sub) {

        case "bat": {
            const t = String(event.threadID);

            if (!o.threads.includes(t)) o.threads.push(t);

            save();

            return "✅ Nhóm này sẽ nhận báo cập nhật Xiaomi mỗi ngày.";
        }

        case "tat": {
            const t = String(event.threadID);

            o.threads = o.threads.filter(x => x !== t);

            save();

            return "✅ Đã ngừng báo cập nhật hằng ngày ở nhóm này.";
        }

        case "tudong": {
            const v = (args[1] || "").toLowerCase();

            if (v !== "bat" && v !== "tat") return "❌ Dùng: /ota tudong bat|tat";

            o.settings.dailyEnabled = v === "bat";
            save();

            return `✅ Check hằng ngày: ${o.settings.dailyEnabled ? "BẬT" : "TẮT"}`;
        }

        case "gio": {
            const m = String(args[1] || "").match(/^([01]?\d|2[0-3]):([0-5]\d)$/);

            if (!m) return "❌ Dùng: /ota gio 08:00";

            o.settings.checkHour = Number(m[1]);
            o.settings.checkMinute = Number(m[2]);
            save();

            return `✅ Sẽ check lúc ${String(o.settings.checkHour).padStart(2, "0")}:${String(o.settings.checkMinute).padStart(2, "0")} mỗi ngày.`;
        }

        case "vung":
            return regionCommand(o, args.slice(1));

        case "set":
            return setCommand(o, args.slice(1));

        case "capnhat": {
            const rdb = regionDbOf(o);
            const code = installedCode(o.settings.version);

            const region = o.settings.regions.find(
                r => rdb[r] && rdb[r].code === code && o.lastSeen[r]
            );

            if (!region) {
                return "❌ Chưa có bản nào được ghi nhận cho vùng cùng loại ROM với máy. Dùng /ota set version <bản> để đặt tay.";
            }

            const v = o.lastSeen[region];
            const old = o.settings.version;

            o.settings.version = v;
            cache = { at: 0, key: "", results: null };
            save();

            return `✅ Đã lưu bản đang cài: ${old} ➜ ${v}`;
        }

        case "cauhinh":
            return settingsText(o);

        case "debug":
            return cmdDebug(o, args.slice(1));

        case "lichsu":
            return cmdHistory(o, args.slice(1));

        case "changelog":
            return cmdChangelog(o, args.slice(1));

        default:
            return helpText();
    }
}

module.exports = {
    init,
    dailyCheck,
    handleCommand,
    helpText,
    // để test
    _internal: {
        encryptPayload, decryptResponse, swapRegionCode, cmpVersion,
        isValidVersion, romInfo, judge, queryRegion, buildReport, probeUrl, findWorkingLinks,
        setPost: fn => { postFn = fn; },
        resetCache: () => { cache = { at: 0, key: "", results: null }; }
    }
};
// UPDATE TESST 1.0.3 - 2026-12-13
