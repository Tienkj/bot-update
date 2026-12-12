"use strict";
/**
 * auto_update.js — Tự cập nhật bot (kiểu cập nhật app).
 *
 *  - Mỗi ngày hỏi 1 file manifest.json (đặt trên GitHub chẳng hạn) xem có bản mới không.
 *  - Có thì tải file về, kiểm tra, thay vào, rồi khởi động lại bot (nếu chạy qua supervisor.js).
 *  - Hai kênh: stable (ổn định) và beta (thử nghiệm).
 *
 * AN TOÀN (vì bot có thể chạy lệnh shell, code tải về = quyền điều khiển máy bạn):
 *  - manifest phải được KÝ SỐ (Ed25519) bằng khóa riêng của bạn; bot chỉ giữ khóa công khai.
 *    Kho GitHub bị chiếm cũng không đẩy được code lạ vào bot.
 *  - Chỉ tải qua https, mỗi file phải khớp sha256 trong manifest, và qua kiểm tra cú pháp.
 *  - Chỉ cho ghi file *.js trong thư mục bot (không đụng users.json, appstate.json...).
 *  - Luôn sao lưu bản cũ; bản mới mà bot không khởi động nổi thì supervisor tự khôi phục.
 *  - Mặc định TẮT; chỉ Owner mới dùng được /update.
 */

const fs = require("fs");
const path = require("path");
const https = require("https");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const RESTART_CODE = 42;            // supervisor.js hiểu mã này là "khởi động lại"
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 256 * 1024;
const NAME_RE = /^[A-Za-z0-9_.-]+\.js$/;
const DENY = new Set(["supervisor.js", "update_tool.js"]);
const KEEP_BACKUPS = 3;
const RETRY_GAP_MS = 30 * 60 * 1000;
const MAX_ATTEMPTS = 3;

const DEFAULTS = {
    url: "",            // https://raw.githubusercontent.com/USER/REPO/main/manifest.json
    publicKey: "",      // khóa công khai (base64) do update_tool.js keygen in ra
    channel: "stable",  // stable | beta
    mode: "off",        // off | notify (chỉ báo) | auto (tự cài + khởi động lại)
    checkHour: 4,
    checkMinute: 0
};

let ctx = null;         // { db, saveDB, isOwner, getDefaultThread }
let busy = false;
let fetchFn = httpsGet;

// ---------------------------------------------------------------- state
function init(c) {
    ctx = c;
    state();
}

function state() {
    if (!ctx) throw new Error("auto_update chưa được init()");

    const db = ctx.db;

    if (!db.autoUpdate || typeof db.autoUpdate !== "object") db.autoUpdate = {};

    const u = db.autoUpdate;

    u.settings = Object.assign({}, DEFAULTS, u.settings || {});

    if (typeof u.installed !== "string") u.installed = "0.0.0";
    if (typeof u.lastCheckDate !== "string") u.lastCheckDate = "";
    if (typeof u.lastResult !== "string") u.lastResult = "";
    if (typeof u.badVersion !== "string") u.badVersion = "";
    if (typeof u.notified !== "string") u.notified = "";
    if (!Number.isFinite(u.lastTryAt)) u.lastTryAt = 0;
    if (!Number.isFinite(u.attempts)) u.attempts = 0;
    if (u.announce === undefined) u.announce = null;

    return u;
}

function save() {
    if (ctx && typeof ctx.saveDB === "function") ctx.saveDB();
}

const baseDir = () => process.cwd();
const updDir = () => path.join(baseDir(), ".update");
const pendingFile = () => path.join(updDir(), "pending.json");
const failedFile = () => path.join(updDir(), "failed.json");

function readJson(f) {
    try {
        return JSON.parse(fs.readFileSync(f, "utf8"));
    } catch (e) {
        return null;
    }
}

// ---------------------------------------------------------------- phiên bản
function parseVer(v) {
    const m = String(v).match(/^(\d+(?:\.\d+)*)(?:-beta\.?(\d+))?$/);

    if (!m) return null;

    return { n: m[1].split(".").map(Number), b: m[2] === undefined ? Infinity : Number(m[2]) };
}

// 1 nếu a > b, -1 nếu a < b, 0 nếu bằng. Bản beta thấp hơn bản chính thức cùng số.
function cmpVer(a, b) {
    const x = parseVer(a);
    const y = parseVer(b);

    if (!x || !y) return 0;

    const len = Math.max(x.n.length, y.n.length);

    for (let i = 0; i < len; i++) {
        const d = (x.n[i] || 0) - (y.n[i] || 0);
        if (d) return d > 0 ? 1 : -1;
    }

    if (x.b === y.b) return 0;

    return x.b > y.b ? 1 : -1;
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
        display: `${g("day")}/${g("month")}`,
        h,
        m: Number(g("minute"))
    };
}

// ---------------------------------------------------------------- tải về
function httpsGet(url, maxBytes, redirects) {

    redirects = redirects || 0;

    return new Promise((resolve, reject) => {

        let u;

        try {
            u = new URL(url);
        } catch (e) {
            return reject(new Error("URL sai"));
        }

        if (u.protocol !== "https:") {
            return reject(new Error("Chỉ chấp nhận https"));
        }

        const req = https.get(
            u,
            { headers: { "User-Agent": "bot-updater/1", "Accept": "*/*" }, timeout: 20000 },
            res => {

                if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {

                    res.resume();

                    if (redirects >= 3) return reject(new Error("quá nhiều redirect"));

                    return httpsGet(new URL(res.headers.location, u).toString(), maxBytes, redirects + 1)
                        .then(resolve, reject);
                }

                if (res.statusCode !== 200) {
                    res.resume();
                    return reject(new Error(`HTTP ${res.statusCode}`));
                }

                const chunks = [];
                let size = 0;

                res.on("data", c => {
                    size += c.length;

                    if (size > maxBytes) {
                        req.destroy(new Error("file quá lớn"));
                        return;
                    }

                    chunks.push(c);
                });

                res.on("end", () => resolve(Buffer.concat(chunks)));
                res.on("error", reject);
            }
        );

        req.on("timeout", () => req.destroy(new Error("quá thời gian chờ")));
        req.on("error", reject);
    });
}

const sha256 = buf => crypto.createHash("sha256").update(buf).digest("hex");

function localHash(name) {
    try {
        return sha256(fs.readFileSync(path.join(baseDir(), name)));
    } catch (e) {
        return "";
    }
}

// ---------------------------------------------------------------- manifest + chữ ký
function verifyEnvelope(env, publicKeyB64) {

    if (!env || typeof env.payload !== "string" || typeof env.sig !== "string") {
        throw new Error("Manifest sai định dạng");
    }

    let key;

    try {
        key = crypto.createPublicKey({ key: Buffer.from(publicKeyB64, "base64"), format: "der", type: "spki" });
    } catch (e) {
        throw new Error("Public key không hợp lệ");
    }

    const ok = crypto.verify(null, Buffer.from(env.payload, "utf8"), key, Buffer.from(env.sig, "base64"));

    if (!ok) throw new Error("Chữ ký manifest KHÔNG hợp lệ — không cập nhật");

    return JSON.parse(env.payload);
}

function validateRelease(rel) {

    if (!rel || typeof rel.version !== "string" || !parseVer(rel.version)) {
        throw new Error("Phiên bản trong manifest sai định dạng");
    }

    const files = rel.files && typeof rel.files === "object" ? rel.files : {};
    const names = Object.keys(files);

    if (!names.length) throw new Error("Manifest không có file nào");

    for (const n of names) {

        if (!NAME_RE.test(n) || DENY.has(n)) {
            throw new Error(`Tên file không được phép: ${n}`);
        }

        const f = files[n];

        if (!f || !/^[0-9a-f]{64}$/i.test(String(f.sha256 || ""))) {
            throw new Error(`sha256 sai ở ${n}`);
        }

        if (typeof f.url !== "string" || !/^https:\/\//i.test(f.url)) {
            throw new Error(`URL không phải https ở ${n}`);
        }
    }

    return rel;
}

async function fetchRelease(u) {

    const s = u.settings;

    if (!s.url) throw new Error("Chưa đặt URL manifest (/update set url ...)");
    if (!s.publicKey) throw new Error("Chưa đặt public key (/update set key ...)");

    const raw = await fetchFn(s.url, MAX_MANIFEST_BYTES);

    let env;

    try {
        env = JSON.parse(raw.toString("utf8"));
    } catch (e) {
        throw new Error("Manifest không phải JSON");
    }

    const manifest = verifyEnvelope(env, s.publicKey);
    const rel = manifest.channels && manifest.channels[s.channel];

    if (!rel) throw new Error(`Kênh "${s.channel}" không có trong manifest`);

    return validateRelease(rel);
}

function plan(u, rel) {
    return {
        cmp: cmpVer(rel.version, u.installed),
        changed: Object.keys(rel.files).filter(n => localHash(n) !== rel.files[n].sha256.toLowerCase())
    };
}

// ---------------------------------------------------------------- cài đặt
function restoreFiles(dir, info) {

    for (const n of info.files || []) {

        const dst = path.join(baseDir(), n);

        if ((info.created || []).includes(n)) {
            fs.rmSync(dst, { force: true });
        } else if (fs.existsSync(path.join(dir, n))) {
            fs.copyFileSync(path.join(dir, n), dst);
        }
    }
}

function pruneBackups() {

    const root = path.join(updDir(), "backup");

    if (!fs.existsSync(root)) return;

    const dirs = fs.readdirSync(root).sort();

    while (dirs.length > KEEP_BACKUPS) {
        fs.rmSync(path.join(root, dirs.shift()), { recursive: true, force: true });
    }
}

async function applyRelease(u, rel, force) {

    const p = plan(u, rel);

    if (p.cmp < 0 && !force) {
        throw new Error(`Bản ${rel.version} thấp hơn bản đang cài ${u.installed} (dùng /update apply force nếu thật sự muốn hạ cấp)`);
    }

    // File giống hệt bản đang có → chỉ ghi nhận phiên bản, không cần khởi động lại
    if (!p.changed.length) {
        u.installed = rel.version;
        save();
        return { restart: false, changed: [] };
    }

    const stage = path.join(updDir(), "staging");

    fs.rmSync(stage, { recursive: true, force: true });
    fs.mkdirSync(stage, { recursive: true });

    try {

        // 1) tải + kiểm tra TẤT CẢ trước khi đụng vào file đang chạy
        for (const n of p.changed) {

            const f = rel.files[n];
            const buf = await fetchFn(f.url, MAX_FILE_BYTES);

            if (sha256(buf) !== f.sha256.toLowerCase()) {
                throw new Error(`${n}: sha256 không khớp (GitHub có thể chưa kịp cập nhật bộ nhớ đệm — thử lại sau vài phút)`);
            }

            const tmp = path.join(stage, n);

            fs.writeFileSync(tmp, buf);

            try {
                execFileSync(process.execPath, ["--check", tmp], { stdio: "pipe" });
            } catch (e) {
                throw new Error(`${n}: lỗi cú pháp, đã huỷ cập nhật`);
            }
        }

        // 2) sao lưu bản cũ
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        const bdir = path.join(updDir(), "backup", `${stamp}_v${u.installed}`);
        const created = [];

        fs.mkdirSync(bdir, { recursive: true });

        for (const n of p.changed) {
            const cur = path.join(baseDir(), n);

            if (fs.existsSync(cur)) fs.copyFileSync(cur, path.join(bdir, n));
            else created.push(n);
        }

        fs.writeFileSync(
            path.join(bdir, "meta.json"),
            JSON.stringify({ from: u.installed, to: rel.version, files: p.changed, created, at: Date.now() })
        );

        // 3) thay file (ghi tạm rồi đổi tên cho an toàn); lỗi giữa chừng thì trả lại hết
        const done = [];

        try {
            for (const n of p.changed) {
                const dst = path.join(baseDir(), n);
                const tmp = `${dst}.new-${process.pid}`;

                fs.copyFileSync(path.join(stage, n), tmp);
                fs.renameSync(tmp, dst);
                done.push(n);
            }
        } catch (e) {
            restoreFiles(bdir, { files: done, created });
            throw new Error(`Ghi file lỗi, đã khôi phục: ${e.message}`);
        }

        // 4) ghi dấu "đang chờ xác nhận khỏe" cho supervisor
        fs.writeFileSync(pendingFile(), JSON.stringify({
            from: u.installed, to: rel.version, backupDir: bdir,
            files: p.changed, created, at: Date.now()
        }));

        const from = u.installed;

        u.installed = rel.version;
        u.badVersion = "";
        u.announce = { from, to: rel.version, notes: String(rel.notes || "").slice(0, 400) };
        save();

        pruneBackups();

        return { restart: true, changed: p.changed };

    } finally {
        fs.rmSync(stage, { recursive: true, force: true });
    }
}

// Trả true nếu có supervisor sẽ khởi động lại; false thì phải tự khởi động lại.
function requestRestart() {

    if (process.env.BOT_SUPERVISED === "1") {
        setTimeout(() => process.exit(RESTART_CODE), 3000);
        return true;
    }

    // Không có supervisor → không ai canh bản mới, bỏ dấu chờ để khỏi khôi phục nhầm về sau
    fs.rmSync(pendingFile(), { force: true });
    return false;
}

function rollbackLast(u) {

    const root = path.join(updDir(), "backup");
    const dirs = fs.existsSync(root) ? fs.readdirSync(root).sort() : [];
    const last = dirs.pop();

    if (!last) throw new Error("Không có bản sao lưu nào để khôi phục");

    const dir = path.join(root, last);
    const meta = readJson(path.join(dir, "meta.json"));

    if (!meta) throw new Error("Bản sao lưu thiếu meta.json");

    restoreFiles(dir, meta);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(pendingFile(), { force: true });

    u.installed = meta.from;
    u.badVersion = meta.to;
    u.announce = null;
    save();

    return meta;
}

// ---------------------------------------------------------------- tự động (mỗi 30s gọi 1 lần)
function notifyThread() {
    return ctx.getDefaultThread ? String(ctx.getDefaultThread() || "") : "";
}

async function send(api, text) {

    const t = notifyThread();

    if (!t) return;

    try {
        await api.sendMessage(text, t);
    } catch (e) {
        console.log("Update: gửi tin lỗi:", e.message);
    }
}

async function announceState(api, u) {

    const failed = readJson(failedFile());

    if (failed) {

        fs.rmSync(failedFile(), { force: true });

        u.installed = failed.from;
        u.badVersion = failed.to;
        u.announce = null;
        save();

        await send(api,
            `⚠️ Bản ${failed.to} không khởi động được nên bot đã TỰ KHÔI PHỤC về ${failed.from}.\n` +
            `Bot sẽ bỏ qua bản ${failed.to} cho tới khi có bản mới hơn.`
        );

        return;
    }

    if (u.announce) {

        const a = u.announce;

        u.announce = null;
        save();

        await send(api, `✅ Bot đã cập nhật ${a.from} ➜ ${a.to}${a.notes ? `\n📝 ${a.notes}` : ""}`);
    }
}

async function dailyCheck(api, u) {

    const s = u.settings;

    if (s.mode === "off" || !s.url || !s.publicKey) return;

    const now = vnNow();

    if (u.lastCheckDate === now.date) return;
    if (now.h < s.checkHour || (now.h === s.checkHour && now.m < s.checkMinute)) return;
    if (Date.now() - u.lastTryAt < RETRY_GAP_MS) return;

    u.lastTryAt = Date.now();

    let rel;

    try {
        rel = await fetchRelease(u);
    } catch (e) {

        u.attempts++;
        u.lastResult = `${now.display}: lỗi — ${e.message}`;

        if (u.attempts >= MAX_ATTEMPTS) {
            u.lastCheckDate = now.date;
            u.attempts = 0;
        }

        save();
        return;
    }

    u.lastCheckDate = now.date;
    u.attempts = 0;

    const p = plan(u, rel);
    const isNew = p.cmp > 0 && rel.version !== u.badVersion;

    if (!isNew) {
        u.lastResult = `${now.display}: đang ở bản mới nhất (${u.installed})`;
        save();
        return;
    }

    if (s.mode === "notify") {

        u.lastResult = `${now.display}: có bản ${rel.version}`;
        save();

        if (u.notified !== rel.version) {
            u.notified = rel.version;
            save();
            await send(api,
                `🆕 Có bản bot mới ${rel.version} (đang ${u.installed}, kênh ${s.channel})` +
                `${rel.notes ? `\n📝 ${String(rel.notes).slice(0, 300)}` : ""}\nOwner gõ /update apply để cài.`
            );
        }

        return;
    }

    // mode auto
    await send(api, `⬇️ Tìm thấy bản ${rel.version}, đang tải và cài...`);

    try {

        const r = await applyRelease(u, rel, false);

        u.lastResult = `${now.display}: đã cài ${rel.version}`;
        save();

        if (r.restart) {
            if (requestRestart()) {
                await send(api, `🔄 Đã cài ${rel.version}, bot khởi động lại trong ít giây...`);
            } else {
                await send(api, `✅ Đã cài ${rel.version} nhưng bot chưa chạy qua supervisor.js nên cần khởi động lại thủ công.`);
            }
        }

    } catch (e) {
        u.lastResult = `${now.display}: cài lỗi — ${e.message}`;
        save();
        await send(api, `❌ Cập nhật ${rel.version} thất bại: ${e.message}\nBot vẫn chạy bản cũ ${u.installed}.`);
    }
}

async function tick(api) {

    if (!ctx || busy) return;

    const u = state();

    busy = true;

    try {
        await announceState(api, u);
        await dailyCheck(api, u);
    } finally {
        busy = false;
    }
}

// ---------------------------------------------------------------- lệnh /update
function helpText() {
    return (
        `🔄 CẬP NHẬT BOT (chỉ Owner)\n\n` +
        `/update → trạng thái\n` +
        `/update check → kiểm tra bản mới ngay\n` +
        `/update apply [force] → tải + cài + khởi động lại\n` +
        `/update rollback → quay về bản cũ gần nhất\n` +
        `/update mode off|notify|auto → tắt / chỉ báo / tự cài mỗi ngày\n` +
        `/update kenh stable|beta → chọn kênh\n` +
        `/update set url <link manifest.json>\n` +
        `/update set key <khóa công khai>\n` +
        `/update set gio 04:00 → giờ check hằng ngày`
    );
}

function statusText(u) {

    const s = u.settings;

    return (
        `🔄 CẬP NHẬT BOT\n\n` +
        `đang cài: ${u.installed}\n` +
        `kênh: ${s.channel} · chế độ: ${s.mode} (check lúc ${String(s.checkHour).padStart(2, "0")}:${String(s.checkMinute).padStart(2, "0")})\n` +
        `manifest: ${s.url ? "đã đặt" : "CHƯA đặt"} · khóa: ${s.publicKey ? "đã đặt" : "CHƯA đặt"}\n` +
        `tự khởi động lại: ${process.env.BOT_SUPERVISED === "1" ? "có (supervisor)" : "KHÔNG (chạy bằng supervisor.js để bật)"}\n` +
        `lần check gần nhất: ${u.lastResult || "chưa có"}` +
        (u.badVersion ? `\nbỏ qua bản lỗi: ${u.badVersion}` : "")
    );
}

async function handleCommand(api, event, user, args) {

    if (!ctx.isOwner(event.senderID || "unknown")) {
        return "❌ Chỉ Owner (chủ bot) mới dùng được /update.";
    }

    const u = state();
    const s = u.settings;
    const sub = String(args[0] || "").toLowerCase();

    if (busy && (sub === "apply" || sub === "check" || sub === "rollback")) {
        return "⏳ Bot đang xử lý cập nhật, thử lại sau ít giây.";
    }

    switch (sub) {

        case "":
        case "status":
            return statusText(u);

        case "help":
            return helpText();

        case "check": {

            let rel;

            try {
                rel = await fetchRelease(u);
            } catch (e) {
                return `❌ ${e.message}`;
            }

            const p = plan(u, rel);
            const isNew = p.cmp > 0 && rel.version !== u.badVersion;

            u.lastResult = `${vnNow().display}: ${isNew ? "có bản " + rel.version : "đang ở bản mới nhất (" + u.installed + ")"}`;
            save();

            return isNew
                ? `🆕 Có bản ${rel.version} (đang ${u.installed}, kênh ${s.channel})\n` +
                  `File đổi: ${p.changed.join(", ") || "(không, chỉ đổi số phiên bản)"}\n` +
                  `${rel.notes ? `📝 ${String(rel.notes).slice(0, 300)}\n` : ""}Gõ /update apply để cài.`
                : `✅ Đang ở bản mới nhất.\nĐang cài: ${u.installed} · kênh ${s.channel} hiện là ${rel.version}`;
        }

        case "apply": {

            const force = String(args[1] || "").toLowerCase() === "force";

            busy = true;

            try {

                const rel = await fetchRelease(u);
                const p = plan(u, rel);

                if (p.cmp === 0 && !force) {
                    return `✅ Đã ở bản ${u.installed}, không có gì để cài. (Dùng /update apply force để cài lại.)`;
                }

                if (rel.version === u.badVersion && !force) {
                    return `⚠️ Bản ${rel.version} từng bị lỗi khi khởi động. Dùng /update apply force nếu vẫn muốn thử.`;
                }

                const r = await applyRelease(u, rel, force);

                u.lastResult = `${vnNow().display}: đã cài ${rel.version}`;
                save();

                if (!r.restart) {
                    return `✅ File đã giống bản ${rel.version}, chỉ ghi nhận phiên bản. Không cần khởi động lại.`;
                }

                return requestRestart()
                    ? `✅ Đã cài ${rel.version} (${r.changed.join(", ")}).\n🔄 Bot khởi động lại trong ít giây...`
                    : `✅ Đã cài ${rel.version} (${r.changed.join(", ")}).\n⚠️ Bot chưa chạy qua supervisor.js nên hãy khởi động lại thủ công.`;

            } catch (e) {
                return `❌ ${e.message}\nBot vẫn chạy bản cũ ${u.installed}.`;
            } finally {
                busy = false;
            }
        }

        case "rollback": {

            try {
                const meta = rollbackLast(u);

                return requestRestart()
                    ? `↩️ Đã khôi phục ${meta.to} ➜ ${meta.from}. Bot khởi động lại trong ít giây...`
                    : `↩️ Đã khôi phục ${meta.to} ➜ ${meta.from}. Hãy khởi động lại bot thủ công.`;

            } catch (e) {
                return `❌ ${e.message}`;
            }
        }

        case "mode": {

            const v = String(args[1] || "").toLowerCase();

            if (!["off", "notify", "auto"].includes(v)) return "❌ Dùng: /update mode off|notify|auto";

            if (v !== "off" && (!s.url || !s.publicKey)) {
                return "❌ Hãy đặt url và key trước (/update set url ..., /update set key ...).";
            }

            s.mode = v;
            save();

            return `✅ Chế độ: ${v}${v === "auto" ? " (tự tải, cài và khởi động lại khi có bản mới)" : ""}`;
        }

        case "kenh":
        case "channel": {

            const v = String(args[1] || "").toLowerCase();

            if (!["stable", "beta"].includes(v)) return "❌ Dùng: /update kenh stable|beta";

            s.channel = v;
            u.notified = "";
            save();

            return `✅ Đã chọn kênh ${v}.`;
        }

        case "set": {

            const key = String(args[1] || "").toLowerCase();
            const val = args.slice(2).join(" ").trim();

            if (key === "url") {

                if (!/^https:\/\//i.test(val)) return "❌ URL phải bắt đầu bằng https://";

                s.url = val;
                save();

                return "✅ Đã lưu URL manifest.";
            }

            if (key === "key") {

                try {
                    crypto.createPublicKey({ key: Buffer.from(val, "base64"), format: "der", type: "spki" });
                } catch (e) {
                    return "❌ Khóa công khai không hợp lệ (dán đúng chuỗi do update_tool.js keygen in ra).";
                }

                s.publicKey = val;
                save();

                return "✅ Đã lưu khóa công khai.";
            }

            if (key === "gio") {

                const m = val.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);

                if (!m) return "❌ Dùng: /update set gio 04:00";

                s.checkHour = Number(m[1]);
                s.checkMinute = Number(m[2]);
                save();

                return `✅ Sẽ check lúc ${String(s.checkHour).padStart(2, "0")}:${String(s.checkMinute).padStart(2, "0")} mỗi ngày.`;
            }

            return "❌ Dùng: /update set url|key|gio <giá trị>";
        }

        default:
            return helpText();
    }
}

module.exports = {
    init,
    tick,
    handleCommand,
    helpText,
    RESTART_CODE,
    _internal: {
        cmpVer, verifyEnvelope, validateRelease, plan, applyRelease, rollbackLast, fetchRelease,
        setFetch: fn => { fetchFn = fn; },
        state
    }
};