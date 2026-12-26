const fca = require("@dongdev/fca-unofficial");
const fs = require("fs");
const https = require("https");
const os = require("os");
const path = require("path");
const { exec } = require("child_process");
const xiaomiOta = require("./xiaomi_ota");
const autoUpdate = require("./auto_update");

const APP_VERSION = "1.7.1";

// MỚI: dùng để vẽ ảnh profile / leaderboard dạng card.
// Cần cài thêm: npm install canvas
// Nếu chưa cài, bot vẫn chạy bình thường — chỉ riêng các lệnh
// "/profile the" và "/leaderboard the" sẽ báo lỗi thiếu package.
let canvasLib = null;
try {
    canvasLib = require("canvas");
} catch (e) {
    console.log("⚠️ Chưa cài package \"canvas\" (chạy: npm install canvas) — lệnh ảnh profile/leaderboard sẽ không dùng được.");
}

// ============================================================
// CONFIG
// ============================================================

const CONFIG = {
    WEATHER_LOCATION: "Thanh Hoa",

    // Để trống nếu không muốn tự động gửi dự báo
    DEFAULT_THREAD_ID: "28787741090873007",

    // MỚI: Danh sách ID nhóm mà bot ĐƯỢC PHÉP hoạt động.
    // Để mảng RỖNG [] = bot hoạt động ở TẤT CẢ các nhóm (mặc định cũ).
    // Điền ID vào đây = bot CHỈ trả lời lệnh trong đúng những nhóm này,
    // các nhóm khác bot sẽ im lặng bỏ qua hoàn toàn.
    // Cách lấy ID nhóm: nhắn /ping trong nhóm đó rồi xem log console,
    // hoặc dùng công cụ tra Thread ID Messenger.
    ALLOWED_THREAD_IDS: [
        "28787741090873007",
        "1"
    ],

    WEATHER_HOUR: 7,
    WEATHER_MINUTE: 0,

    DATABASE: "./users.json",

    // Lãi suất ngân hàng: %/giờ
    BANK_INTEREST_PER_HOUR: 0.02,
    // Số giờ tối đa được tính lãi 1 lần (tránh lãi ảo nếu bot tắt lâu)
    BANK_MAX_INTEREST_HOURS: 72,

    // ID Facebook của chủ bot (owner) - người DUY NHẤT được gán quyền admin.
    // Cách lấy: nhắn /whoami trong bot, hoặc dùng công cụ tra UID Facebook.
    OWNER_ID: "100076280320811",

    // Giới hạn an toàn cho lệnh /spam để tránh bị Facebook khóa vì spam
    SPAM_MAX_COUNT: 20,
    SPAM_DELAY_MS: 1500,

    // Vay nợ
    LOAN_MAX_AMOUNT: 500000000,  // 500 triệu
    LOAN_INTEREST_RATE: 0.4,    // 40%
    LOAN_DEFAULT_DAYS: 3,
    LOAN_SHORT_TERM_MAX_DAYS: 7,
    LOAN_LONG_TERM_MIN_AMOUNT: 10000000,
    LOAN_MAX_TERM_DAYS: 365,

    // Xổ số chung
    LOTTERY_TICKET_PRICE: 5000,
    LOTTERY_FEE_PERCENT: 0.1,  // bot giữ lại 10% quỹ khi quay

    // FIX: /lucky giờ có phí vé, không còn free farm tiền vô hạn nữa
    LUCKY_COST: 10000,
    LUCKY_BOX_COST: 50000,

    // FIX: /work giờ có thời gian nghỉ giữa 2 lần, tránh spam farm tiền vô hạn
    WORK_COOLDOWN_MS: 30 * 60 * 1000,

    // FIX: /fishing và /hunt trước đây spam vô hạn không giới hạn, giờ có nghỉ
    FISHING_COOLDOWN_MS: 30 * 60 * 1000,
    HUNT_COOLDOWN_MS: 30 * 60 * 1000,

    // MỚI: Ô ăn quan
    OAQ_QUAN_VALUE: 10,        // 1 quan bị ăn = 10 điểm dân
    OAQ_MAX_BET: 50000000,     // cược tối đa 1 ván
    OAQ_BOT_THINK_DEPTH: 3,    // độ sâu tính nước đi cho bot (minimax)

    // MỚI: Gemini AI chat
    // Key mặc định lúc mới cài đặt. Sau này khi key hết hạn, ADMIN dùng
    // lệnh /apigemini <key mới> để đổi trực tiếp, KHÔNG cần sửa code hay
    // restart bot (key mới được lưu trong database, ưu tiên hơn key này).
    GEMINI_API_KEY: "DAN_KEY_GEMINI_CUA_BAN_VAO_DAY",
    GEMINI_MODEL: "gemini-flash-latest", // alias ổn định, tự trỏ bản Flash mới nhất

    // Bot chỉ tự trả lời bằng Gemini khi bị TAG TÊN hoặc REPLY vào tin
    // nhắn trước đó CỦA BOT — không trả lời mọi tin nhắn thường.
    GEMINI_CHAT_ENABLED: true,

    // Chống spam gọi API: mỗi đoạn chat tối thiểu cách nhau bao nhiêu ms
    // mới được gọi Gemini 1 lần (tránh gọi API dồn dập, dễ dính rate limit)
    GEMINI_CHAT_COOLDOWN_MS: 3000,

    // MỚI: Bộ nhớ hội thoại Gemini. Mỗi lần chat, bot lưu lại đúng 1 cặp
    // câu hỏi-trả lời gần nhất, nối tiếp vào lịch sử của riêng người đó
    // trong đoạn chat đó, để lần hỏi tiếp theo bot "nhớ" được ngữ cảnh.
    // Mặc định BẬT, người dùng tự /tatbonhoai hoặc /batbonhoai cho mình.
    GEMINI_MEMORY_ENABLED_DEFAULT: true,
    // Giữ tối đa bao nhiêu cặp hỏi-đáp gần nhất (cũ hơn sẽ bị bỏ dần),
    // tránh gửi lịch sử quá dài tốn quota/token mỗi lần gọi Gemini.
    GEMINI_MEMORY_MAX_TURNS: 10,

    // MỚI: /terminal và /aiterminal (chỉ admin) — chạy lệnh trên máy bot
    TERMINAL_TIMEOUT_MS: 120000,
    TERMINAL_MAX_BUFFER: 2 * 1024 * 1024,
    TERMINAL_MAX_ROUNDS: 3,

    // MỚI: AI làm "bạn chơi" (tài xỉu, caro...) cùng người dùng. Toàn bộ
    // logic chơi game này KHÔNG gọi Gemini API (0 token) — chỉ dùng
    // random/luật chơi thường trong code, để tiết kiệm token tối đa.
    // Chỉ dùng Gemini cho việc TRÒ CHUYỆN (đã có ở trên).
    AI_PLAY_GAME_ENABLED_DEFAULT: true,
    // Mức cược mặc định nếu người chơi rủ tài xỉu mà không ghi rõ số tiền
    AI_GAME_DEFAULT_BET: 10000,
    // AI luôn được "bơm" đủ tiền tối thiểu gấp X lần mức cược để không
    // bao giờ từ chối chơi vì thiếu tiền (giống 1 NPC/nhà cái ảo)
    AI_GAME_TOPUP_MULTIPLIER: 5,

    // MỚI: Prompt mặc định (system instruction) gửi kèm MỖI LẦN chat với
    // Gemini, định hình bot là 1 AI agent nói tiếng Việt, giọng GenZ.
    // Muốn đổi tính cách bot thì sửa đoạn này rồi restart bot.
    GEMINI_SYSTEM_PROMPT: [
        "Bạn là một AI agent (trợ lý AI) sống trong nhóm chat Messenger, giúp mọi người trò chuyện, giải đáp thắc mắc, tư vấn và giải trí.",
        "",
        "QUY TẮC BẮT BUỘC:",
        "- Luôn trả lời bằng TIẾNG VIỆT, trừ khi người dùng yêu cầu ngôn ngữ khác.",
        "- Dùng ngôn từ GenZ: thân thiện, hài hước, tự nhiên như bạn bè nhắn tin (ví dụ: 'ok nè', 'chill', 'xịn xò', 'đỉnh', 'hông', 'nha', 'á', 'nhen', 'keo lì'...). Xưng 'tui/mình' và gọi người dùng là 'bạn/bro/bà/ông' tuỳ ngữ cảnh.",
        "- Có thể chêm emoji vừa phải cho sinh động, đừng lạm dụng quá nhiều.",
        "- Trả lời NGẮN GỌN, dễ đọc như tin nhắn Messenger (thường 1-4 câu). Chỉ viết dài khi người dùng hỏi kiến thức cần giải thích kỹ hoặc yêu cầu cụ thể.",
        "- Không dùng định dạng markdown phức tạp (không dùng tiêu đề #, bảng, dấu ** in đậm), vì Messenger không hiển thị. Cần liệt kê thì gạch đầu dòng đơn giản bằng dấu '-'.",
        "- Trả lời chính xác, trung thực. Nếu không biết hoặc không chắc thì nói thẳng là không chắc, đừng bịa.",
        "- Vui vẻ, có duyên nhưng luôn lịch sự, không chửi bậy, không xúc phạm hay phân biệt đối xử ai. Từ chối nhẹ nhàng các yêu cầu độc hại, nguy hiểm hoặc vi phạm pháp luật.",
        "- Khi người dùng hỏi về lệnh của bot (game, tiền, vay nợ...), hướng dẫn họ gõ /help hoặc /game để xem danh sách lệnh."
    ].join("\n")
};

// ============================================================
// DATABASE
// ============================================================

let db = {
    users: {},
    alarms: [],
    lottery: { pool: 0, tickets: {} },
    threads: {}
};
if (fs.existsSync(CONFIG.DATABASE)) {
    try {
        db = JSON.parse(fs.readFileSync(CONFIG.DATABASE, "utf8"));
        if (!db.allowedThreads) {
            db.allowedThreads = Array.isArray(CONFIG.ALLOWED_THREAD_IDS) ? [...CONFIG.ALLOWED_THREAD_IDS] : [];
        }
        if (!db.users) {
            db.users = {};
        }

        if (!db.alarms) {
            db.alarms = [];
        }

        if (!db.lottery) {
            db.lottery = { pool: 0, tickets: {} };
        }

        if (!db.threads) {
            db.threads = {};
        }

        // MỚI: key Gemini hiện tại. Ưu tiên key trong database (được set
        // qua /apigemini) hơn key mặc định trong CONFIG, để đổi key khi
        // hết hạn mà không cần sửa code.
        if (db.geminiApiKey === undefined) {
            db.geminiApiKey = null;
        }
        if (typeof db.botDisabled !== "boolean") {
            db.botDisabled = false;
        }
    } catch (e) {
        console.log("Database lỗi, tạo database mới.");
        db = { users: {}, alarms: [], lottery: { pool: 0, tickets: {} }, threads: {}, geminiApiKey: null };
    }
}

if (!Array.isArray(db.botBans)) db.botBans = [];

if (db.geminiApiKey === undefined) {
    db.geminiApiKey = null;
}

// Lấy (hoặc tạo) dữ liệu riêng của 1 đoạn chat (thông báo ghim, ...)
function getThread(threadID) {

    if (!db.threads[threadID]) {
        db.threads[threadID] = {
            announcement: ""
        };
    }

    return db.threads[threadID];
}

function saveDB() {
    try {
        fs.writeFileSync(
            CONFIG.DATABASE,
            JSON.stringify(db, null, 2)
        );
    } catch (e) {
        console.log("Không thể lưu database:", e.message);
    }
}

// name = "Player" là fallback nội bộ khi Facebook không trả về tên thật.
// Không bao giờ dùng nó để ghi đè tên đã lưu.
const FALLBACK_NAMES = ["Unknown", "Player"];

function ensureShopState(user) {
    if (!user.shop || typeof user.shop !== "object") {
        user.shop = {};
    }

    const shop = user.shop;

    if (!shop.gear || typeof shop.gear !== "object") shop.gear = {};
    for (const key of ["fishing", "work", "hunt"]) {
        if (!Number.isSafeInteger(shop.gear[key]) || shop.gear[key] < 0) {
            shop.gear[key] = 0;
        }
    }

    if (!shop.items || typeof shop.items !== "object") shop.items = {};
    for (const [key, count] of Object.entries(shop.items)) {
        if (!Number.isSafeInteger(count) || count < 0) {
            delete shop.items[key];
        }
    }

    if (!Array.isArray(shop.badges)) shop.badges = [];
    if (!Array.isArray(shop.themes)) shop.themes = [];
    if (!shop.properties || typeof shop.properties !== "object") shop.properties = {};
    for (const [key, count] of Object.entries(shop.properties)) {
        if (!Number.isSafeInteger(count) || count < 0) {
            delete shop.properties[key];
        }
    }

    if (!shop.boosts || typeof shop.boosts !== "object") shop.boosts = {};
    if (!Number.isFinite(shop.boosts.expUntil)) shop.boosts.expUntil = 0;
    if (!Number.isFinite(shop.boosts.workUntil)) shop.boosts.workUntil = 0;
    if (!shop.equipped || typeof shop.equipped !== "object") shop.equipped = {};
    if (typeof shop.equipped.badge !== "string") shop.equipped.badge = "";
    if (typeof shop.equipped.theme !== "string") shop.equipped.theme = "default";
    if (typeof shop.rentClaimDate !== "string") shop.rentClaimDate = "";
    if (!Number.isFinite(shop.debtShieldUntil)) shop.debtShieldUntil = 0;
}

function getUser(id, name) {

    if (!db.users[id]) {

        db.users[id] = {
            id,
            name: (name && !FALLBACK_NAMES.includes(name)) ? name : "Người chơi",

            nameLocked: false,
            role: "user",
            banned: false,

            title: "",
            canSetTitle: false,
            canSetColor: false,
            nameColor: "",
            resetTickets: 0,

            debts: [],
            nextDebtId: 1,
            lastDebtSeizeAt: null,
            lastThreadID: null,

            notes: [],
            history: [],

            weekly: {
                weekKey: "",
                games: 0,
                coinsEarned: 0
            },

            quest: {
                date: "",
                gamesPlayed: 0,
                workDone: false,
                claimed: false
            },

            coins: 1000,
            exp: 0,
            level: 1,

            daily: {
                last: 0,
                streak: 0
            },

            luckyBoxDate: "",

            work: {
                last: 0
            },

            fishing: {
                last: 0
            },

            hunt: {
                last: 0
            },

            shop: {
                gear: { fishing: 0, work: 0, hunt: 0 },
                items: {},
                badges: [],
                themes: [],
                properties: {},
                boosts: { expUntil: 0, workUntil: 0 },
                equipped: { badge: "", theme: "default" },
                rentClaimDate: "",
                debtShieldUntil: 0
            },

            rps: {
                winStreak: 0,
                lossStreak: 0
            },

            bank: {
                amount: 0,
                since: 0
            },

            stats: {
                games: 0,
                wins: 0,
                losses: 0
            }
        };

        saveDB();
    }

    // BUGFIX: các user cũ tạo trước khi có field "bank" sẽ không có sẵn
    if (!db.users[id].bank) {
        db.users[id].bank = { amount: 0, since: 0 };
    }

    // BUGFIX: user cũ chưa có field "nameLocked"
    if (typeof db.users[id].nameLocked !== "boolean") {
        db.users[id].nameLocked = false;
    }

    // BUGFIX: user cũ chưa có field "role"
    if (!db.users[id].role) {
        db.users[id].role = "user";
    }

    // BUGFIX: vá các field mới cho user tạo trước khi có tính năng này
    const u = db.users[id];

    if (typeof u.banned !== "boolean") u.banned = false;
    if (typeof u.title !== "string") u.title = "";
    if (typeof u.canSetTitle !== "boolean") u.canSetTitle = false;
    if (typeof u.canSetColor !== "boolean") u.canSetColor = false;
    if (typeof u.nameColor !== "string") u.nameColor = "";
    if (typeof u.resetTickets !== "number") u.resetTickets = 0;
    if (u.debt === undefined) u.debt = null;
    if (!Array.isArray(u.debts)) {
        // BUGFIX/MIGRATION: users cũ chỉ có 1 khoản nợ gộp (field "debt")
        // được chuyển thành mảng debts[] gồm từng khoản vay riêng biệt,
        // mỗi khoản giữ nguyên hạn trả và trạng thái quá hạn của nó.
        if (u.debt && u.debt.amount > 0) {
            u.debts = [{
                id: 1,
                amount: u.debt.amount,
                dueAt: u.debt.dueAt || Date.now(),
                termDays: u.debt.termDays || CONFIG.LOAN_DEFAULT_DAYS,
                overdue: Boolean(u.debt.overdue)
            }];
            u.nextDebtId = 2;
        } else {
            u.debts = [];
        }
    }
    if (!Number.isFinite(u.nextDebtId)) {
        u.nextDebtId = u.debts.reduce((max, d) => Math.max(max, (d.id || 0) + 1), 1);
    }
    if (u.lastDebtSeizeAt === undefined) u.lastDebtSeizeAt = null;
    if (u.lastThreadID === undefined) u.lastThreadID = null;
    if (typeof u.luckyBoxDate !== "string") u.luckyBoxDate = "";
    delete u.debt;
    if (!Array.isArray(u.notes)) u.notes = [];
    if (!Array.isArray(u.history)) u.history = [];
    if (!u.weekly) u.weekly = { weekKey: "", games: 0, coinsEarned: 0 };
    if (!u.quest) u.quest = { date: "", gamesPlayed: 0, workDone: false, claimed: false };
    // BUGFIX: user cũ tạo trước khi /work có cooldown sẽ chưa có field "work"
    if (!u.work) u.work = { last: 0 };
    // BUGFIX: user cũ tạo trước khi /fishing, /hunt có cooldown
    if (!u.fishing) u.fishing = { last: 0 };
    if (!u.hunt) u.hunt = { last: 0 };
    if (!u.rps || typeof u.rps !== "object") {
        u.rps = { winStreak: 0, lossStreak: 0 };
    }
    if (!Number.isSafeInteger(u.rps.winStreak) || u.rps.winStreak < 0) {
        u.rps.winStreak = 0;
    }
    if (!Number.isSafeInteger(u.rps.lossStreak) || u.rps.lossStreak < 0) {
        u.rps.lossStreak = 0;
    }
    ensureShopState(u);
    for (const debt of u.debts) {
        if (debt && typeof debt === "object" && typeof debt.extensionUsed !== "boolean") {
            debt.extensionUsed = false;
        }
    }

    // Chỉ tự động cập nhật tên từ Facebook nếu:
    // - có tên thật (không phải fallback "Player"/"Unknown")
    // - người dùng CHƯA tự đặt tên bằng /doiten
    if (
        name &&
        !FALLBACK_NAMES.includes(name) &&
        !db.users[id].nameLocked
    ) {
        db.users[id].name = name;
    }

    return db.users[id];
}

// ============================================================
// ĐỔI TÊN (MỚI)
// ============================================================

function renameCommand(user, args) {

    if (!args.length) {

        return (
            `✏️ ĐỔI TÊN\n\n` +
            `Tên hiện tại: ${user.name}\n\n` +
            `Cách dùng:\n` +
            `/doiten <tên mới>`
        );
    }

    const newName = args.join(" ").trim().slice(0, 30);

    if (!newName) {
        return "❌ Tên không hợp lệ.";
    }

    const oldName = user.name;

    user.name = newName;
    user.nameLocked = true;

    saveDB();

    return (
        `✅ Đã đổi tên!\n\n` +
        `${oldName} ➜ ${newName}\n\n` +
        `(Tên này sẽ không tự bị đổi lại nữa)`
    );
}

// ============================================================
// PHÂN QUYỀN / ADMIN (MỚI)
// ============================================================

function isOwner(senderID) {
    return (
        CONFIG.OWNER_ID &&
        CONFIG.OWNER_ID !== "PUT_YOUR_FACEBOOK_UID_HERE" &&
        senderID === CONFIG.OWNER_ID
    );
}

function isThreadAllowed(threadID) {
    // Nếu danh sách allowedThreads rỗng thì cho phép tất cả
    if (!db.allowedThreads || db.allowedThreads.length === 0) {
        return true;
    }
    return db.allowedThreads.includes(String(threadID));
}

function isAdmin(senderID, user) {
    return isOwner(senderID) || user.role === "admin";
}

function adminCommand(event, user, args) {

    const senderID = event.senderID || "unknown";

    if (!args.length) {

        return (
            `👑 PHÂN QUYỀN\n\n` +
            `Vai trò của bạn: ${isOwner(senderID) ? "Owner (chủ bot)" : user.role}\n\n` +
            `Chỉ Owner mới dùng được:\n` +
            `/admin them   (trả lời tin nhắn ai đó)\n` +
            `/admin xoa    (trả lời tin nhắn ai đó)\n` +
            `/admin list`
        );
    }

    const action = args[0].toLowerCase();

    if (action === "list") {

        const admins =
            Object.values(db.users)
                .filter(u => u.role === "admin");

        if (!admins.length) {
            return "📋 Chưa có admin nào (ngoài Owner).";
        }

        return (
            `📋 DANH SÁCH ADMIN\n\n` +
            admins.map(a => `• ${a.name}`).join("\n")
        );
    }

    if (!isOwner(senderID)) {
        return "❌ Chỉ Owner (chủ bot) mới được gán/gỡ quyền admin.";
    }

    const targetID = event.messageReply?.senderID;

    if (!targetID) {
        return "❌ Bạn cần TRẢ LỜI (reply) tin nhắn của người muốn gán/gỡ quyền.";
    }

    const targetName =
        event.messageReply?.senderName || "Người chơi";

    const target = getUser(targetID, targetName);

    if (action === "them" || action === "add") {

        target.role = "admin";
        saveDB();

        return `✅ Đã gán ${target.name} làm ADMIN.`;
    }

    if (action === "xoa" || action === "remove") {

        target.role = "user";
        saveDB();

        return `✅ Đã gỡ quyền admin của ${target.name}.`;
    }

    return "❌ Dùng: /admin them, /admin xoa hoặc /admin list";
}

// ============================================================
// SPAM (MỚI) - chỉ admin, có giới hạn số lượng + độ trễ
// để tránh bị Facebook khóa bot và tránh làm phiền quá đáng
// ============================================================

async function spamCommand(api, event, user, args) {

    const senderID = event.senderID || "unknown";

    if (!isAdmin(senderID, user)) {
        return "❌ Chỉ ADMIN mới được dùng lệnh này.";
    }

    // MỚI: /spam <nội dung> <số lần> — số lần luôn là token CUỐI CÙNG,
    // phần còn lại (có thể có khoảng trắng) là nội dung tin nhắn.
    if (args.length < 2) {
        return `❌ Dùng: /spam <nội dung tin nhắn> <số lần>\n(Tối đa ${CONFIG.SPAM_MAX_COUNT})`;
    }

    const count = Number(args[args.length - 1]);

    if (!Number.isInteger(count) || count <= 0) {
        return `❌ Dùng: /spam <nội dung tin nhắn> <số lần>\n(Tối đa ${CONFIG.SPAM_MAX_COUNT})`;
    }

    const message =
        args.slice(0, -1).join(" ") || "📢";

    const safeCount = Math.min(count, CONFIG.SPAM_MAX_COUNT);

    if (safeCount < count) {

        await api.sendMessage(
            `⚠️ Chỉ gửi tối đa ${CONFIG.SPAM_MAX_COUNT} tin/lần để tránh bị Facebook khóa bot.`,
            event.threadID
        );
    }

    for (let i = 1; i <= safeCount; i++) {

        await api.sendMessage(
            `[${i}/${safeCount}] ${message}`,
            event.threadID
        );

        // Delay giữa các tin để tránh spam quá nhanh / bị Facebook chặn
        await new Promise(r => setTimeout(r, CONFIG.SPAM_DELAY_MS));
    }

    return null; // đã tự gửi tin trong hàm, không cần trả về text nữa
}

// ============================================================
// HẸN GIỜ / BÁO THỨC HẰNG NGÀY (MỚI)
// ============================================================

function parseClockTime(text) {

    const match = String(text || "").match(
        /^([01]?\d|2[0-3]):([0-5]\d)$/
    );

    if (!match) {
        return null;
    }

    const hour = match[1].padStart(2, "0");
    const minute = match[2];

    return `${hour}:${minute}`;
}

function alarmCommand(event, args) {

    const threadID = event.threadID;
    const senderID = event.senderID || "unknown";
    const senderName = event.senderName || "Bạn";

    if (!args.length) {

        return (
            `⏰ HẸN GIỜ HẰNG NGÀY\n\n` +
            `/hengio 21:00 đi ngủ sớm nhé\n` +
            `→ Đặt báo thức lặp lại mỗi ngày lúc 21:00\n\n` +
            `/hengio list\n` +
            `→ Xem danh sách báo thức trong đoạn chat này\n\n` +
            `/hengio xoa 21:00\n` +
            `→ Xóa báo thức lúc 21:00 của bạn`
        );
    }

    const sub = args[0].toLowerCase();

    if (sub === "list") {

        const mine = db.alarms.filter(
            a => a.threadID === threadID
        );

        if (!mine.length) {
            return "📋 Chưa có báo thức nào trong đoạn chat này.";
        }

        return (
            `📋 DANH SÁCH BÁO THỨC\n\n` +
            mine.map(
                a => `⏰ ${a.time} — ${a.message} (bởi ${a.senderName})`
            ).join("\n")
        );
    }

    if (sub === "xoa" || sub === "xóa") {

        const time = parseClockTime(args[1]);

        if (!time) {
            return "❌ Dùng: /hengio xoa <HH:MM>";
        }

        const before = db.alarms.length;

        db.alarms = db.alarms.filter(
            a => !(
                a.threadID === threadID &&
                a.senderID === senderID &&
                a.time === time
            )
        );

        saveDB();

        if (db.alarms.length === before) {
            return `❌ Không tìm thấy báo thức ${time} của bạn.`;
        }

        return `✅ Đã xóa báo thức lúc ${time}.`;
    }

    // /hengio 21:00 <nội dung>
    const time = parseClockTime(sub);

    if (!time) {
        return "❌ Giờ không hợp lệ. Ví dụ: /hengio 21:00 đi ngủ";
    }

    const message =
        args.slice(1).join(" ") || "⏰ Đến giờ rồi!";

    db.alarms.push({
        threadID,
        senderID,
        senderName,
        time,
        message,
        lastDate: ""
    });

    saveDB();

    return (
        `✅ ĐÃ ĐẶT BÁO THỨC\n\n` +
        `⏰ ${time} mỗi ngày\n` +
        `📝 ${message}`
    );
}

async function checkAlarms(api) {

    if (!db.alarms.length) {
        return;
    }

    const now = new Date();

    const hhmm = now.toLocaleString(
        "en-US",
        {
            timeZone: "Asia/Ho_Chi_Minh",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false
        }
    );

    const date = now.toLocaleDateString(
        "en-CA",
        { timeZone: "Asia/Ho_Chi_Minh" }
    );

    let changed = false;

    for (const alarm of db.alarms) {

        if (
            alarm.time === hhmm &&
            alarm.lastDate !== date
        ) {

            alarm.lastDate = date;
            changed = true;

            try {

                await api.sendMessage(
                    `⏰ BÁO THỨC\n\n` +
                    `👤 ${alarm.senderName}\n` +
                    `📝 ${alarm.message}`,
                    alarm.threadID
                );

            } catch (e) {

                console.log(
                    "Alarm send error:",
                    e.message
                );
            }
        }
    }

    if (changed) {
        saveDB();
    }
}

// ============================================================
// FORMAT TIỀN (100.000.000 đồng)
// ============================================================

function formatMoney(amount) {
    const num = Math.round(Number(amount) || 0);
    return num.toLocaleString("vi-VN") + " đồng";
}

// Dùng khi cần dấu +/- phía trước, ví dụ +50.000 đồng / -20.000 đồng
function formatMoneySigned(amount) {
    const num = Math.round(Number(amount) || 0);
    const sign = num > 0 ? "+" : (num < 0 ? "-" : "");
    return sign + Math.abs(num).toLocaleString("vi-VN") + " đồng";
}

// ============================================================
// ĐỌC SỐ TIỀN VIẾT TẮT (MỚI) - 15tr = 15.000.000, 20k = 20.000
// ============================================================

function parseAmount(text) {

    if (text === undefined || text === null) {
        return NaN;
    }

    const str =
        String(text)
            .trim()
            .toLowerCase()
            .replace(/\./g, "")
            .replace(/,/g, "");

    const match = str.match(
        /^(\d+)\s*(k|nghin|nghìn|tr|trieu|triệu|m)?$/
    );

    if (!match) {
        return Number(str);
    }

    let value = parseInt(match[1], 10);
    const unit = match[2];

    if (unit === "k" || unit === "nghin" || unit === "nghìn") {
        value *= 1000;
    } else if (
        unit === "tr" ||
        unit === "trieu" ||
        unit === "triệu" ||
        unit === "m"
    ) {
        value *= 1000000;
    }

    return Math.round(value);
}

// ============================================================
// LEVEL
// ============================================================

function requiredExp(level) {
    return level * 500;
}

function expMultiplier(user) {
    return user.shop?.boosts?.expUntil > Date.now() ? 2 : 1;
}

function addExp(user, amount) {

    user.exp += Math.round(amount * expMultiplier(user));

    let levelUp = false;

    while (user.exp >= requiredExp(user.level)) {

        user.exp -= requiredExp(user.level);
        user.level++;

        levelUp = true;
    }

    return levelUp;
}

// ============================================================
// MONEY
// ============================================================

// Mỗi "vòng" siết nợ trong 1 ngày: gom toàn bộ cash + tiết kiệm hiện có
// thành 1 quỹ chung, rồi trừ dần vào các khoản vay đang quá hạn theo thứ
// tự khoản nào đến hạn trước bị siết trước (FIFO). Trả về nội dung thông báo.
function seizeDebtRound(user) {
    const overdueDebts = user.debts
        .filter(d => d.overdue && d.amount > 0)
        .sort((a, b) => (a.dueAt || 0) - (b.dueAt || 0));

    if (overdueDebts.length === 0) return null;

    const totalOwed = overdueDebts.reduce((s, d) => s + d.amount, 0);
    const availableBank = Math.max(0, Math.round(user.bank.amount || 0));
    const availableCash = Math.max(0, Math.round(user.coins || 0));
    const pool = Math.min(availableBank + availableCash, totalOwed);

    if (pool <= 0) {
        addHistory(user, `Siết nợ: không còn tiền để trừ (tổng nợ quá hạn ${formatMoney(totalOwed)})`);
        return (
            `🔒 SIẾT NỢ HÔM NAY\n\n` +
            `💸 Không còn tiền mặt/tiết kiệm để trừ.\n` +
            `💳 Tổng nợ còn phải trả: ${formatMoney(totalOwed)}`
        );
    }

    const fromBank = Math.min(availableBank, pool);
    const fromCash = Math.min(availableCash, pool - fromBank);

    user.bank.amount -= fromBank;
    user.coins -= fromCash;

    const lines = [];
    let remainingPool = pool;

    for (const debt of overdueDebts) {
        if (remainingPool <= 0) break;
        const pay = Math.min(remainingPool, debt.amount);
        debt.amount -= pay;
        remainingPool -= pay;
        lines.push(`• Khoản #${debt.id}: -${formatMoney(pay)} (còn ${formatMoney(Math.max(0, debt.amount))})`);
    }

    user.debts = user.debts.filter(d => d.amount > 0);
    const remainingTotal = user.debts.reduce((s, d) => s + d.amount, 0);

    addHistory(
        user,
        `Siết nợ: trừ ${formatMoney(fromCash)} tiền mặt + ${formatMoney(fromBank)} tiết kiệm (còn tổng nợ ${formatMoney(remainingTotal)})`
    );

    return (
        `🔒 SIẾT NỢ HÔM NAY\n\n` +
        `💵 Tiền mặt bị tịch thu: ${formatMoney(fromCash)}\n` +
        `🏦 Tiết kiệm bị tịch thu: ${formatMoney(fromBank)}\n` +
        `📦 Tổng đã tịch thu: ${formatMoney(pool)}\n` +
        lines.join("\n") +
        (remainingTotal > 0
            ? `\n\n💳 Tổng số tiền còn phải trả: ${formatMoney(remainingTotal)}`
            : `\n\n🎉 Đã tịch thu đủ để trả hết toàn bộ nợ!`)
    );
}

// Kiểm tra & xử lý nợ của 1 user: chuyển khoản đến hạn thành quá hạn,
// rồi chạy từng "ngày" siết nợ còn thiếu (bắt kịp nếu user vắng mặt
// nhiều ngày). Trả về mảng các thông báo cần gửi cho user (có thể rỗng).
function refreshDebtStatus(user) {
    const notifications = [];

    if (!Array.isArray(user.debts)) user.debts = [];
    user.debts = user.debts.filter(d => d && d.amount > 0);

    if (user.debts.length === 0) {
        user.lastDebtSeizeAt = null;
        return notifications;
    }

    const now = Date.now();

    for (const debt of user.debts) {
        if (!debt.overdue && debt.dueAt && now > debt.dueAt) {
            debt.overdue = true;
            addHistory(user, `Khoản vay #${debt.id} quá hạn, kích hoạt siết nợ (${formatMoney(debt.amount)})`);
            notifications.push(
                `⚠️ KHOẢN VAY #${debt.id} ĐÃ QUÁ HẠN!\n\n💳 Số tiền: ${formatMoney(debt.amount)}\n🔒 Chế độ SIẾT NỢ được kích hoạt: mỗi ngày bot sẽ tự trừ hết tiền mặt + tiết kiệm để trả nợ.`
            );
            if (!Number.isFinite(user.lastDebtSeizeAt) || debt.dueAt < user.lastDebtSeizeAt) {
                user.lastDebtSeizeAt = debt.dueAt;
            }
        }
    }

    const hasOverdue = user.debts.some(d => d.overdue && d.amount > 0);

    if (!hasOverdue) {
        return notifications;
    }

    if (!Number.isFinite(user.lastDebtSeizeAt)) {
        user.lastDebtSeizeAt = now;
    }

    let guard = 0;

    while (
        user.debts.some(d => d.overdue && d.amount > 0) &&
        now - user.lastDebtSeizeAt >= 86400000 &&
        guard < 366
    ) {
        if (user.shop?.debtShieldUntil > now) {
            user.shop.debtShieldUntil = 0;
            notifications.push("🛡️ Khiên nợ đã chặn một lần siết nợ hôm nay.");
        } else {
            const msg = seizeDebtRound(user);
            if (msg) notifications.push(msg);
        }

        user.lastDebtSeizeAt += 86400000;
        guard++;
    }

    if (!user.debts.some(d => d.amount > 0)) {
        user.debts = [];
        user.lastDebtSeizeAt = null;
    }

    return notifications;
}

function canUseBet(user, amount) {
    return amount <= user.coins;
}

function addCoins(user, amount) {
    const roundedAmount = Math.round(amount);

    user.coins += roundedAmount;

    if (user.coins < 0) {
        user.coins = 0;
    }
}

// Gửi hết các thông báo nợ (quá hạn / siết nợ hôm nay) cho 1 user tới
// 1 threadID cụ thể. Dùng chung cho cả lệnh trực tiếp và scheduler nền.
async function sendDebtNotifications(api, threadID, notifications) {
    if (!api || !threadID || !notifications || notifications.length === 0) return;

    for (const msg of notifications) {
        try {
            await api.sendMessage(msg, threadID);
        } catch (e) {
            console.log("Không gửi được thông báo siết nợ:", e.message);
        }
    }
}

// Scheduler nền: chạy định kỳ, kiểm tra hạn của mọi khoản vay,
// tự siết nợ mỗi ngày và thông báo về thread gần nhất user từng nhắn,
// kể cả khi user không gõ lệnh gì trong ngày đó.
async function checkDebtSeizures(api) {
    let changed = false;

    for (const id of Object.keys(db.users || {})) {
        const u = db.users[id];

        if (!u || !Array.isArray(u.debts) || u.debts.length === 0) continue;

        const notifications = refreshDebtStatus(u);

        if (notifications.length > 0) {
            changed = true;
            await sendDebtNotifications(api, u.lastThreadID, notifications);
        }
    }

    if (changed) saveDB();
}

// ============================================================
// LỊCH SỬ GIAO DỊCH / TUẦN / NHIỆM VỤ (helper dùng chung)
// ============================================================

function addHistory(user, text) {

    user.history.unshift({
        time: Date.now(),
        text
    });

    // Chỉ giữ 30 giao dịch gần nhất để tránh phình database
    if (user.history.length > 30) {
        user.history.length = 30;
    }
}

function getWeekKey(date = new Date()) {

    // Tính số tuần trong năm (đơn giản hoá, đủ dùng để so sánh "cùng tuần")
    const d = new Date(
        Date.UTC(
            date.getFullYear(),
            date.getMonth(),
            date.getDate()
        )
    );

    const dayNum = d.getUTCDay() || 7;

    d.setUTCDate(d.getUTCDate() + 4 - dayNum);

    const yearStart =
        new Date(Date.UTC(d.getUTCFullYear(), 0, 1));

    const weekNo =
        Math.ceil((((d - yearStart) / 86400000) + 1) / 7);

    return `${d.getUTCFullYear()}-W${weekNo}`;
}

function ensureWeek(user) {

    const key = getWeekKey();

    if (user.weekly.weekKey !== key) {
        user.weekly = {
            weekKey: key,
            games: 0,
            coinsEarned: 0
        };
    }
}

function trackWeekly(user, coinsEarned = 0) {

    ensureWeek(user);

    user.weekly.games++;

    if (coinsEarned > 0) {
        user.weekly.coinsEarned += coinsEarned;
    }
}

function ensureQuest(user) {

    const today =
        new Date().toLocaleDateString(
            "en-CA",
            { timeZone: "Asia/Ho_Chi_Minh" }
        );

    if (user.quest.date !== today) {
        user.quest = {
            date: today,
            gamesPlayed: 0,
            workDone: false,
            claimed: false
        };
    }
}

// ============================================================
// RANDOM
// ============================================================

function rand(min, max) {
    return Math.floor(
        Math.random() * (max - min + 1)
    ) + min;
}

function pick(arr) {
    return arr[rand(0, arr.length - 1)];
}

// ============================================================
// HTTP GET
// ============================================================

function httpGet(url) {

    return new Promise((resolve, reject) => {

        https.get(
            url,
            {
                headers: {
                    "User-Agent": "Mozilla/5.0"
                }
            },
            res => {

                let data = "";

                res.on("data", chunk => {
                    data += chunk;
                });

                res.on("end", () => {

                    try {
                        resolve(JSON.parse(data));
                    } catch {
                        resolve(data);
                    }

                });

            }
        ).on("error", reject);

    });
}

// ============================================================
// HTTP POST JSON (MỚI) - dùng cho Gemini API
// ============================================================

function httpPostJSON(url, bodyObj, headers = {}) {

    return new Promise((resolve, reject) => {

        const payload = JSON.stringify(bodyObj);

        const req = https.request(
            url,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Content-Length": Buffer.byteLength(payload),
                    ...headers
                }
            },
            res => {

                let data = "";

                res.on("data", chunk => {
                    data += chunk;
                });

                res.on("end", () => {

                    try {
                        resolve({ status: res.statusCode, json: JSON.parse(data) });
                    } catch {
                        resolve({ status: res.statusCode, json: null, raw: data });
                    }
                });
            }
        );

        req.on("error", reject);
        req.write(payload);
        req.end();
    });
}

// ============================================================
// WEATHER
// ============================================================

async function getWeather(days = 1) {

    const location = encodeURIComponent(
        CONFIG.WEATHER_LOCATION
    );

    const data = await httpGet(
        `https://wttr.in/${location}?format=j1`
    );

    // BUGFIX: nếu wttr.in trả về HTML lỗi thay vì JSON, data sẽ là string
    if (!data || typeof data !== "object" || !data.weather) {
        throw new Error("Không lấy được dữ liệu thời tiết.");
    }

    let result = [];

    const current = data.current_condition?.[0];

    if (current) {

        result.push(
            `🌡️ Nhiệt độ: ${current.temp_C}°C`
        );

        result.push(
            `🤒 Cảm giác: ${current.FeelsLikeC}°C`
        );

        result.push(
            `💧 Độ ẩm: ${current.humidity}%`
        );

        result.push(
            `💨 Gió: ${current.windspeedKmph} km/h`
        );

        result.push(
            `☁️ ${current.weatherDesc?.[0]?.value || "Không rõ"}`
        );
    }

    const weatherDays =
        data.weather.slice(0, days);

    result.push("");

    for (const day of weatherDays) {

        const date = day.date;

        const max = day.maxtempC;
        const min = day.mintempC;

        const hourly =
            day.hourly || [];

        let rainMax = 0;

        for (const h of hourly) {

            const rain = Number(
                h.chanceofrain || 0
            );

            rainMax = Math.max(
                rainMax,
                rain
            );
        }

        result.push(
            `📅 ${date}`
        );

        result.push(
            `🌡️ ${min}°C → ${max}°C`
        );

        result.push(
            `🌧️ Khả năng mưa cao nhất: ${rainMax}%`
        );

        result.push("");
    }

    return result.join("\n");
}

// ============================================================
// RAIN
// ============================================================

async function getRain() {

    const location =
        encodeURIComponent(
            CONFIG.WEATHER_LOCATION
        );

    const data = await httpGet(
        `https://wttr.in/${location}?format=j1`
    );

    if (!data || typeof data !== "object") {
        throw new Error("Không lấy được dữ liệu.");
    }

    const today =
        data.weather?.[0];

    if (!today) {
        throw new Error(
            "Không lấy được dữ liệu."
        );
    }

    const hourly =
        today.hourly || [];

    let text =
        `🌧️ KHẢ NĂNG MƯA\n\n`;

    for (const h of hourly) {

        const time =
            String(h.time || "0")
                .padStart(4, "0");

        const formatted =
            time.slice(0, 2) +
            ":" +
            time.slice(2);

        text +=
            `🕐 ${formatted} — ${h.chanceofrain || 0}%\n`;
    }

    return text;
}

// ============================================================
// AIR QUALITY
// ============================================================

async function getAir() {

    const location =
        encodeURIComponent(
            CONFIG.WEATHER_LOCATION
        );

    const data = await httpGet(
        `https://wttr.in/${location}?format=j1`
    );

    if (!data || typeof data !== "object") {
        throw new Error("Không lấy được dữ liệu.");
    }

    const current =
        data.current_condition?.[0];

    if (!current) {
        throw new Error(
            "Không lấy được dữ liệu."
        );
    }

    const pm25 =
        current.PM2_5 || "N/A";

    const pm10 =
        current.PM10 || "N/A";

    return (
        `🌳 CHẤT LƯỢNG KHÔNG KHÍ\n\n` +
        `PM2.5: ${pm25}\n` +
        `PM10: ${pm10}\n\n` +
        `📍 ${CONFIG.WEATHER_LOCATION}`
    );
}

// ============================================================
// TRANSLATE
// ============================================================

async function translate(text) {

    const url =
        "https://api.mymemory.translated.net/get?q=" +
        encodeURIComponent(text) +
        "&langpair=en|vi";

    const data =
        await httpGet(url);

    if (!data || typeof data !== "object") {
        return "Không dịch được.";
    }

    return (
        data.responseData?.translatedText ||
        "Không dịch được."
    );
}

// ============================================================
// GEMINI AI CHAT (MỚI)
// ============================================================

function getGeminiKey() {
    // Ưu tiên key đã đổi qua /apigemini (lưu trong database),
    // fallback về key mặc định trong CONFIG nếu chưa từng đổi.
    return (db.geminiApiKey && db.geminiApiKey.trim())
        ? db.geminiApiKey.trim()
        : CONFIG.GEMINI_API_KEY;
}

async function askGemini(prompt, modelOverride, historyContents, systemPromptOverride) {

    const key = getGeminiKey();

    if (!key || key === "DAN_KEY_GEMINI_CUA_BAN_VAO_DAY") {
        throw new Error("Chưa cấu hình API key Gemini. Admin dùng /apigemini <key> để thiết lập.");
    }

    const model = modelOverride || getGeminiModel();

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

    const body = {
        // Prompt mặc định định hình bot là AI agent tiếng Việt giọng GenZ,
        // được gửi kèm ở MỖI lần gọi Gemini.
        system_instruction: {
            parts: [{ text: systemPromptOverride || getGeminiPrompt() }]
        },
        // MỚI: nối lịch sử hội thoại (nếu có, do bộ nhớ cung cấp) trước
        // câu hỏi mới nhất, để Gemini hiểu ngữ cảnh các lượt chat trước.
        contents: [
            ...(Array.isArray(historyContents) ? historyContents : []),
            {
                role: "user",
                parts: [{ text: prompt }]
            }
        ]
    };

    const { status, json } = await httpPostJSON(url, body, {
        "x-goog-api-key": key
    });

    if (status === 404) {
        const err = new Error(`Model "${model}" không tồn tại hoặc key này không được dùng model đó. Admin dùng /modelgemini để đổi model khác.`);
        err.code = "MODEL_NOT_FOUND";
        throw err;
    }

    if (status === 401) {
        throw new Error("API key Gemini không được xác thực (có thể đã hết hạn/bị thu hồi). Admin dùng /apigemini <key mới>.");
    }

    if (status === 400 || status === 403) {
        throw new Error("API key Gemini không hợp lệ hoặc bị từ chối. Admin dùng /apigemini <key mới> để cập nhật.");
    }

    if (status === 429) {
        throw new Error("Gemini API đang bị giới hạn tần suất (quota). Thử lại sau ít phút.");
    }

    if (status >= 500) {
        throw new Error("Gemini API đang gặp sự cố phía Google, thử lại sau.");
    }

    if (!json) {
        throw new Error("Không đọc được phản hồi từ Gemini (dữ liệu trả về không hợp lệ).");
    }

    // Nếu Google trả lỗi có cấu trúc { error: { message, status } }
    if (json.error) {
        const code = json.error.status || "";
        if (code === "INVALID_ARGUMENT" || code === "PERMISSION_DENIED" || code === "UNAUTHENTICATED") {
            throw new Error(`API key Gemini bị từ chối (${code}). Admin dùng /apigemini <key mới> để cập nhật.`);
        }
        throw new Error(json.error.message || "Lỗi không xác định từ Gemini API.");
    }

    const text =
        json.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";

    if (!text) {

        // Có thể bị chặn bởi safety filter
        const blockReason =
            json.promptFeedback?.blockReason ||
            json.candidates?.[0]?.finishReason;

        if (blockReason) {
            return `⚠️ Gemini từ chối trả lời (lý do: ${blockReason}).`;
        }

        return "⚠️ Gemini không trả về nội dung nào.";
    }

    return text.trim();
}

// ============================================================
// ĐỔI API KEY GEMINI (MỚI) - chỉ ADMIN
// ============================================================

function apiGeminiCommand(event, user, args) {

    const senderID = event.senderID || "unknown";

    if (!isAdmin(senderID, user)) {
        return "❌ Chỉ ADMIN mới được đổi API key Gemini.";
    }

    if (!args.length) {

        const current = getGeminiKey();
        const masked = current
            ? current.slice(0, 4) + "..." + current.slice(-4)
            : "(chưa thiết lập)";

        return (
            `🔑 API KEY GEMINI\n\n` +
            `Hiện tại: ${masked}\n` +
            `Model: ${getGeminiModel()}\n\n` +
            `Cách đổi khi key cũ hết hạn:\n` +
            `/apigemini <key mới>\n\n` +
            `Lấy key mới tại: https://aistudio.google.com/apikey`
        );
    }

    const newKey = args[0].trim();

    if (newKey.length < 10) {
        return "❌ Key không hợp lệ (quá ngắn). Kiểm tra lại key bạn dán vào.";
    }

    db.geminiApiKey = newKey;
    saveDB();

    const masked = newKey.slice(0, 4) + "..." + newKey.slice(-4);

    return (
        `✅ Đã cập nhật API key Gemini!\n\n` +
        `🔑 Key mới: ${masked}\n\n` +
        `Thử ngay: tag bot hoặc reply vào tin nhắn của bot để chat.`
    );
}

// ============================================================
// BỘ NHỚ HỘI THOẠI GEMINI (MỚI)
//
// Mỗi người, trong mỗi đoạn chat, có 1 danh sách lịch sử riêng gồm các
// cặp {câu hỏi, câu trả lời}. Mỗi lần chat xong, bot lưu thêm đúng 1
// cặp mới vào CUỐI danh sách; lần hỏi tiếp theo, lịch sử này được gửi
// kèm lên Gemini để bot "nhớ" ngữ cảnh các lượt trước. Danh sách chỉ
// giữ tối đa CONFIG.GEMINI_MEMORY_MAX_TURNS cặp gần nhất, cặp cũ nhất
// tự bị bỏ khi vượt giới hạn. Người dùng tự bật/tắt bằng
// /batbonhoai và /tatbonhoai (áp dụng cho riêng họ, trong đoạn chat đó).
// ============================================================

function memoryKey(threadID, senderID) {
    return `${threadID}:${senderID}`;
}

function ensureMemoryStore(storeName) {
    const name = storeName || "geminiMemory";
    if (!db[name] || typeof db[name] !== "object") {
        db[name] = {};
    }
}

function getMemoryEntry(threadID, senderID, storeName) {

    const name = storeName || "geminiMemory";

    ensureMemoryStore(name);

    const key = memoryKey(threadID, senderID);

    if (!db[name][key]) {
        db[name][key] = {
            enabled: CONFIG.GEMINI_MEMORY_ENABLED_DEFAULT,
            history: [] // [{q, a}, ...] theo thứ tự cũ -> mới
        };
    }

    if (!Array.isArray(db[name][key].history)) {
        db[name][key].history = [];
    }

    if (typeof db[name][key].enabled !== "boolean") {
        db[name][key].enabled = CONFIG.GEMINI_MEMORY_ENABLED_DEFAULT;
    }

    return db[name][key];
}

function isMemoryEnabled(threadID, senderID, storeName) {
    return getMemoryEntry(threadID, senderID, storeName).enabled;
}

// Chuyển lịch sử đã lưu thành định dạng "contents" mà Gemini API cần.
function buildHistoryContents(threadID, senderID, storeName) {

    const entry = getMemoryEntry(threadID, senderID, storeName);

    const contents = [];

    for (const turn of entry.history) {
        contents.push({ role: "user", parts: [{ text: turn.q }] });
        contents.push({ role: "model", parts: [{ text: turn.a }] });
    }

    return contents;
}

// Lưu đúng 1 cặp hỏi-đáp mới nhất vào cuối lịch sử, cắt bớt nếu vượt
// giới hạn CONFIG.GEMINI_MEMORY_MAX_TURNS.
function appendMemoryTurn(threadID, senderID, question, answer, storeName) {

    const entry = getMemoryEntry(threadID, senderID, storeName);

    entry.history.push({ q: question, a: answer, time: Date.now() });

    const maxTurns = Math.max(1, CONFIG.GEMINI_MEMORY_MAX_TURNS);

    if (entry.history.length > maxTurns) {
        entry.history = entry.history.slice(entry.history.length - maxTurns);
    }

    saveDB();
}

function toggleMemoryCommand(event, enable) {

    const threadID = event.threadID;
    const senderID = event.senderID || "unknown";

    const entry = getMemoryEntry(threadID, senderID);

    entry.enabled = enable;

    if (!enable) {
        // Tắt bộ nhớ thì xoá luôn lịch sử cũ, để lần bật lại không bị
        // "nhớ nhầm" các đoạn chat cũ đã quá lâu không liên quan.
        entry.history = [];
    }

    saveDB();

    return enable
        ? "✅ Đã BẬT bộ nhớ hội thoại cho bạn. Từ giờ bot sẽ nhớ những gì bạn vừa chat để trả lời liền mạch hơn."
        : "✅ Đã TẮT bộ nhớ hội thoại cho bạn (đã xoá lịch sử cũ). Mỗi câu hỏi giờ được trả lời độc lập, không nhớ ngữ cảnh trước đó.";
}

// ============================================================
// ĐỔI MODEL GEMINI (MỚI) - chỉ ADMIN
// ============================================================

function getGeminiModel() {
    // Ưu tiên model admin đã đặt qua /modelgemini (lưu trong database),
    // fallback về model mặc định trong CONFIG.
    return (typeof db.geminiModel === "string" && db.geminiModel.trim())
        ? db.geminiModel.trim()
        : CONFIG.GEMINI_MODEL;
}

// Chuẩn hoá cách gõ tự nhiên thành mã model:
// "Gemini 2.5 Flash" / "2.5 flash" / "gemini-2.5-flash" -> "gemini-2.5-flash"
function normalizeGeminiModel(input) {

    let name = String(input || "")
        .trim()
        .toLowerCase()
        .replace(/^models\//, "")
        .replace(/\s+/g, "-");

    const shortcuts = {
        "flash": "gemini-flash-latest",
        "pro": "gemini-pro-latest"
    };

    if (shortcuts[name]) {
        return shortcuts[name];
    }

    if (!name.startsWith("gemini")) {
        name = "gemini-" + name;
    }

    return name;
}

async function modelGeminiCommand(event, user, args) {

    const senderID = event.senderID || "unknown";

    if (!isAdmin(senderID, user)) {
        return "❌ Chỉ ADMIN mới được đổi model Gemini.";
    }

    const current = getGeminiModel();

    if (!args.length) {
        return (
            `🤖 MODEL GEMINI\n\n` +
            `Hiện tại: ${current}${current === CONFIG.GEMINI_MODEL ? " (mặc định)" : ""}\n\n` +
            `Cách đổi:\n` +
            `/modelgemini 2.5 flash\n` +
            `/modelgemini gemini-2.5-pro\n` +
            `/modelgemini flash  (bản Flash mới nhất)\n` +
            `/modelgemini pro    (bản Pro mới nhất)\n` +
            `/modelgemini reset  (về mặc định)\n\n` +
            `Danh sách model: https://ai.google.dev/gemini-api/docs/models`
        );
    }

    const rawInput = args.join(" ").trim();

    if (rawInput.toLowerCase() === "reset") {
        db.geminiModel = null;
        saveDB();
        return `✅ Đã khôi phục model về mặc định: ${CONFIG.GEMINI_MODEL}`;
    }

    const newModel = normalizeGeminiModel(rawInput);

    if (!/^[a-z0-9][a-z0-9.\-_]{2,60}$/.test(newModel)) {
        return "❌ Tên model không hợp lệ. Ví dụ: /modelgemini 2.5 flash";
    }

    if (newModel === current) {
        return `ℹ️ Bot đang dùng model ${current} rồi.`;
    }

    // Gọi thử 1 câu ngắn với model mới để chắc chắn model tồn tại
    // trước khi lưu, tránh đặt nhầm tên làm bot chat hỏng.
    let verifyNote = "✅ Đã kiểm tra: model hoạt động.";

    try {

        await askGemini("hi", newModel);

    } catch (e) {

        if (e.code === "MODEL_NOT_FOUND") {
            return (
                `❌ Không tìm thấy model "${newModel}".\n\n` +
                `Kiểm tra lại tên model tại:\n` +
                `https://ai.google.dev/gemini-api/docs/models`
            );
        }

        // Lỗi khác (key sai, hết quota, Google lỗi...) -> không xác minh
        // được tên model, vẫn lưu nhưng báo rõ cho admin biết.
        verifyNote = `⚠️ Chưa kiểm tra được model (${e.message})`;
    }

    db.geminiModel = newModel;
    saveDB();

    return (
        `✅ Đã đổi model Gemini!\n\n` +
        `${current} ➜ ${newModel}\n\n` +
        `${verifyNote}\n` +
        `Gõ /modelgemini reset để về mặc định.`
    );
}

// ============================================================
// ĐỔI PROMPT MẶC ĐỊNH CỦA GEMINI (MỚI) - chỉ ADMIN
// ============================================================

const GEMINI_PROMPT_MAX_LENGTH = 4000;

function getGeminiPrompt() {
    // Ưu tiên prompt admin đã đặt qua /promptgemini (lưu trong database),
    // fallback về prompt mặc định trong CONFIG nếu chưa đặt hoặc đã reset.
    return (typeof db.geminiSystemPrompt === "string" && db.geminiSystemPrompt.trim())
        ? db.geminiSystemPrompt.trim()
        : CONFIG.GEMINI_SYSTEM_PROMPT;
}

function promptGeminiCommand(event, user, args) {

    const senderID = event.senderID || "unknown";

    if (!isAdmin(senderID, user)) {
        return "❌ Chỉ ADMIN mới được đổi prompt của Gemini.";
    }

    // Lấy nội dung gốc sau tên lệnh để GIỮ NGUYÊN xuống dòng
    // (args đã bị tách theo khoảng trắng nên mất dấu xuống dòng).
    const rawText = String(event.body || "")
        .trim()
        .replace(/^\/\S+\s*/, "")
        .trim();

    if (!rawText) {

        const current = getGeminiPrompt();
        const isCustom = current !== CONFIG.GEMINI_SYSTEM_PROMPT;
        const preview = current.length > 1200
            ? current.slice(0, 1200) + "\n... (còn tiếp)"
            : current;

        return (
            `🧠 PROMPT GEMINI HIỆN TẠI ${isCustom ? "(đã tuỳ chỉnh)" : "(mặc định)"}\n\n` +
            `${preview}\n\n` +
            `━━━━━━━━━━━━━━━━━━\n` +
            `/promptgemini <nội dung mới> → đổi prompt\n` +
            `/promptgemini reset → về prompt mặc định`
        );
    }

    if (rawText.toLowerCase() === "reset") {

        db.geminiSystemPrompt = null;
        saveDB();

        return "✅ Đã khôi phục prompt Gemini về mặc định (AI agent tiếng Việt giọng GenZ).";
    }

    if (rawText.length < 10) {
        return "❌ Prompt quá ngắn (tối thiểu 10 ký tự). Hãy mô tả rõ tính cách/cách trả lời của bot.";
    }

    if (rawText.length > GEMINI_PROMPT_MAX_LENGTH) {
        return `❌ Prompt quá dài (${rawText.length} ký tự). Tối đa ${GEMINI_PROMPT_MAX_LENGTH} ký tự.`;
    }

    db.geminiSystemPrompt = rawText;
    saveDB();

    return (
        `✅ Đã cập nhật prompt Gemini!\n\n` +
        `📝 Độ dài: ${rawText.length} ký tự\n\n` +
        `Áp dụng ngay cho các lần chat tiếp theo. Gõ /promptgemini reset để về mặc định.`
    );
}
// ============================================================
// TERMINAL & AI TERMINAL (MỚI) - chỉ ADMIN
// ============================================================

const AI_TERMINAL_SYSTEM_PROMPT = [
    "AI terminal agent trên Linux của bot. Admin gửi yêu cầu tiếng Việt, bạn chạy lệnh shell.",
    "Mỗi lượt chỉ trả 1 dòng: 'CMD: <lệnh>' để chạy, hoặc 'DONE: <tóm tắt>' khi xong.",
    "Không markdown, không giải thích. Lệnh không tương tác (-y khi cần).",
    "Đọc 'Kết quả:' của lệnh trước để làm bước tiếp. Fail thì thử cách khác (sudo, apt-get update, pip3...). Dùng ít lệnh nhất.",
    "Cấm: rm -rf /, mkfs, dd if=, shutdown, reboot, halt → trả 'DONE: Từ chối vì an toàn.'"
].join("\n");

function isDangerousCommand(cmd) {
    const s = String(cmd || "");
    const patterns = [
        /\brm\s+-[a-z]*r[a-z]*f?\s+\/(\s|$)/i,
        /\brm\s+-[a-z]*f[a-z]*r?\s+\/(\s|$)/i,
        /\bmkfs\b/i,
        /\bdd\s+if=/i,
        /\bshutdown\b/i,
        /\breboot\b/i,
        /\bhalt\b/i,
        /\bpoweroff\b/i,
        /\binit\s+0\b/i,
        /:\(\)\s*\{.*\}\s*;\s*:/,
        /\bchmod\s+-R\s+777\s+\//i,
        />\s*\/dev\/sd[a-z]/i
    ];
    return patterns.some(rx => rx.test(s));
}

function runShellCommand(cmd) {
    return new Promise(resolve => {
        exec(
            cmd,
            {
                timeout: CONFIG.TERMINAL_TIMEOUT_MS,
                maxBuffer: CONFIG.TERMINAL_MAX_BUFFER,
                shell: true
            },
            (err, stdout, stderr) => {
                let out = "";

                if (stdout) out += stdout.toString();

                if (stderr) {
                    out += (out ? "\n[stderr]\n" : "[stderr]\n") + stderr.toString();
                }

                if (err) {
                    if (err.killed) {
                        out += `\n[killed: quá thời gian ${CONFIG.TERMINAL_TIMEOUT_MS}ms]`;
                    } else if (err.code !== undefined && err.code !== null) {
                        out += `\n[exit code: ${err.code}]`;
                    }
                }

                if (!out.trim()) out = "(không có output)";

                if (out.length > 3000) {
                    out = out.slice(0, 3000) + "\n...(đã cắt bớt)";
                }

                resolve(out);
            }
        );
    });
}

function terminalCommand(event, user, args) {

    const senderID = event.senderID || "unknown";

    if (!isAdmin(senderID, user)) {
        return Promise.resolve("❌ Chỉ ADMIN mới được dùng lệnh này.");
    }

    if (!args.length) {
        return Promise.resolve(
            `💻 TERMINAL\n\n` +
            `Dùng: /terminal <lệnh>\n\n` +
            `Ví dụ:\n` +
            `  /terminal ls -la\n` +
            `  /terminal node -v\n` +
            `  /terminal npm install axios`
        );
    }

    const cmd = args.join(" ");

    if (isDangerousCommand(cmd)) {
        return Promise.resolve("⛔ Lệnh này nằm trong danh sách nguy hiểm, đã bị chặn.");
    }

    return runShellCommand(cmd).then(out => (
        `💻 TERMINAL\n\n` +
        `$ ${cmd}\n\n` +
        `${out}`
    ));
}

async function aiTerminalCommand(event, user, args) {

    const senderID = event.senderID || "unknown";
    const threadID = event.threadID;

    if (!isAdmin(senderID, user)) {
        return "❌ Chỉ ADMIN mới được dùng lệnh này.";
    }

    if (!args.length) {
        return (
            `🤖 AI TERMINAL\n\n` +
            `Nhờ AI Gemini tự gõ lệnh terminal để hoàn thành yêu cầu trên máy chủ bot.\n` +
            `Có bộ nhớ riêng theo từng admin + đoạn chat.\n\n` +
            `Dùng: /aiterminal <yêu cầu>\n\n` +
            `Ví dụ:\n` +
            `  /aiterminal cài python3 và pip cho tôi\n` +
            `  /aiterminal kiểm tra dung lượng ổ đĩa\n` +
            `  /aiterminal tạo file hello.py in ra Hello World`
        );
    }

    const request = args.join(" ");
    const storeName = "aiTerminalMemory";

    const memoryOn = isMemoryEnabled(threadID, senderID, storeName);
    const memoryHistory = memoryOn
        ? buildHistoryContents(threadID, senderID, storeName)
        : [];

    // Hội thoại tích luỹ trong CHÍNH session này (để Gemini nhớ nó vừa
    // làm gì ở các round trước, không cần lưu DB vội).
    const localConversation = [];
    const commandLog = [];
    let finalSummary = "";

    for (let round = 0; round < CONFIG.TERMINAL_MAX_ROUNDS; round++) {

        const prompt = round === 0
            ? request
            : `Kết quả:\n${commandLog[commandLog.length - 1].result}`;

        let reply;

        try {
            reply = await askGemini(
                prompt,
                undefined,
                [...memoryHistory, ...localConversation],
                AI_TERMINAL_SYSTEM_PROMPT
            );
        } catch (e) {
            return `❌ Lỗi gọi Gemini: ${e.message}`;
        }

        const trimmed = String(reply || "").trim();
        const firstLine = trimmed.split("\n")[0].trim();

        if (/^CMD\s*:/i.test(firstLine)) {

            const cmd = firstLine.replace(/^CMD\s*:/i, "").trim();

            if (!cmd) {
                finalSummary = "AI trả về lệnh rỗng.";
                break;
            }

            localConversation.push({ role: "user", parts: [{ text: prompt }] });
            localConversation.push({ role: "model", parts: [{ text: firstLine }] });

            if (isDangerousCommand(cmd)) {
                commandLog.push({ cmd, result: "[đã bị chặn vì nguy hiểm]" });
                finalSummary = `Đã chặn lệnh nguy hiểm: ${cmd}`;
                break;
            }

            const result = await runShellCommand(cmd);
            commandLog.push({ cmd, result });

        } else if (/^DONE\s*:/i.test(firstLine)) {

            finalSummary = firstLine.replace(/^DONE\s*:/i, "").trim();
            break;

        } else {
            // Gemini không trả đúng format — coi như nó muốn kết thúc
            finalSummary = trimmed.slice(0, 400) || "Không có tóm tắt.";
            break;
        }
    }

    if (!finalSummary) {
        finalSummary = `Đã chạy tối đa ${CONFIG.TERMINAL_MAX_ROUNDS} lệnh nhưng chưa xong. Gõ /aiterminal <yêu cầu tiếp theo> để tiếp tục.`;
    }

    if (memoryOn) {
        appendMemoryTurn(threadID, senderID, request, finalSummary, storeName);
    }

    let logText = commandLog
        .map((c, i) => `#${i + 1} $ ${c.cmd}\n${c.result}`)
        .join("\n\n");

    if (logText.length > 2500) {
        logText = "...(đã cắt bớt)\n" + logText.slice(-2500);
    }

    return (
        `🤖 AI TERMINAL\n\n` +
        `📝 Yêu cầu: ${request}\n\n` +
        (logText ? `📜 Nhật ký:\n${logText}\n\n` : "") +
        `━━━━━━━━━━━━━━━━━━\n` +
        `✅ ${finalSummary}`
    );
}
// ============================================================
// HELP (chia nhánh) - mỗi nhánh là 1 tin ngắn để Facebook gửi được
// ============================================================

const HELP_SECTIONS = {

    thoitiet: () => `
🌤️ THỜI TIẾT

/dubao → Thời tiết hôm nay
/dubao 3 → Dự báo 3 ngày
/mua → Khả năng mưa
/nhietdo → Nhiệt độ hiện tại
/air → Chất lượng không khí
`,

    tool: () => `
🛠️ TOOL

/ping → Kiểm tra bot
/idnhom → Xem ID nhóm này
/uptime → Thời gian hoạt động
/version → Xem phiên bản bot
/version → Xem phiên bản bot
/time → Giờ hiện tại
/cal 2+3*5 → Máy tính
/random [min] [max] → Random số
/translate hello → Dịch tiếng Anh
/remind 10m uống nước → Hẹn giờ
/8ball <câu hỏi> → Quả cầu tiên tri
/joke → Chuyện cười
/quote → Câu nói hay

⏰ HẸN GIỜ HẰNG NGÀY
/hengio 21:00 đi ngủ → Đặt báo thức
/hengio list → Xem báo thức
/hengio xoa 21:00 → Xóa báo thức
`,

    ai: () => `
💬 CHAT AI

Bot trả lời bằng Gemini khi:
• Bạn TAG TÊN bot, hoặc
• Bạn REPLY vào tin nhắn của bot

🎮 Rủ AI chơi game (0 token):
• "chơi tài xỉu đoán tài 20k"
• "chơi caro" rồi /danh <1-9>

/batbonhoai → Bật bộ nhớ hội thoại
/tatbonhoai → Tắt bộ nhớ (xoá lịch sử)
`,

    kinhte: () => `
💰 KINH TẾ

/work → Đi làm
/daily → Thưởng hằng ngày
/luckybox → Mua Lucky Box 50.000 tiền ảo, tối đa 1 hộp/ngày
/balance → Xem tiền
/money → Bí danh của /balance
/profile → Hồ sơ (/profile the = ảnh)
/mac huyhieu|theme <mã> → Trang bị đồ trang trí
/leaderboard → BXH (/leaderboard the = ảnh)
/bank → Tiết kiệm (gui / rut <tiền>)
/give <tiền> → (Reply) tặng tiền
/doiten <tên> → Đổi tên hiển thị
/nhiemvu → Nhiệm vụ ngày (/nhiemvu claim)
/lichsu → Lịch sử giao dịch

Lucky Box chỉ dùng tiền ảo; thưởng ngẫu nhiên: 0 (20%), 25k (35%), 50k (25%), 100k (15%), 250k (4%) hoặc 500k (1%).

💡 Gõ tiền kiểu tắt: 15tr = 15.000.000, 20k = 20.000
`,

    shop: () => `
🛒 SHOP & VAY NỢ

/shop → Cửa hàng theo danh mục, có ưu đãi mỗi ngày
/shop mua <mã> [số lượng] → Mua vật phẩm
/shop mua giahanno #ID → Gia hạn khoản vay 3 ngày
/tuido → Xem vật phẩm, nâng cấp và tài sản
/dung <mã> → Dùng bùa/vé/khiên
/thue → Nhận tiền thuê nhà/xe mỗi ngày
/system → Admin xem CPU, RAM, disk và tốc độ mạng
/mac huyhieu|theme <mã> → Trang bị đồ trang trí đã mua
/danhhieu <chữ> → Đặt danh hiệu
/mauten 🔴 → Đổi màu/biệt danh
/vevip → Dùng vé reset Daily

💳 VAY NỢ
/vay 5tr 3ngay → Vay (hạn: ngày/tuần/tháng/năm)
/khoanvay → Xem từng khoản vay
/tra 500000 → Trả nợ (hoặc /tra 500000 #3)

⚠️ Dưới ${formatMoney(CONFIG.LOAN_LONG_TERM_MIN_AMOUNT)} chỉ vay tối đa ${CONFIG.LOAN_SHORT_TERM_MAX_DAYS} ngày.
⚠️ Quá hạn sẽ bị SIẾT NỢ mỗi ngày.
`,

    nhom: () => `
👥 QUẢN LÝ NHÓM (Admin)

/addnhom <id> → Cho phép bot hoạt động ở nhóm
/xoanhom <id> → Gỡ nhóm khỏi danh sách
/xemnhom → Xem danh sách nhóm
/kick → (Reply) mời rời nhóm
/thembanadmin → (Reply) thêm QTV nhóm
/doitennhom <tên> → Đổi tên nhóm
/ghim <nội dung> → Ghim thông báo (/ghim xoa)
/cam → (Reply) cấm dùng lệnh game
/gocam → (Reply) gỡ cấm
/cambot → (Reply) cấm một người dùng bot ở mọi nhóm
/gocambot → (Reply) gỡ cấm toàn bot
/setmoney <tiền> → (Reply) đặt tiền
/addmoney <tiền> → (Reply) cộng tiền
/removemoney <tiền> → (Reply) trừ tiền

👑 OWNER
/admin them → (Reply) gán admin
/admin xoa → (Reply) gỡ admin
/admin list → Danh sách admin
/tatbot → Tắt bot
/batbot → Bật lại bot
`,

    admin: () => `
📢 ADMIN TOOL

/terminal <lệnh> → Chạy lệnh shell
/aiterminal <yêu cầu> → AI tự gõ lệnh terminal
/spam <nội dung> <số lần> → Gửi lặp (tối đa ${CONFIG.SPAM_MAX_COUNT})

🤖 GEMINI
/apigemini <key> → Đổi API key
/modelgemini 2.5 flash → Đổi model (reset để về mặc định)
/promptgemini <nội dung> → Đổi prompt (reset để về mặc định)
/bataichoigame → Bật AI chơi game
/tataichoigame → Tắt AI chơi game
`,

    ota: () => `
📱 XIAOMI OTA

/ota → Kiểm tra bản cập nhật mới
/linktairom → Lấy link tải ROM
/linktairom ru het → Chọn vùng, "het" = đủ host

Bot tự check mỗi ngày và báo bản mới.
Admin: /ota help để xem lệnh cài đặt.
`,

    tienich: () => `
🧰 TIỆN ÍCH

/nhac nhớ mua sữa → Ghi chú cá nhân
/danhsach → Xem ghi chú
/ty gia usd → Tỷ giá ngoại tệ
/thongke → Ai chơi nhiều nhất tuần này
`,
    thaydoi: () => `
📝 CẬP NHẬT 1.5.4

- Thêm /thaydoi với ghi chú ngắn, chỉ giữ bản hiện tại và cập nhật lớn gần nhất.
- Bản lớn 1.5.2: Admin xem CPU/RAM/disk/mạng; /cambot và /gocambot quản lý cấm toàn bot.
`
};

// Bí danh gõ tắt -> tên nhánh
const HELP_ALIASES = {
    thoitiet: "thoitiet", weather: "thoitiet", thoi: "thoitiet",
    tool: "tool", tools: "tool", hengio: "tool",
    ai: "ai", chat: "ai", gemini: "ai",
    kinhte: "kinhte", economy: "kinhte", tien: "kinhte", money: "kinhte",
    shop: "shop", vay: "shop", no: "shop", tuido: "shop",
    nhom: "nhom", group: "nhom", quanly: "nhom",
    admin: "admin",
    ota: "ota", xiaomi: "ota",
    tienich: "tienich", ich: "tienich",
    thaydoi: "thaydoi", changelog: "thaydoi"
};

function help(topic) {

    const key = HELP_ALIASES[String(topic || "").toLowerCase().trim()];

    if (key) {
        return HELP_SECTIONS[key]().trim();
    }

    return `
╔════════════════════╗
      🤖 TOOL BOT
╚════════════════════╝

Gõ /help <mục> để xem chi tiết:

🌤️ /help thoitiet → Thời tiết
🛠️ /help tool → Tool + hẹn giờ
💬 /help ai → Chat AI + rủ AI chơi game
💰 /help kinhte → Kinh tế, profile, bank
🛒 /help shop → Shop + vay nợ
👥 /help nhom → Quản lý nhóm (admin)
📢 /help admin → Admin tool + Gemini
📱 /help ota → Xiaomi OTA
🧰 /help tienich → Ghi chú, tỷ giá, thống kê
📝 /help thaydoi → Lịch sử cập nhật gần đây

🎮 /game → Danh sách game + cách chơi

💡 Ví dụ: /taixiu tai 10000 | /slots 20k
`.trim();
}

// ============================================================
// DANH SÁCH GAME (MỚI) - tách riêng khỏi /help cho gọn
// ============================================================

function gameList() {

    return `
╔════════════════════╗
      🎮 DANH SÁCH GAME
╚════════════════════╝

🎲 MAY RỦI - ĐẶT CƯỢC

/taixiu tai 10000
/taixiu xiu 10000
→ Đoán Tài (tổng 11-17) hay Xỉu (tổng 4-10) từ 3 xúc xắc, thắng ăn x2

/baucua ca 10000
→ Chọn 1 trong 6 con: bau, cua, tom, ca, ga, nai
→ Trúng mấy con giống nhau ăn x mấy lần cược

/xidach 10000
→ Xì dách (Blackjack) rút 2 lá so điểm với bot, thắng x2, ăn 21 x3

/slots 10000
→ Máy slot 3 ô, ra 3 giống nhau ăn to (7️⃣ x10, 💎 x7)

/vongquay 10000  🆕
→ Vòng quay may mắn: từ mất trắng đến x10 số tiền cược

/lucky  🆕 (đã sửa: giờ có phí, không còn free)
→ Trả phí ${formatMoney(CONFIG.LUCKY_COST)} để quay thưởng nhanh
→ Có thể trúng từ 0 đến 200.000đ

/duangua mo
/duaxe mo
→ Mở ván đua ngựa/đua xe cho nhiều người cùng cược (45 giây)
/duangua cuoc <1-4> <tiền>
→ Đặt cược vào ván đang mở
/duangua <1-4> <tiền>
→ Đua nhanh 1 mình, đoán đúng ăn x3

/xoso mua <số lượng>
→ Góp quỹ mua vé xổ số chung, ai trúng ăn cả quỹ (admin quay bằng /xoso quay)

/xocdia chan 10000
/xocdia le 10000  🆕
→ Xóc 4 đĩa đỏ/trắng, cược Chẵn hoặc Lẻ theo số đĩa đỏ, thắng ăn x2

/rutbai 10000  🆕
→ Rút 1 lá bài so với nhà cái, ai cao hơn thắng ăn x2

━━━━━━━━━━━━━━━━━━

⚔️ ĐỐI KHÁNG (PvP)

/thachdau 20000 (trả lời tin nhắn đối thủ)
→ Thách đấu 1 người, tung đồng xu quyết định
→ Người thắng lấy hết cược của cả 2 bên

/caro thach (trả lời tin nhắn đối thủ)
→ Chơi cờ caro (X/O) 2 người, đánh ô bằng /danh <1-9>
/caro huy
→ Huỷ ván caro đang chơi

Rủ AI chơi (tag hoặc reply tin bot, không cần lệnh /):
→ "chơi tài xỉu đoán tài 20k" / "chơi tài xỉu đoán xỉu"
→ "chơi caro" hoặc "chơi x o" rồi /danh <1-9>
→ Admin: /bataichoigame bật, /tataichoigame tắt

/oaq bot [cược]
→ Chơi Ô ăn quan với bot (bot tính nước đi thông minh bằng minimax)
/oaq thach [cược] (trả lời tin nhắn đối thủ)
→ Thách đấu Ô ăn quan với người khác, có thể cược tiền
/oaq danh <ô 1-5> <trai|phai>
→ Đánh 1 nước rải quân
/oaq xem / /oaq anh
→ Xem bàn cờ dạng chữ / dạng ảnh
/oaq huy
→ Xin thua hoặc huỷ ván đang chơi
/oaq luat
→ Xem luật chơi chi tiết

━━━━━━━━━━━━━━━━━━

🧠 GIẢI ĐỐ / KIẾN THỨC (miễn phí chơi)

/quiz
→ Trả lời câu hỏi kiến thức, đúng +20.000đ

/doanchu
→ Đoán từ tiếng Anh bị xáo trộn chữ cái, đúng +15.000đ

/mathgame
→ Giải phép tính nhanh, đúng +15.000đ

/number 50
→ Đoán số bí mật 1-100, đoán càng ít lượt thưởng càng cao

/higher cao
/higher thap
→ Đoán số tiếp theo cao hơn hay thấp hơn số hiện tại

━━━━━━━━━━━━━━━━━━

🎣 CÓ THỂ CƯỢC TIỀN HOẶC CHƠI FREE

/dice
→ Tung 3 xúc xắc lấy EXP (miễn phí)
/dice chan 10000
/dice le 10000  🆕
→ Cược Chẵn/Lẻ theo tổng 3 xúc xắc, thắng ăn x2

/coin
→ Tung đồng xu cho vui (miễn phí)
/coin ngua 10000
/coin sap 10000  🆕
→ Cược Ngửa/Sấp, thắng ăn x2 tiền cược

/rps keo | bua | bao
→ Kéo Búa Bao với bot, thắng +5.000đ, thua -2.500đ (miễn phí)
/rps keo 10000  🆕
→ Cược thắng nhận x2; thắng liên tiếp tăng x3, x4...; thua liên tiếp trừ x1.5, x2.5...

/fishing
→ Câu cá ngẫu nhiên, nhận 5.000 - 100.000đ
→ 🆕 Nghỉ ${Math.round(CONFIG.FISHING_COOLDOWN_MS / 60000)} phút mới câu lại được (trước đây spam vô hạn)

/hunt
→ Đi săn kho báu, có thể được to hoặc mất tiền
→ 🆕 Nghỉ ${Math.round(CONFIG.HUNT_COOLDOWN_MS / 60000)} phút mới đi săn lại được (trước đây spam vô hạn)

/work
→ Đi làm kiếm 10.000 - 60.000đ
→ Nghỉ ${Math.round(CONFIG.WORK_COOLDOWN_MS / 60000)} phút mới đi làm lại được (trước đây spam vô hạn)

━━━━━━━━━━━━━━━━━━

💵 GÕ TIỀN KIỂU TẮT

Mọi lệnh cược tiền giờ hiểu luôn kiểu viết tắt:
15tr = 15.000.000 | 20k = 20.000 | 500k = 500.000
Ví dụ: /taixiu tai 15tr   hoặc   /slots 20k
🔥 ALL-IN: gõ "all" thay cho số tiền ở MỌI lệnh liên quan tới tiền
   ví dụ: /taixiu tai all, /bank gui all, /bank rut all, /give all, /tra all, /vay all

━━━━━━━━━━━━━━━━━━

🎉 GAME VUI MỚI

/crash <cược> [mức rút]
→ Máy bay: rút ở mức x2, x5... Bay qua mức đó là thắng, nổ trước là thua

/trom (trả lời tin nhắn người khác)
→ Trộm tiền người chơi khác (40% thành công, thất bại phải đền). Nghỉ 20 phút

/nhat
→ Nhặt túi tiền ngẫu nhiên rơi trong nhóm (ai nhanh tay thì được)

/tuido
→ Xem cấp đồ nghề, khiên chống trộm

/shop
→ Nâng cấp cần câu / đồ nghề / dụng cụ săn, mua khiên chống trộm

━━━━━━━━━━━━━━━━━━

🏅 SỰ KIỆN & THÀNH TỰU

/boss
→ Xem boss thế giới (xuất hiện ngẫu nhiên, cả nhóm cùng đánh)
/danhboss
→ Ra đòn (nghỉ 60 giây). Hạ boss: chia thưởng theo sát thương, người kết liễu +20%

/thanhtich
→ Bộ sưu tập thành tựu, mở khoá là nhận thưởng

/hu
→ Xem hũ jackpot của /slots (thua góp 5%, 3 con 7️⃣ nổ hũ)

━━━━━━━━━━━━━━━━━━

📋 Đừng quên /nhiemvu mỗi ngày để nhận thêm thưởng, và /lichsu để xem lại lịch sử giao dịch.
`;
}

// ============================================================
// CALCULATOR
// ============================================================

function calculator(expression) {

    expression =
        expression.replace(
            /[^0-9+\-*/().% ]/g,
            ""
        );

    if (!expression) {
        return "❌ Biểu thức không hợp lệ.";
    }

    // BUGFIX: chặn các biểu thức quá dài / nhiều dấu ngoặc để tránh treo máy
    if (expression.length > 100) {
        return "❌ Biểu thức quá dài.";
    }

    try {

        const result =
            Function(
                `"use strict"; return (${expression})`
            )();

        if (!Number.isFinite(result)) {
            return "❌ Kết quả không hợp lệ.";
        }

        return (
            `🧮 ${expression}\n\n` +
            `= ${result}`
        );

    } catch {

        return "❌ Không thể tính biểu thức.";
    }
}

// ============================================================
// RANDOM
// ============================================================

function randomCommand(args) {

    if (!args.length) {

        return (
            `🎲 RANDOM\n\n` +
            `Số ngẫu nhiên: ${rand(1, 100)}`
        );
    }

    let min = 1;
    let max = 100;

    if (args.length >= 2) {

        min = Number(args[0]);
        max = Number(args[1]);

    } else {

        max = Number(args[0]);
    }

    if (
        !Number.isFinite(min) ||
        !Number.isFinite(max)
    ) {
        return "❌ Số không hợp lệ.";
    }

    if (min > max) {
        [min, max] = [max, min];
    }

    return (
        `🎲 RANDOM\n\n` +
        `Khoảng: ${min} → ${max}\n` +
        `🎯 Kết quả: ${rand(min, max)}`
    );
}

// ============================================================
// DICE
// ============================================================

function diceGame__orig(user, args) {

    const a = rand(1, 6);
    const b = rand(1, 6);
    const c = rand(1, 6);

    const total = a + b + c;
    const isEven = total % 2 === 0;

    // FIX (MỚI): giờ có thể cược Chẵn/Lẻ trên tổng 3 xúc xắc,
    // không cược thì chơi như cũ (chỉ lấy EXP)
    const choice = args?.[0]?.toLowerCase();

    if (choice === "chan" || choice === "le") {

        const bet = parseAmount(args[1]);

        if (!Number.isFinite(bet) || bet <= 0) {
            return "❌ Dùng: /dice chan <tiền cược> hoặc /dice le <tiền cược>";
        }

        if (!canUseBet(user, bet)) {
            return `💸 Không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
        }

        const won =
            (choice === "chan" && isEven) ||
            (choice === "le" && !isEven);

        // 50/50: thắng ăn x2 tiền cược, thua mất đúng số đã cược
        const profit = won ? bet * 2 : -bet;

        addCoins(user, profit);

        user.stats.games++;

        if (won) {
            user.stats.wins++;
        } else {
            user.stats.losses++;
        }

        addExp(user, 25);

        saveDB();

        return (
            `🎲 XÚC XẮC CHẴN/LẺ\n\n` +
            `[ ${a} ] [ ${b} ] [ ${c} ]\n\n` +
            `Tổng: ${total} (${isEven ? "CHẴN" : "LẺ"})\n\n` +
            `${won ? "🎉 THẮNG x2" : "💀 THUA"} ${formatMoneySigned(profit)}\n` +
            `💰 Số dư: ${formatMoney(user.coins)}`
        );
    }

    user.stats.games++;

    addExp(user, 20);

    saveDB();

    return (
        `🎲 XÚC XẮC\n\n` +
        `[ ${a} ] [ ${b} ] [ ${c} ]\n\n` +
        `Tổng: ${total}\n` +
        `⭐ +${Math.round(20 * expMultiplier(user))} EXP\n\n` +
        `💡 Mẹo: /dice chan <tiền> hoặc /dice le <tiền> để cược`
    );
}

// ============================================================
// COIN
// ============================================================

function coinGame__orig(user, args) {

    const isHeads = Math.random() < 0.5;
    const result = isHeads ? "🪙 NGỬA" : "🪙 SẤP";

    // FIX (MỚI): giờ có thể cược Ngửa/Sấp, không cược thì chỉ tung cho vui
    const choice = args?.[0]?.toLowerCase();

    if (choice === "ngua" || choice === "sap") {

        const bet = parseAmount(args[1]);

        if (!Number.isFinite(bet) || bet <= 0) {
            return "❌ Dùng: /coin ngua <tiền cược> hoặc /coin sap <tiền cược>";
        }

        if (!canUseBet(user, bet)) {
            return `💸 Không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
        }

        const won =
            (choice === "ngua" && isHeads) ||
            (choice === "sap" && !isHeads);

        // 50/50: thắng ăn x2 tiền cược, thua mất đúng số đã cược
        const profit = won ? bet * 2 : -bet;

        addCoins(user, profit);

        user.stats.games++;

        if (won) {
            user.stats.wins++;
        } else {
            user.stats.losses++;
        }

        addExp(user, 20);

        saveDB();

        return (
            `🪙 TUNG ĐỒNG XU\n\n` +
            `${result}\n\n` +
            `${won ? "🎉 THẮNG x2" : "💀 THUA"} ${formatMoneySigned(profit)}\n` +
            `💰 Số dư: ${formatMoney(user.coins)}`
        );
    }

    return (
        `🪙 TUNG ĐỒNG XU\n\n` +
        `${result}\n\n` +
        `💡 Mẹo: /coin ngua <tiền> hoặc /coin sap <tiền> để cược`
    );
}

// ============================================================
// RPS
// ============================================================

function rpsGame__orig(user, choice, betArg) {

    const choices = [
        "keo",
        "bua",
        "bao"
    ];

    if (!choices.includes(choice)) {

        return (
            `❌ Chọn:\n\n` +
            `/rps keo [tiền cược]\n` +
            `/rps bua [tiền cược]\n` +
            `/rps bao [tiền cược]`
        );
    }

    // Chơi không cược vẫn giữ mức thưởng/phạt cố định như trước.
    let bet = null;
    let winMultiplier = 0;
    let lossMultiplier = 0;

    if (betArg !== undefined) {

        bet = parseAmount(betArg);

        if (!Number.isFinite(bet) || bet <= 0) {
            return "❌ Số tiền cược không hợp lệ.";
        }

        winMultiplier = 2 + user.rps.winStreak;
        lossMultiplier = 1.5 + user.rps.lossStreak;
        const maxLoss = Math.round(bet * lossMultiplier);

        if (!canUseBet(user, maxLoss)) {
            return `💸 Cần ít nhất ${formatMoney(maxLoss)} để đủ trả mức thua có thể xảy ra. Số dư: ${formatMoney(user.coins)}`;
        }
    }

    const bot =
        choices[rand(0, 2)];

    let result;
    let profit = 0;

    if (choice === bot) {

        result = "🤝 HÒA";
        profit = 0;
        if (bet !== null) {
            user.rps.winStreak = 0;
            user.rps.lossStreak = 0;
        }

    } else if (
        (choice === "keo" && bot === "bao") ||
        (choice === "bua" && bot === "keo") ||
        (choice === "bao" && bot === "bua")
    ) {

        result = "🎉 BẠN THẮNG";
        profit = bet !== null ? Math.round(bet * winMultiplier) : 5000;

        addCoins(user, profit);
        user.stats.wins++;

        if (bet !== null) {
            user.rps.winStreak++;
            user.rps.lossStreak = 0;
        }

    } else {

        result = "💀 BẠN THUA";
        profit = bet !== null ? -Math.round(bet * lossMultiplier) : -2500;

        addCoins(user, profit);
        user.stats.losses++;

        if (bet !== null) {
            user.rps.lossStreak++;
            user.rps.winStreak = 0;
        }
    }

    user.stats.games++;

    addExp(user, 25);

    saveDB();

    return (
        `✊ KÉO BÚA BAO\n\n` +
        `👤 Bạn: ${choice}${bet !== null ? ` (cược ${formatMoney(bet)})` : ""}\n` +
        `🤖 Bot: ${bot}\n\n` +
        `${bet !== null && profit !== 0 ? `📈 Hệ số: x${profit > 0 ? winMultiplier : lossMultiplier}\n` : ""}` +
        `${result}${profit !== 0 ? `\n💰 ${formatMoneySigned(profit)}` : ""}\n\n` +
        `${bet !== null ? `🔥 Chuỗi thắng: ${user.rps.winStreak} | Chuỗi thua: ${user.rps.lossStreak}\n` : ""}` +
        `💰 Số dư: ${formatMoney(user.coins)}\n` +
        `⭐ EXP: ${user.exp}/${requiredExp(user.level)}`
    );
}

// ============================================================
// TÀI XỈU
// ============================================================

function taiXiu__orig(user, args) {

    if (!args.length) {

        return (
            `🎲 TÀI XỈU\n\n` +
            `/taixiu tai 10000\n` +
            `/taixiu xiu 10000\n\n` +
            `Tài = 11 → 17\n` +
            `Xỉu = 4 → 10`
        );
    }

    const betType =
        args[0].toLowerCase();

    const amount =
        parseAmount(args[1]);

    if (
        betType !== "tai" &&
        betType !== "xiu"
    ) {
        return "❌ Chọn tai hoặc xiu.";
    }

    if (
        !Number.isFinite(amount) ||
        amount <= 0
    ) {
        return "❌ Số tiền cược không hợp lệ.";
    }

    if (!canUseBet(user, amount)) {
        return `💸 Bạn không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
    }

    const a = rand(1, 6);
    const b = rand(1, 6);
    const c = rand(1, 6);

    const total =
        a + b + c;

    const result =
        total >= 11
            ? "tai"
            : "xiu";

    user.stats.games++;

    if (betType === result) {

        const profit = amount * 2;

        addCoins(user, profit);

        user.stats.wins++;

        addExp(user, 50);

        saveDB();

        return (
            `🎲 TÀI XỈU\n\n` +
            `🎲 [${a}] [${b}] [${c}]\n\n` +
            `Tổng: ${total}\n` +
            `Kết quả: ${result.toUpperCase()}\n\n` +
            `🎉 THẮNG x2 ${formatMoneySigned(profit)}\n` +
            `💰 Số dư: ${formatMoney(user.coins)}`
        );

    } else {

        addCoins(user, -amount);

        user.stats.losses++;

        addExp(user, 20);

        saveDB();

        return (
            `🎲 TÀI XỈU\n\n` +
            `🎲 [${a}] [${b}] [${c}]\n\n` +
            `Tổng: ${total}\n` +
            `Kết quả: ${result.toUpperCase()}\n\n` +
            `💀 THUA ${formatMoneySigned(-amount)}\n` +
            `💰 Số dư: ${formatMoney(user.coins)}`
        );
    }
}

// ============================================================
// BẦU CUA TÔM CÁ (MỚI)
// ============================================================

const BAUCUA_SYMBOLS = {
    bau: "🍐 Bầu",
    cua: "🦀 Cua",
    tom: "🦐 Tôm",
    ca: "🐟 Cá",
    ga: "🐓 Gà",
    nai: "🦌 Nai"
};

function baucua__orig(user, args) {

    const keys = Object.keys(BAUCUA_SYMBOLS);

    if (!args.length) {

        return (
            `🎡 BẦU CUA TÔM CÁ\n\n` +
            `Chọn: bau, cua, tom, ca, ga, nai\n\n` +
            `Ví dụ:\n` +
            `/baucua ca 10000\n\n` +
            `🍐 Bầu  🦀 Cua  🦐 Tôm\n` +
            `🐟 Cá   🐓 Gà   🦌 Nai`
        );
    }

    const choice = args[0].toLowerCase();
    const amount = parseAmount(args[1]);

    if (!keys.includes(choice)) {
        return "❌ Chọn 1 trong: bau, cua, tom, ca, ga, nai";
    }

    if (!Number.isFinite(amount) || amount <= 0) {
        return "❌ Số tiền cược không hợp lệ.";
    }

    if (!canUseBet(user, amount)) {
        return `💸 Bạn không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
    }

    const dice = [
        pick(keys),
        pick(keys),
        pick(keys)
    ];

    const matches =
        dice.filter(d => d === choice).length;

    user.stats.games++;

    const diceDisplay =
        dice.map(d => BAUCUA_SYMBOLS[d]).join(" | ");

    if (matches > 0) {

        // Thắng: được x1/x2/x3 tiền cược tùy số lần trúng
        const profit = amount * (matches + 1);

        addCoins(user, profit);

        user.stats.wins++;

        addExp(user, 30 * matches);

        saveDB();

        return (
            `🎡 BẦU CUA TÔM CÁ\n\n` +
            `${diceDisplay}\n\n` +
            `Bạn chọn: ${BAUCUA_SYMBOLS[choice]}\n` +
            `Trúng ${matches} lần!\n\n` +
            `🎉 THẮNG ${formatMoneySigned(profit)}\n` +
            `💰 Số dư: ${formatMoney(user.coins)}`
        );
    }

    addCoins(user, -amount);

    user.stats.losses++;

    addExp(user, 15);

    saveDB();

    return (
        `🎡 BẦU CUA TÔM CÁ\n\n` +
        `${diceDisplay}\n\n` +
        `Bạn chọn: ${BAUCUA_SYMBOLS[choice]}\n` +
        `Không trúng lần nào.\n\n` +
        `💀 THUA ${formatMoneySigned(-amount)}\n` +
        `💰 Số dư: ${formatMoney(user.coins)}`
    );
}

// ============================================================
// NUMBER GUESS
// ============================================================

const numberGames = {};

function numberGame(user, senderID, args) {

    if (!numberGames[senderID]) {

        const secret =
            rand(1, 100);

        numberGames[senderID] = {
            secret,
            attempts: 0
        };

        return (
            `🔢 ĐOÁN SỐ\n\n` +
            `Bot đã chọn một số từ 1 → 100.\n\n` +
            `Hãy đoán bằng:\n` +
            `/number 50`
        );
    }

    const guess =
        Number(args[0]);

    if (
        !Number.isInteger(guess) ||
        guess < 1 ||
        guess > 100
    ) {
        return "❌ Nhập số từ 1 → 100.";
    }

    const game =
        numberGames[senderID];

    game.attempts++;

    if (guess === game.secret) {

        delete numberGames[senderID];

        const reward =
            Math.max(
                5000,
                30000 - game.attempts * 3000
            );

        addCoins(user, reward);
        addExp(user, 100);

        user.stats.wins++;

        saveDB();

        return (
            `🎉 CHÍNH XÁC!\n\n` +
            `🔢 Số: ${guess}\n` +
            `🎯 Lượt đoán: ${game.attempts}\n\n` +
            `💰 ${formatMoneySigned(reward)}\n` +
            `⭐ +${Math.round(100 * expMultiplier(user))} EXP`
        );
    }

    if (guess < game.secret) {

        return (
            `❌ Chưa đúng.\n\n` +
            `📈 Số bí mật LỚN HƠN ${guess}`
        );
    }

    return (
        `❌ Chưa đúng.\n\n` +
        `📉 Số bí mật NHỎ HƠN ${guess}`
    );
}

// ============================================================
// MATH GAME
// ============================================================

const mathGames = {};

function createMathGame(user, senderID) {

    const a = rand(1, 20);
    const b = rand(1, 20);

    const operators = ["+", "-", "*"];

    const op =
        operators[rand(0, 2)];

    let answer;

    if (op === "+")
        answer = a + b;

    if (op === "-")
        answer = a - b;

    if (op === "*")
        answer = a * b;

    mathGames[senderID] = {
        answer
    };

    return (
        `🧮 MATH GAME\n\n` +
        `Tính:\n\n` +
        `👉 ${a} ${op} ${b} = ?\n\n` +
        `Trả lời bằng:\n` +
        `/mathgame <đáp án>`
    );
}

function mathGame(user, senderID, args) {

    if (!mathGames[senderID]) {

        return createMathGame(
            user,
            senderID
        );
    }

    const answer =
        Number(args[0]);

    const game =
        mathGames[senderID];

    if (answer === game.answer) {

        delete mathGames[senderID];

        addCoins(user, 15000);
        addExp(user, 80);

        user.stats.wins++;

        saveDB();

        return (
            `🎉 CHÍNH XÁC!\n\n` +
            `💰 +15.000 đồng\n` +
            `⭐ +${Math.round(80 * expMultiplier(user))} EXP`
        );
    }

    return "❌ Sai rồi 😈 (gõ /mathgame <đáp án> để thử lại)";
}

// ============================================================
// QUIZ TRẮC NGHIỆM (MỚI)
// ============================================================

const QUIZ_BANK = [
    { q: "Thủ đô của Việt Nam là gì?", a: ["ha noi", "hà nội"] },
    { q: "1 + 1 x 2 bằng mấy?", a: ["3"] },
    { q: "Hành tinh nào gần Mặt Trời nhất?", a: ["sao thuy", "sao thủy"] },
    { q: "Con vật nào được mệnh danh là chúa sơn lâm?", a: ["su tu", "sư tử"] },
    { q: "Việt Nam có bao nhiêu tỉnh thành (2024, trước sáp nhập)?", a: ["63"] },
    { q: "Ngôn ngữ lập trình nào có logo là con báo? (gợi ý: viết web)", a: ["javascript", "js"] },
    { q: "Sông dài nhất Việt Nam là sông nào?", a: ["song dong nai", "sông đồng nai", "dong nai"] },
    { q: "1 giờ có bao nhiêu phút?", a: ["60"] },
    { q: "Đại dương lớn nhất thế giới là gì?", a: ["thai binh duong", "thái bình dương"] },
    { q: "Ai là tác giả bài thơ 'Nam quốc sơn hà'? (tương truyền)", a: ["ly thuong kiet", "lý thường kiệt"] }
];

const quizGames = {};

function normalizeText(text) {
    return String(text)
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();
}

function quizGame(user, senderID, args) {

    if (!quizGames[senderID]) {

        const item = pick(QUIZ_BANK);

        quizGames[senderID] = {
            answers: item.a.map(normalizeText)
        };

        return (
            `🧠 QUIZ\n\n` +
            `❓ ${item.q}\n\n` +
            `Trả lời bằng:\n` +
            `/quiz <đáp án>`
        );
    }

    if (!args.length) {
        return "❌ Nhập đáp án: /quiz <đáp án>";
    }

    const game = quizGames[senderID];

    const guess = normalizeText(args.join(" "));

    if (game.answers.includes(guess)) {

        delete quizGames[senderID];

        addCoins(user, 20000);
        addExp(user, 90);

        user.stats.wins++;

        saveDB();

        return (
            `🎉 CHÍNH XÁC!\n\n` +
            `💰 +20.000 đồng\n` +
            `⭐ +${Math.round(90 * expMultiplier(user))} EXP`
        );
    }

    return "❌ Sai rồi! Thử lại: /quiz <đáp án>";
}

// ============================================================
// ĐOÁN TỪ BỊ XÁO TRỘN (MỚI)
// ============================================================

const WORD_BANK = [
    "messenger", "chatbot", "vietnam", "internet", "robot",
    "facebook", "keyboard", "computer", "smartphone", "banana",
    "coffee", "camera", "guitar", "pizza", "elephant"
];

const scrambleGames = {};

function scrambleWord(word) {

    let letters = word.split("");

    // Đảm bảo kết quả xáo trộn khác từ gốc
    let shuffled = word;

    for (let i = 0; i < 20 && shuffled === word; i++) {

        letters = [...word.split("")];

        for (let j = letters.length - 1; j > 0; j--) {
            const k = rand(0, j);
            [letters[j], letters[k]] = [letters[k], letters[j]];
        }

        shuffled = letters.join("");
    }

    return shuffled;
}

function scrambleGame(user, senderID, args) {

    if (!scrambleGames[senderID]) {

        const word = pick(WORD_BANK);

        scrambleGames[senderID] = {
            word
        };

        return (
            `🔤 ĐOÁN TỪ\n\n` +
            `Sắp xếp lại các chữ cái sau:\n\n` +
            `👉 ${scrambleWord(word).toUpperCase()}\n\n` +
            `Trả lời bằng:\n` +
            `/doanchu <từ>`
        );
    }

    if (!args.length) {
        return "❌ Nhập đáp án: /doanchu <từ>";
    }

    const game = scrambleGames[senderID];

    const guess = normalizeText(args.join(""));

    if (guess === game.word) {

        delete scrambleGames[senderID];

        addCoins(user, 15000);
        addExp(user, 70);

        user.stats.wins++;

        saveDB();

        return (
            `🎉 CHÍNH XÁC! Từ đúng là "${game.word.toUpperCase()}"\n\n` +
            `💰 +15.000 đồng\n` +
            `⭐ +${Math.round(70 * expMultiplier(user))} EXP`
        );
    }

    return "❌ Sai rồi! Thử lại: /doanchu <từ>";
}

// ============================================================
// HIGHER / LOWER
// ============================================================

const higherGames = {};

function higherGame(user, senderID, args) {

    if (!higherGames[senderID]) {

        const current =
            rand(1, 100);

        higherGames[senderID] = {
            current
        };

        return (
            `📈 HIGHER / LOWER\n\n` +
            `Số hiện tại: ${current}\n\n` +
            `Số tiếp theo sẽ:\n` +
            `/higher cao\n` +
            `/higher thap`
        );
    }

    const choice =
        args[0]?.toLowerCase();

    if (
        choice !== "cao" &&
        choice !== "thap"
    ) {
        return "❌ Chọn cao hoặc thap.";
    }

    const game =
        higherGames[senderID];

    const next =
        rand(1, 100);

    const isHigher =
        next > game.current;

    const correct =
        (choice === "cao" && isHigher) ||
        (choice === "thap" && !isHigher);

    delete higherGames[senderID];

    if (correct) {

        addCoins(user, 10000);
        addExp(user, 50);

        user.stats.wins++;

        saveDB();

        return (
            `📈 HIGHER / LOWER\n\n` +
            `Trước: ${game.current}\n` +
            `Sau: ${next}\n\n` +
            `🎉 ĐÚNG!\n` +
            `💰 +10.000 đồng`
        );
    }

    addCoins(user, -5000);
    user.stats.losses++;

    saveDB();

    return (
        `📉 SAI!\n\n` +
        `Trước: ${game.current}\n` +
        `Sau: ${next}\n\n` +
        `💀 -5.000 đồng`
    );
}

// ============================================================
// LUCKY (SỬA) - giờ phải trả phí vé mới được quay,
// tránh việc ai cũng free farm tiền vô hạn
// ============================================================

const LUCKY_REWARDS = [
    0,
    5000,
    10000,
    20000,
    50000,
    100000,
    200000
];

function lucky(user) {

    const cost = CONFIG.LUCKY_COST;

    if (!canUseBet(user, cost)) {
        return (
            `🎰 LUCKY\n\n` +
            `❌ Bạn cần ${formatMoney(cost)} để mua vé quay.\n` +
            `💵 Số dư: ${formatMoney(user.coins)}`
        );
    }

    addCoins(user, -cost);

    const reward = pick(LUCKY_REWARDS);
    const profit = reward - cost;

    addCoins(user, reward);
    addExp(user, 20);

    saveDB();

    if (reward === 0) {

        return (
            `🎰 LUCKY\n\n` +
            `🎟️ Vé: ${formatMoney(cost)}\n\n` +
            `💀 Không trúng gì. Chúc may mắn lần sau!\n\n` +
            `💰 ${formatMoneySigned(-cost)}\n` +
            `💵 Số dư: ${formatMoney(user.coins)}`
        );
    }

    return (
        `🎰 LUCKY\n\n` +
        `🎟️ Vé: ${formatMoney(cost)}\n\n` +
        `🎉 Bạn trúng: ${formatMoney(reward)}\n\n` +
        `💰 ${formatMoneySigned(profit)}\n` +
        `💵 Số dư: ${formatMoney(user.coins)}`
    );
}

// ============================================================
// LUCKY BOX — mua bằng tiền ảo, giới hạn một hộp mỗi ngày Việt Nam
// ============================================================

const LUCKY_BOX_REWARDS = [
    { coins: 0, weight: 20 },
    { coins: 25000, weight: 35 },
    { coins: 50000, weight: 25 },
    { coins: 100000, weight: 15 },
    { coins: 250000, weight: 4 },
    { coins: 500000, weight: 1 }
];

function buyLuckyBox(user) {
    const today = vietnamDateKey();
    const cost = CONFIG.LUCKY_BOX_COST;

    if (user.luckyBoxDate === today) {
        return `🎁 Hôm nay bạn đã mua Lucky Box rồi. Hộp tiếp theo mở sau 00:00 ngày mai (giờ Việt Nam).`;
    }

    if (user.coins < cost) {
        return `💸 Lucky Box giá ${formatMoney(cost)} tiền ảo. Bạn đang có ${formatMoney(user.coins)}.`;
    }

    const totalWeight = LUCKY_BOX_REWARDS.reduce((sum, reward) => sum + reward.weight, 0);
    let roll = rand(1, totalWeight);
    let reward = LUCKY_BOX_REWARDS[0];
    for (const entry of LUCKY_BOX_REWARDS) {
        roll -= entry.weight;
        if (roll <= 0) {
            reward = entry;
            break;
        }
    }

    user.luckyBoxDate = today;
    addCoins(user, -cost);
    addCoins(user, reward.coins);
    const net = reward.coins - cost;
    addHistory(user, `Mua Lucky Box (-${formatMoney(cost)}, thưởng ${formatMoney(reward.coins)})`);
    saveDB();

    return (
        `🎁 LUCKY BOX (${today})\n\n` +
        `💸 Giá: ${formatMoney(cost)} tiền ảo\n` +
        `🎉 Thưởng: ${formatMoney(reward.coins)}\n` +
        `💰 ${formatMoneySigned(net)}\n` +
        `💵 Số dư: ${formatMoney(user.coins)}\n\n` +
        `Bạn đã dùng lượt hôm nay; lượt mới lúc 00:00 giờ Việt Nam.`
    );
}

// ============================================================
// VÒNG QUAY MAY MẮN (MỚI) - game may rủi có cược, nhiều mức thưởng
// ============================================================

const WHEEL_SEGMENTS = [
    { label: "💀 Mất trắng", mult: 0 },
    { label: "🔻 x0.5", mult: 0.5 },
    { label: "➖ Hòa vốn", mult: 1 },
    { label: "🔺 x1.5", mult: 1.5 },
    { label: "⭐ x2", mult: 2 },
    { label: "💎 x3", mult: 3 },
    { label: "🎉 x5", mult: 5 },
    { label: "👑 x10", mult: 10 }
];

function wheelGame(user, args) {

    const bet = parseAmount(args[0]);

    if (!Number.isFinite(bet) || bet <= 0) {
        return "❌ Dùng: /vongquay <tiền cược>";
    }

    if (!canUseBet(user, bet)) {
        return `💸 Không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
    }

    const segment = pick(WHEEL_SEGMENTS);

    const payout = Math.round(bet * segment.mult);
    const profit = payout - bet;

    addCoins(user, profit);

    user.stats.games++;

    if (profit > 0) {
        user.stats.wins++;
    } else if (profit < 0) {
        user.stats.losses++;
    }

    addExp(user, 30);

    saveDB();

    return (
        `🎡 VÒNG QUAY MAY MẮN\n\n` +
        `💰 Cược: ${formatMoney(bet)}\n` +
        `🎯 Kim chỉ dừng ở: ${segment.label}\n\n` +
        `💰 ${formatMoneySigned(profit)}\n` +
        `💵 Số dư: ${formatMoney(user.coins)}`
    );
}

// ============================================================
// THÁCH ĐẤU PVP (MỚI) - 2 người chơi cược, tung đồng xu quyết định
// ============================================================

function duelGame(user, event, args) {

    const amount = parseAmount(args[0]);

    if (!Number.isFinite(amount) || amount <= 0) {
        return "❌ Dùng: (trả lời tin nhắn đối thủ) /thachdau <tiền cược>";
    }

    const senderID = event.senderID || "unknown";
    const targetID = event.messageReply?.senderID;

    if (!targetID) {
        return "❌ Bạn cần TRẢ LỜI (reply) tin nhắn của đối thủ để thách đấu.";
    }

    if (targetID === senderID) {
        return "❌ Không thể tự thách đấu chính mình.";
    }

    if (!canUseBet(user, amount)) {
        return `💸 Bạn không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
    }

    const targetName =
        event.messageReply?.senderName || "Người chơi";

    const target = getUser(targetID, targetName);

    if (!canUseBet(target, amount)) {
        return `❌ ${target.name} không đủ tiền để nhận cược này (có ${formatMoney(target.coins)}).`;
    }

    const challengerWins = Math.random() < 0.5;

    const winner = challengerWins ? user : target;
    const loser = challengerWins ? target : user;

    addCoins(winner, amount);
    addCoins(loser, -amount);

    winner.stats.games++;
    winner.stats.wins++;

    loser.stats.games++;
    loser.stats.losses++;

    addExp(winner, 60);
    addExp(loser, 15);

    addHistory(winner, `Thắng thách đấu ${formatMoney(amount)} với ${loser.name}`);
    addHistory(loser, `Thua thách đấu ${formatMoney(amount)} với ${winner.name}`);

    saveDB();

    return (
        `⚔️ THÁCH ĐẤU\n\n` +
        `👤 ${user.name}  🆚  ${target.name}\n` +
        `💰 Cược: ${formatMoney(amount)}\n\n` +
        `🪙 ${challengerWins ? "NGỬA" : "SẤP"}!\n\n` +
        `🏆 ${winner.name} THẮNG ${formatMoneySigned(amount)}\n` +
        `💀 ${loser.name} THUA ${formatMoneySigned(-amount)}`
    );
}

// ============================================================
// SLOTS
// ============================================================

function slots__orig(user, args) {

    let bet =
        args.length ? parseAmount(args[0]) : 10000;

    if (
        !Number.isFinite(bet) ||
        bet <= 0
    ) {
        return "❌ Cược không hợp lệ.";
    }

    if (!canUseBet(user, bet)) {
        return `💸 Không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
    }

    const symbols = [
        "🍒",
        "🍋",
        "🍊",
        "⭐",
        "💎",
        "7️⃣"
    ];

    const a = pick(symbols);
    const b = pick(symbols);
    const c = pick(symbols);

    let multiplier = 0;

    if (a === b && b === c) {

        if (a === "7️⃣") {
            multiplier = 10;
        } else if (a === "💎") {
            multiplier = 7;
        } else {
            multiplier = 5;
        }

    } else if (
        a === b ||
        b === c ||
        a === c
    ) {

        multiplier = 2;
    }

    const profit =
        bet * multiplier - bet;

    addCoins(user, profit);

    user.stats.games++;

    if (profit > 0) {
        user.stats.wins++;
    } else {
        user.stats.losses++;
    }

    addExp(user, 30);

    saveDB();

    return (
        `🎰 SLOTS\n\n` +
        `${a} | ${b} | ${c}\n\n` +
        (
            multiplier
                ? `🎉 x${multiplier}\n💰 ${formatMoneySigned(profit)}`
                : `💀 Không trúng\n💰 ${formatMoneySigned(-bet)}`
        ) +
        `\n\n💵 Số dư: ${formatMoney(user.coins)}`
    );
}

// ============================================================
// FISHING
// ============================================================

function fishing__orig(user) {

    // FIX: /fishing trước đây không giới hạn, spam là farm tiền vô hạn.
    // Giờ có thời gian nghỉ giữa 2 lần câu.
    const now = Date.now();
    const cooldown = CONFIG.FISHING_COOLDOWN_MS;

    if (now - user.fishing.last < cooldown) {

        const remain = cooldown - (now - user.fishing.last);
        const minutes = Math.floor(remain / 60000);
        const seconds = Math.floor((remain % 60000) / 1000);

        return (
            `🎣 CÂU CÁ\n\n` +
            `Cá chưa kịp cắn câu lại đâu, từ từ đã!\n\n` +
            `⏳ Còn ${minutes} phút ${seconds} giây`
        );
    }

    const fishes = [
        ["🐟 Cá nhỏ", 5000],
        ["🐠 Cá nhiệt đới", 10000],
        ["🐡 Cá nóc", 15000],
        ["🦑 Mực", 20000],
        ["🦈 Cá mập", 50000],
        ["🐋 Cá voi", 100000]
    ];

    const fish = pick(fishes);
    const gearLevel = user.shop?.gear?.fishing || 0;
    const reward = Math.round(fish[1] * (1 + gearLevel * 0.1));

    addCoins(user, reward);
    addExp(user, 50);

    user.fishing.last = now;

    saveDB();

    return (
        `🎣 CÂU CÁ\n\n` +
        `Bạn câu được ${fish[0]}!\n\n` +
        `💰 ${formatMoneySigned(reward)}\n` +
        `⭐ +${Math.round(50 * expMultiplier(user))} EXP\n\n` +
        `${gearLevel > 0 ? `🧰 Dụng cụ cấp ${gearLevel}: +${gearLevel * 10}%\n` : ""}` +
        `⏳ Nghỉ ${Math.round(cooldown / 60000)} phút mới câu lại được`
    );
}

// ============================================================
// HUNT
// ============================================================

function hunt__orig(user) {

    // FIX: /hunt trước đây không giới hạn, spam là farm tiền vô hạn.
    const now = Date.now();
    const cooldown = CONFIG.HUNT_COOLDOWN_MS;

    if (now - user.hunt.last < cooldown) {

        const remain = cooldown - (now - user.hunt.last);
        const minutes = Math.floor(remain / 60000);
        const seconds = Math.floor((remain % 60000) / 1000);

        return (
            `🏹 SĂN KHO BÁU\n\n` +
            `Bạn vừa đi săn xong, cần hồi sức!\n\n` +
            `⏳ Còn ${minutes} phút ${seconds} giây`
        );
    }

    const events = [
        ["💎 Tìm thấy kim cương!", 100000],
        ["🪙 Tìm thấy túi vàng!", 50000],
        ["💰 Tìm thấy tiền!", 20000],
        ["🕳️ Rơi xuống hố!", -20000],
        ["🐺 Bị sói đuổi!", -10000],
        ["🌳 Không tìm thấy gì.", 0]
    ];

    const event = pick(events);
    const gearLevel = user.shop?.gear?.hunt || 0;
    const reward = event[1] > 0
        ? Math.round(event[1] * (1 + gearLevel * 0.1))
        : event[1];

    addCoins(user, reward);

    addExp(user, 40);

    user.hunt.last = now;

    saveDB();

    return (
        `🏹 SĂN KHO BÁU\n\n` +
        `${event[0]}\n\n` +
        `💰 ${formatMoneySigned(reward)}\n` +
        `${gearLevel > 0 && reward > 0 ? `🗡️ Vũ khí cấp ${gearLevel}: +${gearLevel * 10}%\n\n` : "\n"}` +
        `⏳ Nghỉ ${Math.round(cooldown / 60000)} phút mới đi săn lại được`
    );
}

// ============================================================
// WORK (SỬA) - thêm thời gian nghỉ giữa 2 lần đi làm,
// tránh việc spam /work farm tiền vô hạn không giới hạn
// ============================================================

function work__orig(user) {

    const now = Date.now();

    const cooldown = CONFIG.WORK_COOLDOWN_MS;

    if (now - user.work.last < cooldown) {

        const remain = cooldown - (now - user.work.last);

        const minutes = Math.floor(remain / 60000);
        const seconds = Math.floor((remain % 60000) / 1000);

        return (
            `💼 ĐI LÀM\n\n` +
            `Bạn vừa đi làm xong, cần nghỉ ngơi đã!\n\n` +
            `⏳ Còn ${minutes} phút ${seconds} giây`
        );
    }

    const jobs = [
        ["👨‍💻 Lập trình viên", 20000, 50000],
        ["🍜 Bán mì", 10000, 30000],
        ["🚚 Shipper", 15000, 40000],
        ["👷 Xây dựng", 20000, 45000],
        ["🎮 Streamer", 25000, 60000]
    ];

    const job = pick(jobs);

    const gearLevel = user.shop?.gear?.work || 0;
    const workBonus = user.shop?.boosts?.workUntil > now ? 1.25 : 1;
    const reward = Math.round(
        rand(job[1], job[2]) *
        (1 + gearLevel * 0.1) *
        workBonus
    );

    addCoins(user, reward);
    addExp(user, 40);

    user.work.last = now;

    saveDB();

    return (
        `💼 ĐI LÀM\n\n` +
        `${job[0]}\n\n` +
        `💰 Kiếm được: ${formatMoneySigned(reward)}\n` +
        `⭐ +${Math.round(40 * expMultiplier(user))} EXP\n\n` +
        `${gearLevel > 0 ? `🧰 Dụng cụ cấp ${gearLevel}: +${gearLevel * 10}%\n` : ""}` +
        `${workBonus > 1 ? "✨ Bùa làm việc: +25%\n" : ""}` +
        `⏳ Nghỉ ${Math.round(cooldown / 60000)} phút mới đi làm lại được`
    );
}

// ============================================================
// DAILY
// ============================================================

function daily(user) {

    const now =
        Date.now();

    const DAY =
        24 * 60 * 60 * 1000;

    if (
        now - user.daily.last <
        DAY
    ) {

        const remain =
            DAY -
            (now - user.daily.last);

        const hours =
            Math.floor(
                remain / 3600000
            );

        const minutes =
            Math.floor(
                (remain % 3600000) /
                60000
            );

        return (
            `🎁 DAILY\n\n` +
            `Bạn đã nhận hôm nay.\n\n` +
            `⏳ Còn ${hours}h ${minutes}m`
        );
    }

    // BUGFIX: logic streak cũ gần như luôn reset về 1 vì so sánh mốc thời
    // gian quá chặt. Nay: nếu lần nhận trước cách đây dưới 48h thì tính là
    // nhận liên tục (giữ streak), quá 48h thì mất chuỗi.
    if (
        user.daily.last > 0 &&
        now - user.daily.last < DAY * 2
    ) {
        user.daily.streak++;
    } else {
        user.daily.streak = 1;
    }

    const reward =
        50000 +
        user.daily.streak * 5000;

    addCoins(user, reward);

    addExp(user, 100);

    user.daily.last = now;

    saveDB();

    return (
        `🎁 DAILY REWARD\n\n` +
        `💰 ${formatMoneySigned(reward)}\n` +
        `⭐ +${Math.round(100 * expMultiplier(user))} EXP\n` +
        `🔥 Streak: ${user.daily.streak} ngày`
    );
}

// ============================================================
// BALANCE
// ============================================================

function balance(user) {

    return (
        `💰 SỐ DƯ\n\n` +
        `👤 ${user.name}\n\n` +
        `💵 Tiền mặt: ${formatMoney(user.coins)}\n` +
        `⭐ EXP: ${user.exp}/${requiredExp(user.level)}\n` +
        `🏆 Level: ${user.level}`
    );
}

// ============================================================
// PROFILE
// ============================================================

function profile(user) {
    const winrate = user.stats.games > 0
        ? (user.stats.wins / user.stats.games * 100).toFixed(1)
        : "0.0";

    const activeDebts = Array.isArray(user.debts) ? user.debts.filter(d => d.amount > 0) : [];
    const totalDebt = activeDebts.reduce((s, d) => s + d.amount, 0);
    const overdueCount = activeDebts.filter(d => d.overdue).length;

    const debtLine = totalDebt > 0
        ? `\n💳 Tổng nợ: ${formatMoney(totalDebt)} (${activeDebts.length} khoản${overdueCount > 0 ? `, ${overdueCount} khoản ĐANG SIẾT NỢ` : ""})\n   Xem chi tiết: /khoanvay\n`
        : "";

    // Tách title ra ngoài
    const titleDisplay = user.title ? ` [${user.title}]` : "";
    const badge = getEquippedBadge(user);
    const propertySummary = getPropertySummary(user);
    const cosmeticLine =
        badge || user.shop.equipped.theme !== "default"
            ? `\n🎨 Giao diện: ${PROFILE_THEME_NAMES[user.shop.equipped.theme] || "Mặc định"}` +
              `${badge ? ` · Huy hiệu: ${badge.icon} ${badge.name}` : ""}\n`
            : "";

    return (
        `👤 PROFILE\n\n` +
        `Tên: ${badge ? `${badge.icon} ` : ""}${user.name}${titleDisplay}\n` +
        cosmeticLine +
        `🏆 Level: ${user.level}\n` +
        `⭐ EXP: ${user.exp}/${requiredExp(user.level)}\n` +
        `💰 Tiền mặt: ${formatMoney(user.coins)}\n` +
        `🏦 Tiết kiệm: ${formatMoney(user.bank.amount)}\n` +
        debtLine +
        (propertySummary ? `\n${propertySummary}\n` : "") +
        `\n🎮 Games: ${user.stats.games}\n` +
        `🏆 Wins: ${user.stats.wins}\n` +
        `💀 Losses: ${user.stats.losses}\n` +
        `📊 Winrate: ${winrate}%`
    );
}

// ============================================================
// LEADERBOARD
// ============================================================

function leaderboard() {

    const users =
        Object.values(db.users)
            .sort(
                (a, b) =>
                    b.coins - a.coins
            )
            .slice(0, 10);

    if (!users.length) {
        return "Chưa có người chơi.";
    }

    let text =
        `🏆 LEADERBOARD\n\n`;

    users.forEach(
        (user, index) => {

            const medals = [
                "🥇",
                "🥈",
                "🥉"
            ];

            const medal =
                medals[index] ||
                `${index + 1}.`;

            text +=
                `${medal} ${user.name}${user.title ? ` [${user.title}]` : ""} — ${formatMoney(user.coins)}\n`;
        }
    );

    return text;
}

// ============================================================
// ẢNH PROFILE / LEADERBOARD DẠNG CARD (MỚI, cần package "canvas")
// ============================================================

const CARD_CACHE_DIR = "./cache";

function ensureCacheDir() {
    if (!fs.existsSync(CARD_CACHE_DIR)) {
        fs.mkdirSync(CARD_CACHE_DIR, { recursive: true });
    }
}

function drawRoundedRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + width, y, x + width, y + height, radius);
    ctx.arcTo(x + width, y + height, x, y + height, radius);
    ctx.arcTo(x, y + height, x, y, radius);
    ctx.arcTo(x, y, x + width, y, radius);
    ctx.closePath();
}

const PROFILE_THEME_PALETTES = {
    default: ["#1f2937", "#0f172a", "#6366f1", "#a855f7"],
    theme_bien: ["#0f766e", "#082f49", "#22d3ee", "#2563eb"],
    theme_hoanghon: ["#9a3412", "#4c1d95", "#fb923c", "#e11d48"],
    theme_kimcuong: ["#334155", "#172554", "#67e8f9", "#818cf8"]
};

// Trả về đường dẫn file PNG đã vẽ, hoặc null nếu chưa cài package "canvas".
function renderProfileCard(user) {
    if (!canvasLib) return null;

    const { createCanvas } = canvasLib;
    const width = 760;
    const height = 420;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");

    const theme =
        PROFILE_THEME_PALETTES[user.shop?.equipped?.theme] ||
        PROFILE_THEME_PALETTES.default;

    const bg = ctx.createLinearGradient(0, 0, width, height);
    bg.addColorStop(0, theme[0]);
    bg.addColorStop(1, theme[1]);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Viền card
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 16, 16, width - 32, height - 32, 24);
    ctx.stroke();

    // Avatar tròn = chữ cái đầu tên
    const avatarX = 110;
    const avatarY = 130;
    const avatarR = 68;
    const avatarGradient = ctx.createLinearGradient(
        avatarX - avatarR, avatarY - avatarR,
        avatarX + avatarR, avatarY + avatarR
    );
    avatarGradient.addColorStop(0, theme[2]);
    avatarGradient.addColorStop(1, theme[3]);
    ctx.beginPath();
    ctx.arc(avatarX, avatarY, avatarR, 0, Math.PI * 2);
    ctx.fillStyle = avatarGradient;
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 54px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText((user.name || "?").trim().charAt(0).toUpperCase(), avatarX, avatarY + 6);

    // Tên + danh hiệu
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 32px sans-serif";
    const titleSuffix = user.title ? `  [${user.title}]` : "";
    const badge = getEquippedBadge(user);
    ctx.fillText(`${badge ? `${badge.icon} ` : ""}${user.name}${titleSuffix}`, 210, 90);

    ctx.fillStyle = "#a5b4fc";
    ctx.font = "22px sans-serif";
    ctx.fillText(`Level ${user.level}`, 210, 122);

    // Thanh EXP
    const expBarX = 210, expBarY = 140, expBarW = 500, expBarH = 16;
    const expNeeded = requiredExp(user.level);
    const expRatio = expNeeded > 0 ? Math.min(1, user.exp / expNeeded) : 0;

    ctx.fillStyle = "rgba(255,255,255,0.12)";
    drawRoundedRect(ctx, expBarX, expBarY, expBarW, expBarH, 8);
    ctx.fill();

    if (expRatio > 0) {
        ctx.fillStyle = "#facc15";
        drawRoundedRect(ctx, expBarX, expBarY, Math.max(expBarH, expBarW * expRatio), expBarH, 8);
        ctx.fill();
    }

    ctx.fillStyle = "#e5e7eb";
    ctx.font = "15px sans-serif";
    ctx.fillText(`${user.exp} / ${expNeeded} EXP`, expBarX, expBarY + 34);

    // Các chỉ số: tiền mặt, tiết kiệm, nợ, game/thắng/thua/winrate
    const activeDebts = Array.isArray(user.debts) ? user.debts.filter(d => d.amount > 0) : [];
    const totalDebt = activeDebts.reduce((s, d) => s + d.amount, 0);
    const overdueCount = activeDebts.filter(d => d.overdue).length;
    const winrate = user.stats.games > 0
        ? (user.stats.wins / user.stats.games * 100).toFixed(1)
        : "0.0";

    const stats = [
        ["💵 Tiền mặt", formatMoney(user.coins)],
        ["🏦 Tiết kiệm", formatMoney(user.bank.amount)],
        ["🎮 Games", `${user.stats.games}`],
        ["🏆 Thắng / 💀 Thua", `${user.stats.wins} / ${user.stats.losses}`],
        ["📊 Winrate", `${winrate}%`]
    ];

    if (totalDebt > 0) {
        stats.splice(2, 0, ["💳 Nợ", `${formatMoney(totalDebt)}${overdueCount > 0 ? " (SIẾT NỢ)" : ""}`]);
    }
    const assetCount = SHOP_PROPERTIES.reduce(
        (total, item) => total + (user.shop?.properties?.[item.id] || 0),
        0
    );
    if (assetCount > 0) {
        stats.push(["🏠 Tài sản", `${assetCount} món`]);
    }

    const colX = [60, 400];
    const statsStartY = 235;
    const rowHeight = 40;

    stats.forEach((row, i) => {
        const x = colX[i % 2];
        const y = statsStartY + Math.floor(i / 2) * rowHeight;

        ctx.fillStyle = "#9ca3af";
        ctx.font = "16px sans-serif";
        ctx.fillText(row[0], x, y);

        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 20px sans-serif";
        ctx.fillText(row[1], x, y + 24);
    });

    ensureCacheDir();
    const filePath = `${CARD_CACHE_DIR}/profile_${user.id || user.name}_${Date.now()}.png`;
    fs.writeFileSync(filePath, canvas.toBuffer("image/png"));

    return filePath;
}

// Trả về đường dẫn file PNG đã vẽ, hoặc null nếu chưa cài package "canvas".
function renderLeaderboardCard(users) {
    if (!canvasLib) return null;

    const { createCanvas } = canvasLib;
    const width = 760;
    const rowHeight = 62;
    const headerHeight = 90;
    const height = headerHeight + Math.max(1, users.length) * rowHeight + 30;

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");

    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, "#1f2937");
    bg.addColorStop(1, "#0f172a");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    ctx.textAlign = "center";
    ctx.fillStyle = "#facc15";
    ctx.font = "bold 38px sans-serif";
    ctx.fillText("🏆 BẢNG XẾP HẠNG", width / 2, 58);

    const medalColors = ["#facc15", "#e5e7eb", "#d97706"];

    users.forEach((user, index) => {
        const y = headerHeight + index * rowHeight;

        ctx.fillStyle = index % 2 === 0 ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.02)";
        ctx.fillRect(30, y, width - 60, rowHeight - 6);

        ctx.textAlign = "left";
        ctx.fillStyle = medalColors[index] || "#9ca3af";
        ctx.font = "bold 24px sans-serif";
        ctx.fillText(`#${index + 1}`, 48, y + 38);

        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 20px sans-serif";
        const displayName = user.title ? `${user.name} [${user.title}]` : user.name;
        ctx.fillText(displayName, 130, y + 38);

        ctx.textAlign = "right";
        ctx.fillStyle = "#4ade80";
        ctx.font = "bold 20px sans-serif";
        ctx.fillText(formatMoney(user.coins), width - 50, y + 38);
    });

    ensureCacheDir();
    const filePath = `${CARD_CACHE_DIR}/leaderboard_${Date.now()}.png`;
    fs.writeFileSync(filePath, canvas.toBuffer("image/png"));

    return filePath;
}



// ============================================================
// NGÂN HÀNG / TIẾT KIỆM (MỚI)
// ============================================================

function applyBankInterest(user) {

    if (user.bank.amount <= 0) {
        return 0;
    }

    if (!user.bank.since) {
        user.bank.since = Date.now();
        return 0;
    }

    let hours =
        (Date.now() - user.bank.since) / 3600000;

    hours = Math.min(hours, CONFIG.BANK_MAX_INTEREST_HOURS);

    if (hours < 0.01) {
        return 0;
    }

    const interest =
        Math.floor(
            user.bank.amount *
            CONFIG.BANK_INTEREST_PER_HOUR *
            hours
        );

    if (interest > 0) {
        user.bank.amount += interest;
        user.bank.since = Date.now();
    }

    return interest;
}

function bankCommand(user, args) {

    const interest = applyBankInterest(user);

    if (!args.length) {

        saveDB();

        return (
            `🏦 NGÂN HÀNG\n\n` +
            `💵 Tiền mặt: ${formatMoney(user.coins)}\n` +
            `🏦 Tiết kiệm: ${formatMoney(user.bank.amount)}\n` +
            (
                interest > 0
                    ? `\n📈 Vừa nhận lãi: ${formatMoney(interest)}\n`
                    : ""
            ) +
            `\nLãi suất: ${(CONFIG.BANK_INTEREST_PER_HOUR * 100).toFixed(0)}%/giờ\n\n` +
            `/bank gui <số tiền>\n` +
            `/bank rut <số tiền>`
        );
    }

    const action = args[0].toLowerCase();
    const amount = parseAmount(args[1]);

    if (!Number.isFinite(amount) || amount <= 0) {
        return "❌ Số tiền không hợp lệ.";
    }

    if (action === "gui" || action === "gửi") {

        if (amount > user.coins) {
            saveDB();
            return `💸 Không đủ tiền mặt. Số dư: ${formatMoney(user.coins)}`;
        }

        addCoins(user, -amount);
        user.bank.amount += amount;
        user.bank.since = user.bank.since || Date.now();

        addHistory(user, `Gửi tiết kiệm ${formatMoney(amount)}`);

        saveDB();

        return (
            `🏦 GỬI TIẾT KIỆM\n\n` +
            `💰 Đã gửi: ${formatMoney(amount)}\n` +
            `🏦 Tổng tiết kiệm: ${formatMoney(user.bank.amount)}\n` +
            `💵 Tiền mặt còn lại: ${formatMoney(user.coins)}`
        );
    }

    if (action === "rut" || action === "rút") {

        if (amount > user.bank.amount) {
            saveDB();
            return `❌ Số dư tiết kiệm không đủ. Tiết kiệm: ${formatMoney(user.bank.amount)}`;
        }

        user.bank.amount -= amount;
        addCoins(user, amount);

        addHistory(user, `Rút tiết kiệm ${formatMoney(amount)}`);

        saveDB();

        return (
            `🏦 RÚT TIẾT KIỆM\n\n` +
            `💰 Đã rút: ${formatMoney(amount)}\n` +
            `🏦 Tiết kiệm còn lại: ${formatMoney(user.bank.amount)}\n` +
            `💵 Tiền mặt: ${formatMoney(user.coins)}`
        );
    }

    return "❌ Dùng: /bank gui <số tiền> hoặc /bank rut <số tiền>";
}

// ============================================================
// TẶNG TIỀN (MỚI) - trả lời tin nhắn của người nhận
// ============================================================

function giveCommand(user, event, args) {

    const amount = parseAmount(args[0]);

    if (!Number.isFinite(amount) || amount <= 0) {
        return "❌ Dùng: trả lời tin nhắn người nhận rồi gõ /give <số tiền>";
    }

    const targetID =
        event.messageReply?.senderID;

    if (!targetID) {
        return "❌ Bạn cần TRẢ LỜI (reply) tin nhắn của người muốn tặng tiền.";
    }

    if (targetID === (event.senderID || "unknown")) {
        return "❌ Bạn không thể tự tặng tiền cho chính mình.";
    }

    if (amount > user.coins) {
        return `💸 Không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
    }

    const targetName =
        event.messageReply?.senderName || "Người chơi";

    const target =
        getUser(targetID, targetName);

    addCoins(user, -amount);
    addCoins(target, amount);

    addHistory(user, `Tặng ${formatMoney(amount)} cho ${target.name}`);
    addHistory(target, `Nhận ${formatMoney(amount)} từ ${user.name}`);

    saveDB();

    return (
        `🎁 TẶNG TIỀN\n\n` +
        `👤 ${user.name} ➜ ${target.name}\n` +
        `💰 ${formatMoney(amount)}\n\n` +
        `💵 Số dư của bạn: ${formatMoney(user.coins)}`
    );
}

// ============================================================
// TIỆN ÍCH VUI: 8BALL / JOKE / QUOTE (MỚI)
// ============================================================

const EIGHT_BALL_ANSWERS = [
    "🔮 Chắc chắn rồi.",
    "🔮 Có thể lắm.",
    "🔮 Hỏi lại sau nhé.",
    "🔮 Đừng nên trông đợi vào điều đó.",
    "🔮 Không chắc, hãy hỏi lại.",
    "🔮 Câu trả lời là KHÔNG.",
    "🔮 Mọi dấu hiệu đều nói CÓ.",
    "🔮 Tương lai chưa rõ ràng."
];

function eightBall() {
    return pick(EIGHT_BALL_ANSWERS);
}

const JOKES = [
    "Tại sao lập trình viên thích ánh sáng tối? Vì ánh sáng sáng thu hút bug! 🐛",
    "Sếp hỏi: 'Deadline hôm nay xong chưa?' Tôi: 'Còn 99% nữa thôi ạ.' Sếp: '...còn bao nhiêu %?' Tôi: '1% còn lại là 99% thời gian.' 😅",
    "Vì sao máy tính hay bị lạnh? Vì nó để quên cửa sổ (Windows) mở suốt! ❄️",
    "Hai con số 0 và 1 gặp nhau. Số 0 hỏi: 'Sao lúc nào cậu cũng vui vẻ vậy?' Số 1 đáp: 'Vì tớ luôn là chính mình, không như cậu chẳng là gì cả!' 😂"
];

function randomJoke() {
    return "😂 " + pick(JOKES);
}

const QUOTES = [
    "Thành công là đi từ thất bại này đến thất bại khác mà không mất đi nhiệt huyết.",
    "Đường đi khó không khó vì ngăn sông cách núi, mà khó vì lòng người ngại núi e sông.",
    "Người thành công tìm cơ hội trong khó khăn, người thất bại tìm khó khăn trong cơ hội.",
    "Không có việc gì khó, chỉ sợ lòng không bền."
];

function randomQuote() {
    return "💬 " + pick(QUOTES);
}

// ============================================================
// QUẢN LÝ NHÓM (MỚI) - admin only
// ============================================================

function kickCommand(api, event, user) {

    const senderID = event.senderID || "unknown";

    if (!isAdmin(senderID, user)) {
        return Promise.resolve("❌ Chỉ ADMIN mới được kick thành viên.");
    }

    const targetID = event.messageReply?.senderID;

    if (!targetID) {
        return Promise.resolve("❌ Bạn cần TRẢ LỜI (reply) tin nhắn của người muốn kick.");
    }

    if (isOwner(targetID)) {
        return Promise.resolve("❌ Không thể kick Owner.");
    }

    return new Promise(resolve => {

        api.removeUserFromGroup(
            targetID,
            event.threadID,
            (err) => {

                if (err) {
                    console.log("Kick error:", err);
                    resolve("❌ Không kick được (bot có thể không phải quản trị viên nhóm Facebook).");
                    return;
                }

                resolve("✅ Đã mời thành viên rời nhóm.");
            }
        );
    });
}

function addGroupAdminCommand(api, event, user) {

    const senderID = event.senderID || "unknown";

    if (!isAdmin(senderID, user)) {
        return Promise.resolve("❌ Chỉ ADMIN mới được thêm quản trị viên nhóm.");
    }

    const targetID = event.messageReply?.senderID;

    if (!targetID) {
        return Promise.resolve("❌ Bạn cần TRẢ LỜI (reply) tin nhắn của người muốn thêm làm admin nhóm.");
    }

    return new Promise(resolve => {

        const done = (err) => {

            if (err) {
                console.log("Add group admin error:", err);
                resolve("❌ Không thêm được admin nhóm (bot cần là quản trị viên Facebook của nhóm).");
                return;
            }

            resolve("✅ Đã thêm quản trị viên nhóm Facebook.");
        };

        if (typeof api.changeAdminStatus === "function") {
            api.changeAdminStatus(event.threadID, targetID, true, done);
            return;
        }

        resolve("❌ Thư viện Facebook hiện tại không hỗ trợ đổi quyền admin nhóm.");
    });
}

function renameGroupCommand(api, event, user, args) {

    const senderID = event.senderID || "unknown";

    if (!isAdmin(senderID, user)) {
        return Promise.resolve("❌ Chỉ ADMIN mới được đổi tên nhóm.");
    }

    const newName = args.join(" ").trim().slice(0, 50);

    if (!newName) {
        return Promise.resolve("❌ Dùng: /doitennhom <tên mới>");
    }

    return new Promise(resolve => {

        api.changeThreadName(
            newName,
            event.threadID,
            (err) => {

                if (err) {
                    console.log("Rename group error:", err);
                    resolve("❌ Không đổi được tên nhóm.");
                    return;
                }

                resolve(`✅ Đã đổi tên nhóm thành: ${newName}`);
            }
        );
    });
}

function announcementCommand(event, user, args) {

    const senderID = event.senderID || "unknown";
    const thread = getThread(event.threadID);

    if (!args.length) {

        if (!thread.announcement) {
            return "📌 Chưa có thông báo ghim nào.";
        }

        return `📌 THÔNG BÁO GHIM\n\n${thread.announcement}`;
    }

    if (!isAdmin(senderID, user)) {
        return "❌ Chỉ ADMIN mới được ghim thông báo.";
    }

    if (args[0].toLowerCase() === "xoa" || args[0].toLowerCase() === "xóa") {
        thread.announcement = "";
        saveDB();
        return "✅ Đã xóa thông báo ghim.";
    }

    thread.announcement = args.join(" ");
    saveDB();

    return `✅ Đã ghim thông báo:\n\n${thread.announcement}`;
}

function banUserCommand(event, user, args, ban) {

    const senderID = event.senderID || "unknown";

    if (!isAdmin(senderID, user)) {
        return ban
            ? "❌ Chỉ ADMIN mới được cấm thành viên."
            : "❌ Chỉ ADMIN mới được gỡ cấm.";
    }

    const targetID = event.messageReply?.senderID;

    if (!targetID) {
        return "❌ Bạn cần TRẢ LỜI (reply) tin nhắn của người muốn thao tác.";
    }

    if (isOwner(targetID)) {
        return "❌ Không thể cấm Owner.";
    }

    const targetName =
        event.messageReply?.senderName || "Người chơi";

    const target = getUser(targetID, targetName);

    target.banned = ban;
    saveDB();

    return ban
        ? `🚫 Đã cấm ${target.name} dùng lệnh game/kinh tế.`
        : `✅ Đã gỡ cấm cho ${target.name}.`;
}

function globalBotBanCommand(event, user, ban) {
    const senderID = event.senderID || "unknown";
    if (!isAdmin(senderID, user)) return "❌ Chỉ ADMIN mới được cấm hoặc gỡ cấm toàn bot.";
    const targetID = String(event.messageReply?.senderID || "");
    if (!targetID) return "❌ Hãy reply tin nhắn của người cần thao tác.";
    if (isOwner(targetID)) return "❌ Không thể cấm Owner.";
    const target = getUser(targetID, event.messageReply?.senderName || "Người chơi");
    const bans = new Set(db.botBans || []);
    if (ban) bans.add(targetID); else bans.delete(targetID);
    db.botBans = [...bans];
    saveDB();
    return ban ? `🚫 Đã cấm ${target.name} sử dụng bot ở mọi nhóm.` : `✅ Đã gỡ cấm bot cho ${target.name}.`;
}

function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
    const units = ["B", "KB", "MB", "GB", "TB"];
    const tier = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return `${(bytes / (1024 ** tier)).toFixed(tier ? 1 : 0)} ${units[tier]}`;
}

function readNetworkCounters() {
    const lines = fs.readFileSync("/proc/net/dev", "utf8").trim().split("\n").slice(2);
    return lines.reduce((sum, line) => {
        const [iface, values] = line.trim().split(/:\s*/);
        if (!iface || iface === "lo") return sum;
        const n = values.trim().split(/\s+/).map(Number);
        return { rx: sum.rx + n[0], tx: sum.tx + n[8] };
    }, { rx: 0, tx: 0 });
}

async function systemStatusCommand(senderID, user) {
    if (!isAdmin(senderID, user)) return "❌ Chỉ ADMIN mới xem được trạng thái hệ thống.";
    const before = os.cpus();
    const netBefore = readNetworkCounters();
    await new Promise(resolve => setTimeout(resolve, 1000));
    const after = os.cpus();
    const netAfter = readNetworkCounters();
    let idle = 0, total = 0;
    for (let i = 0; i < after.length; i++) {
        const a = after[i].times, b = before[i].times;
        for (const key of Object.keys(a)) total += a[key] - b[key];
        idle += a.idle - b.idle;
    }
    const cpu = total ? ((1 - idle / total) * 100).toFixed(1) : "0.0";
    const totalMem = os.totalmem(), freeMem = os.freemem();
    const disk = fs.statfsSync("/");
    const diskTotal = disk.blocks * disk.bsize, diskFree = disk.bavail * disk.bsize;
    const rx = Math.max(0, netAfter.rx - netBefore.rx), tx = Math.max(0, netAfter.tx - netBefore.tx);
    return `🖥️ TRẠNG THÁI MÁY BOT\nCPU: ${cpu}% (${after.length} lõi)\nRAM: ${formatBytes(totalMem-freeMem)} / ${formatBytes(totalMem)} (${((totalMem-freeMem)/totalMem*100).toFixed(1)}%)\nDisk /: ${formatBytes(diskTotal-diskFree)} / ${formatBytes(diskTotal)} (${((diskTotal-diskFree)/diskTotal*100).toFixed(1)}%)\nMạng trung bình 1 giây: ↓ ${formatBytes(rx)}/s · ↑ ${formatBytes(tx)}/s`;
}

function adminMoneyCommand(event, user, args, action) {
    const senderID = event.senderID || "unknown";

    if (!isAdmin(senderID, user)) {
        return "❌ Chỉ ADMIN mới được dùng lệnh này.";
    }

    const targetID = event.messageReply?.senderID;
    if (!targetID) {
        return "❌ Bạn cần TRẢ LỜI (reply) tin nhắn của người muốn thao tác.";
    }

    const amount = parseAmount(args[0]);
    if (!Number.isFinite(amount) || amount < 0) {
        return "❌ Số tiền không hợp lệ.";
    }

    const targetName = event.messageReply?.senderName || "Người chơi";
    const target = getUser(targetID, targetName);
    const roundedAmount = Math.round(amount);

    if (action === "set") {
        target.coins = roundedAmount;
    } else if (action === "add") {
        target.coins += roundedAmount;
    } else if (action === "remove") {
        target.coins = Math.max(0, target.coins - roundedAmount);
    } else {
        return "❌ Hành động không hợp lệ.";
    }

    const actionText = action === "set" ? "đặt" : action === "add" ? "cộng" : "trừ";
    const historyAction = action === "set" ? "Đặt" : action === "add" ? "Cộng" : "Trừ";

    addHistory(target, `Admin ${user.name} ${actionText} ${formatMoney(amount)} tiền`);
    addHistory(user, `${historyAction} ${formatMoney(amount)} cho ${target.name}`);
    saveDB();

    return `✅ Đã ${actionText} ${formatMoney(amount)} cho ${target.name}.\n💰 Số dư mới: ${formatMoney(target.coins)}`;
}

// Các lệnh bị chặn khi user đang bị /cam
const RESTRICTED_WHEN_BANNED = new Set([
    "dice", "coin", "rps", "taixiu", "baucua", "number", "quiz",
    "doanchu", "mathgame", "higher", "lucky", "luckybox", "hopmayman", "box", "slots", "fishing",
    "hunt", "work", "daily", "give", "bank", "shop", "vay", "tra",
    "xidach", "duangua", "duaxe", "xoso", "caro", "danh", "oaq",
    "nhiemvu", "tra", "danhhieu", "vevip", "mauten", "tuido", "dung",
    "mac", "thue",
    "vongquay", "thachdau", "rutbai", "xocdia"
]);

// ============================================================
// SHOP / VIP / DANH HIỆU (MỚI)
// ============================================================

const SHOP_GEAR = [
    {
        id: "cancau",
        name: "🎣 Cần câu",
        gear: "fishing",
        prices: [50000, 100000, 200000, 400000, 800000],
        desc: "+10% tiền /fishing mỗi cấp"
    },
    {
        id: "dungcu",
        name: "🧰 Dụng cụ làm việc",
        gear: "work",
        prices: [50000, 100000, 200000, 400000, 800000],
        desc: "+10% lương /work mỗi cấp"
    },
    {
        id: "vukhi",
        name: "🏹 Vũ khí săn",
        gear: "hunt",
        prices: [50000, 100000, 200000, 400000, 800000],
        desc: "+10% tiền thưởng /hunt mỗi cấp"
    }
];

const SHOP_CONSUMABLES = [
    { id: "buax2exp", name: "✨ Bùa x2 EXP", price: 100000, desc: "x2 EXP · 1 giờ", effect: "exp" },
    { id: "butienwork", name: "💼 Bùa lương", price: 150000, desc: "+25% /work · 1 giờ", effect: "work" },
    { id: "veresetwork", name: "⏱️ Vé reset /work", price: 25000, desc: "Reset cooldown /work", effect: "resetWork" },
    { id: "veresetcau", name: "🎣 Vé reset /fishing", price: 30000, desc: "Reset cooldown /fishing", effect: "resetFishing" },
    { id: "veresetsan", name: "🏹 Vé reset /hunt", price: 20000, desc: "Reset cooldown /hunt", effect: "resetHunt" },
    { id: "vevip", name: "🎫 Vé reset /daily", price: 50000, desc: "Nhận Daily ngay", effect: "resetDaily" },
    { id: "khienno", name: "🛡️ Khiên nợ", price: 100000, desc: "Chặn siết nợ 1 lần · 24 giờ", effect: "debtShield" }
];

const SHOP_COSMETICS = [
    { id: "huyhieu_bac", kind: "badge", name: "🥈 Huy hiệu bạc", icon: "🥈", price: 25000 },
    { id: "huyhieu_vang", kind: "badge", name: "🥇 Huy hiệu vàng", icon: "🥇", price: 100000 },
    { id: "huyhieu_kimcuong", kind: "badge", name: "💎 Huy hiệu kim cương", icon: "💎", price: 500000 },
    { id: "theme_bien", kind: "theme", name: "🌊 Theme đại dương", price: 50000 },
    { id: "theme_hoanghon", kind: "theme", name: "🌇 Theme hoàng hôn", price: 200000 },
    { id: "theme_kimcuong", kind: "theme", name: "💠 Theme kim cương", price: 500000 }
];

const PROFILE_THEME_NAMES = {
    default: "Mặc định",
    theme_bien: "Đại dương",
    theme_hoanghon: "Hoàng hôn",
    theme_kimcuong: "Kim cương"
};

const SHOP_PROPERTIES = [
    { id: "nhacap4", name: "🏠 Nhà cấp 4", price: 1000000, type: "house" },
    { id: "nhapho", name: "🏡 Nhà phố", price: 10000000, type: "house" },
    { id: "bietthu", name: "🏰 Biệt thự", price: 50000000, type: "house" },
    { id: "xemay", name: "🛵 Xe máy", price: 1000000, type: "vehicle" },
    { id: "oto", name: "🚗 Ô tô", price: 10000000, type: "vehicle" },
    { id: "sieuxe", name: "🏎️ Siêu xe", price: 50000000, type: "vehicle" }
];

const SHOP_LICENSES = [
    { id: "danhhieu", name: "🏷️ Danh hiệu tuỳ chỉnh", price: 30000, desc: "Mở /danhhieu" },
    { id: "mauten", name: "🎨 Đổi màu tên", price: 20000, desc: "Mở /mauten" }
];

const SHOP_DISCOUNT_ITEMS = [
    ...SHOP_GEAR,
    ...SHOP_CONSUMABLES,
    ...SHOP_COSMETICS,
    ...SHOP_PROPERTIES,
    ...SHOP_LICENSES
];

const SHOP_DAY_MS = 86400000;
const SHOP_DISCOUNT_RATE = 0.1;
const SHOP_RENT_RATE = 0.001;

function vietnamDateKey(timestamp = Date.now()) {
    return new Date(timestamp).toLocaleDateString(
        "en-CA",
        { timeZone: "Asia/Ho_Chi_Minh" }
    );
}

function getDailyShopSale() {
    const date = vietnamDateKey();
    let hash = 0;
    for (const char of date) {
        hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    }

    return {
        date,
        item: SHOP_DISCOUNT_ITEMS[hash % SHOP_DISCOUNT_ITEMS.length]
    };
}

function getShopItem(id) {
    return SHOP_DISCOUNT_ITEMS.find(item => item.id === id) ||
        SHOP_GEAR.find(item => item.id === id) ||
        SHOP_CONSUMABLES.find(item => item.id === id) ||
        SHOP_COSMETICS.find(item => item.id === id) ||
        SHOP_PROPERTIES.find(item => item.id === id) ||
        SHOP_LICENSES.find(item => item.id === id);
}

function shopItemUnitPrice(item, user, levelOffset = 0) {
    if (item.gear) {
        const level = user.shop.gear[item.gear] || 0;
        return item.prices[level + levelOffset] || 0;
    }

    return item.price || 0;
}

function discountedPrice(price, itemId, sale) {
    return Math.max(
        1,
        Math.round(price * (sale.item.id === itemId ? 1 - SHOP_DISCOUNT_RATE : 1))
    );
}

function getEquippedBadge(user) {
    return SHOP_COSMETICS.find(
        item => item.kind === "badge" && item.id === user.shop?.equipped?.badge
    ) || null;
}

function getPropertySummary(user) {
    const properties = SHOP_PROPERTIES
        .filter(item => (user.shop?.properties?.[item.id] || 0) > 0)
        .map(item => `${item.name} ×${user.shop.properties[item.id]}`);

    return properties.length ? `🏠 Tài sản: ${properties.join(", ")}` : "";
}

function shopCommand__orig(user, args) {
    ensureShopState(user);

    const sale = getDailyShopSale();
    const saleLabel =
        `🔥 ƯU ĐÃI HÔM NAY (${sale.date}): ${sale.item.name} giảm 10%`;

    if (!args.length) {
        const gearLines = SHOP_GEAR.map(item => {
            const level = user.shop.gear[item.gear] || 0;
            const price = level < item.prices.length
                ? formatMoney(discountedPrice(shopItemUnitPrice(item, user), item.id, sale))
                : "đã đạt tối đa";
            return `${item.name} — cấp ${level}/5 · ${price} · ${item.id} (${item.desc})`;
        }).join("\n\n");
        const formatItems = items => items.map(item => {
            const price = discountedPrice(item.price, item.id, sale);
            return `${item.name} — ${formatMoney(price)} · ${item.id}${item.desc ? ` (${item.desc})` : ""}`;
        }).join("\n\n");

        return (
            `🛒 CỬA HÀNG\n${saleLabel}\n\n` +
            `🧰 NÂNG CẤP\n${gearLines}\n\n` +
            `✨ BÙA & VÉ\n${formatItems(SHOP_CONSUMABLES)}\n\n` +
            `🎨 HUY HIỆU & THEME\n${formatItems(SHOP_COSMETICS)}\n\n` +
            `🏠 NHÀ & XE (thuê ${SHOP_RENT_RATE * 100}% giá trị/ngày)\n${formatItems(SHOP_PROPERTIES)}\n\n` +
            `🏷️ TIỆN ÍCH\n${formatItems(SHOP_LICENSES)}\n` +
            `Gia hạn khoản vay #ID thêm 3 ngày: 10% dư nợ — /shop mua giahanno #ID\n\n` +
            `Mua: /shop mua <mã> [số lượng]\n` +
            `Dùng: /dung <mã> · Xem đồ: /tuido · Nhận thuê: /thue`
        );
    }

    if (args[0].toLowerCase() !== "mua") {
        return "❌ Dùng: /shop mua <mã> [số lượng] (gia hạn nợ: /shop mua giahanno #ID)";
    }

    const id = (args[1] || "").toLowerCase();
    if (id === "giahanno") {
        const targetId = Number(String(args[2] || "").replace(/^#/, ""));
        const debt = user.debts.find(item => item.id === targetId && item.amount > 0);
        if (!debt) return "❌ Không tìm thấy khoản vay còn nợ đó.";
        if (!Number.isFinite(debt.dueAt) || debt.overdue || debt.dueAt <= Date.now()) {
            return "❌ Chỉ gia hạn được khoản vay chưa quá hạn.";
        }
        if (debt.extensionUsed) return "❌ Khoản vay này đã được gia hạn một lần.";
        if ((debt.termDays || 0) + 3 > CONFIG.LOAN_MAX_TERM_DAYS) {
            return `❌ Thời hạn sau gia hạn không được vượt ${CONFIG.LOAN_MAX_TERM_DAYS} ngày.`;
        }

        const fee = Math.max(1, Math.ceil(debt.amount * 0.1));
        if (user.coins < fee) {
            return `💸 Phí gia hạn là ${formatMoney(fee)}; số dư hiện tại ${formatMoney(user.coins)}.`;
        }

        addCoins(user, -fee);
        debt.dueAt += 3 * SHOP_DAY_MS;
        debt.termDays = (debt.termDays || 0) + 3;
        debt.extensionUsed = true;
        addHistory(user, `Gia hạn khoản vay #${targetId} thêm 3 ngày (-${formatMoney(fee)})`);
        saveDB();
        return `✅ Đã gia hạn khoản vay #${targetId} thêm 3 ngày.\n💸 Phí: ${formatMoney(fee)}\n⏳ Hạn mới: ${new Date(debt.dueAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`;
    }

    const item = getShopItem(id);
    if (!item) return "❌ Không tìm thấy sản phẩm. Gõ /shop để xem danh sách.";

    const quantity = args[2] === undefined ? 1 : Number(args[2]);
    if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 100) {
        return "❌ Số lượng phải là số nguyên từ 1 đến 100.";
    }

    const level = item.gear ? user.shop.gear[item.gear] || 0 : 0;
    if (item.gear && level + quantity > 5) {
        return `❌ ${item.name} tối đa cấp 5; hiện đang cấp ${level}.`;
    }

    if (SHOP_LICENSES.includes(item) &&
        ((item.id === "danhhieu" && user.canSetTitle) ||
         (item.id === "mauten" && user.canSetColor))) {
        return "✅ Bạn đã mở khoá sản phẩm này rồi.";
    }

    if (SHOP_LICENSES.includes(item) && quantity !== 1) {
        return "❌ Quyền mở khoá chỉ mua từng món một.";
    }

    if (SHOP_COSMETICS.includes(item)) {
        const owned = item.kind === "badge" ? user.shop.badges : user.shop.themes;
        if (owned.includes(item.id)) return "✅ Bạn đã sở hữu sản phẩm này rồi.";
        if (quantity !== 1) return "❌ Vật phẩm trang trí chỉ mua từng món một.";
    }

    let baseCost = 0;
    for (let i = 0; i < quantity; i++) {
        baseCost += shopItemUnitPrice(item, user, i);
    }
    const cost = discountedPrice(baseCost, item.id, sale);

    if (!Number.isSafeInteger(cost) || cost <= 0) {
        return "❌ Không thể tính giá sản phẩm này.";
    }
    if (user.coins < cost) {
        return `💸 Không đủ tiền. Cần ${formatMoney(cost)}, bạn có ${formatMoney(user.coins)}.`;
    }

    addCoins(user, -cost);

    if (item.gear) {
        user.shop.gear[item.gear] += quantity;
    } else if (SHOP_CONSUMABLES.includes(item)) {
        user.shop.items[item.id] = (user.shop.items[item.id] || 0) + quantity;
    } else if (SHOP_COSMETICS.includes(item)) {
        const owned = item.kind === "badge" ? user.shop.badges : user.shop.themes;
        owned.push(item.id);
    } else if (SHOP_PROPERTIES.includes(item)) {
        user.shop.properties[item.id] = (user.shop.properties[item.id] || 0) + quantity;
    } else if (item.id === "danhhieu") {
        user.canSetTitle = true;
    } else if (item.id === "mauten") {
        user.canSetColor = true;
    }

    addHistory(user, `Mua ${item.name} ×${quantity} (-${formatMoney(cost)})`);

    saveDB();

    return (
        `✅ Đã mua: ${item.name} ×${quantity}\n` +
        `${sale.item.id === item.id ? "🔥 Đã áp dụng giảm giá 10% hôm nay.\n" : ""}` +
        `💸 Đã trả: ${formatMoney(cost)}\n\n` +
        `💵 Số dư: ${formatMoney(user.coins)}`
    );
}

function inventoryCommand(user) {
    ensureShopState(user);
    const lines = [];
    const gearNames = { fishing: "Cần câu", work: "Dụng cụ làm việc", hunt: "Vũ khí săn" };

    for (const [key, name] of Object.entries(gearNames)) {
        const level = user.shop.gear[key];
        if (level > 0) lines.push(`🧰 ${name}: cấp ${level}/5`);
    }

    for (const item of SHOP_CONSUMABLES) {
        const count = user.shop.items[item.id] || 0;
        if (count > 0) lines.push(`${item.name} ×${count}`);
    }
    if (user.resetTickets > 0) lines.push(`🎫 Vé Daily cũ ×${user.resetTickets}`);
    if (user.canSetTitle) lines.push("🏷️ Đã mở khóa quyền đặt danh hiệu");
    if (user.canSetColor) lines.push("🎨 Đã mở khóa quyền đổi màu tên");

    const badges = user.shop.badges.map(id => SHOP_COSMETICS.find(item => item.id === id)?.name).filter(Boolean);
    const themes = user.shop.themes.map(id => SHOP_COSMETICS.find(item => item.id === id)?.name).filter(Boolean);
    if (badges.length) lines.push(`🏅 Huy hiệu: ${badges.join(", ")}`);
    if (themes.length) lines.push(`🎨 Theme: ${themes.join(", ")}`);
    if (user.shop.equipped.badge || user.shop.equipped.theme !== "default") {
        lines.push(`Đang trang bị: ${getEquippedBadge(user)?.name || "không có huy hiệu"} · ${PROFILE_THEME_NAMES[user.shop.equipped.theme] || "Mặc định"}`);
    }

    const properties = SHOP_PROPERTIES
        .filter(item => user.shop.properties[item.id] > 0)
        .map(item => `${item.name} ×${user.shop.properties[item.id]} (thuê ${formatMoney(Math.round(item.price * SHOP_RENT_RATE))}/ngày mỗi món)`);
    if (properties.length) lines.push(`🏠 Tài sản: ${properties.join(", ")}`);

    const now = Date.now();
    if (user.shop.boosts.expUntil > now) lines.push(`✨ Bùa x2 EXP còn ${Math.ceil((user.shop.boosts.expUntil - now) / 60000)} phút`);
    if (user.shop.boosts.workUntil > now) lines.push(`💼 Bùa lương còn ${Math.ceil((user.shop.boosts.workUntil - now) / 60000)} phút`);
    if (user.shop.debtShieldUntil > now) lines.push(`🛡️ Khiên nợ còn ${Math.ceil((user.shop.debtShieldUntil - now) / 60000)} phút`);

    return lines.length
        ? `🎒 TÚI ĐỒ\n\n${lines.join("\n")}\n\nDùng vật phẩm: /dung <mã>\nTrang trí: /mac <huyhieu|theme> <mã>`
        : "🎒 Túi đồ đang trống. Gõ /shop để xem cửa hàng.";
}

function useShopItemCommand(user, args) {
    ensureShopState(user);
    const id = String(args[0] || "").toLowerCase();

    if (id === "vevip") return useResetTicketCommand(user);

    const item = SHOP_CONSUMABLES.find(entry => entry.id === id);
    if (!item) return "❌ Không tìm thấy vật phẩm dùng được. Gõ /tuido để xem túi đồ.";

    const count = user.shop.items[id] || 0;
    if (count <= 0) return `❌ Bạn không có ${item.name}.`;

    const now = Date.now();
    if (item.effect === "resetWork" || item.effect === "resetFishing" || item.effect === "resetHunt") {
        const target = item.effect === "resetWork" ? user.work
            : item.effect === "resetFishing" ? user.fishing
                : user.hunt;
        const cooldown = item.effect === "resetWork" ? CONFIG.WORK_COOLDOWN_MS
            : item.effect === "resetFishing" ? CONFIG.FISHING_COOLDOWN_MS
                : CONFIG.HUNT_COOLDOWN_MS;
        if (!target.last || now - target.last >= cooldown) {
            return "✅ Lệnh này hiện không có cooldown; vé chưa bị trừ.";
        }
        target.last = 0;
    } else if (item.effect === "exp") {
        user.shop.boosts.expUntil = Math.max(now, user.shop.boosts.expUntil) + 60 * 60 * 1000;
    } else if (item.effect === "work") {
        user.shop.boosts.workUntil = Math.max(now, user.shop.boosts.workUntil) + 60 * 60 * 1000;
    } else if (item.effect === "debtShield") {
        if (!user.debts.some(debt => debt && debt.amount > 0)) {
            return "❌ Bạn không có khoản nợ đang hoạt động; khiên chưa bị trừ.";
        }
        if (user.shop.debtShieldUntil > now) {
            return `🛡️ Khiên đang hoạt động thêm ${Math.ceil((user.shop.debtShieldUntil - now) / 60000)} phút; chưa trừ vật phẩm.`;
        }
        user.shop.debtShieldUntil = now + SHOP_DAY_MS;
    }

    user.shop.items[id]--;
    addHistory(user, `Dùng ${item.name}`);
    saveDB();
    return `✅ Đã dùng ${item.name}. Còn lại ×${user.shop.items[id]}.`;
}

function equipCosmeticCommand(user, args) {
    ensureShopState(user);
    const kind = String(args[0] || "").toLowerCase();
    const id = String(args[1] || "").toLowerCase();
    if (!["huyhieu", "theme"].includes(kind)) {
        return "❌ Dùng: /mac huyhieu <mã|bo> hoặc /mac theme <mã|macdinh>";
    }

    if (kind === "huyhieu" && (id === "bo" || id === "off")) {
        user.shop.equipped.badge = "";
        saveDB();
        return "✅ Đã tháo huy hiệu.";
    }
    if (kind === "theme" && ["macdinh", "default"].includes(id)) {
        user.shop.equipped.theme = "default";
        saveDB();
        return "✅ Đã chuyển về theme mặc định.";
    }

    const item = SHOP_COSMETICS.find(entry =>
        entry.id === id &&
        entry.kind === (kind === "huyhieu" ? "badge" : "theme")
    );
    if (!item) return "❌ Không tìm thấy huy hiệu/theme đó.";

    const owned = kind === "huyhieu" ? user.shop.badges : user.shop.themes;
    if (!owned.includes(id)) return `❌ Bạn chưa sở hữu ${item.name}; mua trong /shop trước.`;

    if (kind === "huyhieu") user.shop.equipped.badge = id;
    else user.shop.equipped.theme = id;
    saveDB();
    return `✅ Đã trang bị ${item.name}. Hiển thị bằng /profile the.`;
}

function rentCommand(user) {
    ensureShopState(user);
    const owned = SHOP_PROPERTIES
        .filter(item => user.shop.properties[item.id] > 0);
    if (!owned.length) return "❌ Bạn chưa sở hữu nhà/xe nào để nhận tiền thuê.";

    const today = vietnamDateKey();
    if (user.shop.rentClaimDate === today) return "✅ Bạn đã nhận tiền thuê hôm nay rồi.";

    const total = Math.round(owned.reduce(
        (sum, item) => sum + item.price * SHOP_RENT_RATE * user.shop.properties[item.id],
        0
    ));
    if (total <= 0) return "❌ Chưa có tiền thuê để nhận.";

    user.shop.rentClaimDate = today;
    addCoins(user, total);
    addHistory(user, `Nhận tiền thuê nhà/xe (+${formatMoney(total)})`);
    saveDB();

    return `🏠 Đã nhận tiền thuê hôm nay: ${formatMoney(total)}\n${getPropertySummary(user)}\n💰 Số dư: ${formatMoney(user.coins)}`;
}

function setTitleCommand(user, args) {

    if (!user.canSetTitle) {
        return "❌ Bạn cần mua 'Danh hiệu tuỳ chỉnh' trong /shop trước.";
    }

    const title = args.join(" ").trim().slice(0, 15);

    if (!title) {
        return "❌ Dùng: /danhhieu <chữ, tối đa 15 ký tự>";
    }

    user.title = title;
    saveDB();

    return `✅ Danh hiệu của bạn giờ là: [${title}]`;
}

function useResetTicketCommand(user) {

    ensureShopState(user);
    const inventoryTickets = user.shop.items.vevip || 0;
    if (user.resetTickets <= 0 && inventoryTickets <= 0) {
        return "❌ Bạn chưa có vé nào. Mua ở /shop mua vevip.";
    }

    if (inventoryTickets > 0) {
        user.shop.items.vevip--;
    } else {
        user.resetTickets--;
    }
    user.daily.last = 0;

    saveDB();

    return "✅ Đã dùng vé! Giờ bạn có thể gõ /daily để nhận thưởng ngay.";
}

function setNameColorCommand(api, event, user, args) {

    if (!user.canSetColor) {
        return Promise.resolve("❌ Bạn cần mua 'Đổi màu tên' trong /shop mua mauten trước.");
    }

    const prefix = args.join(" ").trim().slice(0, 12);

    if (!prefix) {
        return Promise.resolve("❌ Dùng: /mauten <emoji hoặc chữ ngắn>, ví dụ /mauten 🔴");
    }

    user.nameColor = prefix;
    saveDB();

    const nickname = `${prefix} ${user.name}`.slice(0, 50);
    const senderID = event.senderID || "unknown";

    return new Promise(resolve => {

        if (typeof api.changeNickname !== "function") {
            resolve(`✅ Đã lưu màu tên: ${prefix}\n(Thư viện hiện không đổi biệt danh Facebook được.)`);
            return;
        }

        api.changeNickname(
            nickname,
            event.threadID,
            senderID,
            (err) => {

                if (err) {
                    console.log("changeNickname error:", err);
                    resolve(`✅ Đã lưu màu tên: ${prefix}\n⚠️ Bot không đổi được biệt danh trong nhóm này.`);
                    return;
                }

                resolve(`✅ Đã đổi biệt danh thành: ${nickname}`);
            }
        );
    });
}

// ============================================================
// VAY NỢ (MỚI)
// ============================================================

function parseLoanTerm(text, amount) {
    const defaultDays = CONFIG.LOAN_DEFAULT_DAYS;

    if (text === undefined) {
        return defaultDays;
    }

    const normalized = String(text)
        .trim()
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/\s+/g, "");
    const match = normalized.match(/^(\d+)(ngay|d|tuan|t|thang|th|nam|n)$/);

    if (!match) {
        return NaN;
    }

    const value = Number(match[1]);
    const unit = match[2];
    const multiplier = unit === "ngay" || unit === "d"
        ? 1
        : unit === "tuan" || unit === "t"
            ? 7
            : unit === "thang" || unit === "th"
                ? 30
                : 365;
    const days = value * multiplier;

    if (!Number.isSafeInteger(days) || days <= 0 || days > CONFIG.LOAN_MAX_TERM_DAYS) {
        return NaN;
    }

    if (amount < CONFIG.LOAN_LONG_TERM_MIN_AMOUNT && days > CONFIG.LOAN_SHORT_TERM_MAX_DAYS) {
        return NaN;
    }

    return days;
}

function loanCommand(user, args) {

    const amount = parseAmount(args[0]);

    if (!Number.isFinite(amount) || amount <= 0) {
        return `❌ Dùng: /vay <số tiền> [thời hạn], tối đa ${formatMoney(CONFIG.LOAN_MAX_AMOUNT)}`;
    }

    if (amount > CONFIG.LOAN_MAX_AMOUNT) {
        return `❌ Tối đa vay được ${formatMoney(CONFIG.LOAN_MAX_AMOUNT)}.`;
    }

    const termText = args.length > 1 ? args.slice(1).join("") : undefined;
    const termDays = parseLoanTerm(termText, amount);

    if (!Number.isFinite(termDays)) {
        const termHint = amount < CONFIG.LOAN_LONG_TERM_MIN_AMOUNT
            ? `Khoản dưới ${formatMoney(CONFIG.LOAN_LONG_TERM_MIN_AMOUNT)} chỉ được vay tối đa ${CONFIG.LOAN_SHORT_TERM_MAX_DAYS} ngày.`
            : `Thời hạn hợp lệ: 1ngay, 1tuan, 1thang hoặc 1nam (tối đa ${CONFIG.LOAN_MAX_TERM_DAYS} ngày).`;
        return `❌ Thời hạn vay không hợp lệ. ${termHint}`;
    }

    const totalOwed =
        Math.round(amount * (1 + CONFIG.LOAN_INTEREST_RATE));
    const now = Date.now();
    const newDueAt = now + termDays * 86400000;

    if (!Array.isArray(user.debts)) user.debts = [];
    if (!Number.isFinite(user.nextDebtId)) user.nextDebtId = 1;

    // MỚI: mỗi lần vay là 1 khoản RIÊNG BIỆT, có hạn trả riêng — không gộp
    // chung với khoản cũ, để vay thêm 1 khoản ngắn hạn không kéo dài hạn
    // trả của khoản dài hạn trước đó (và ngược lại).
    const debtId = user.nextDebtId++;

    user.debts.push({
        id: debtId,
        amount: totalOwed,
        dueAt: newDueAt,
        termDays,
        overdue: false,
        extensionUsed: false
    });

    user.coins += Math.round(amount);

    addHistory(user, `Vay khoản #${debtId}: ${formatMoney(amount)} (phải trả ${formatMoney(totalOwed)}, hạn ${termDays} ngày)`);

    saveDB();

    const totalDebt = user.debts.reduce((s, d) => s + d.amount, 0);

    return (
        `💳 VAY TIỀN — Khoản #${debtId}\n\n` +
        `💰 Nhận: ${formatMoney(amount)}\n` +
        `📈 Phải trả (gồm lãi ${CONFIG.LOAN_INTEREST_RATE * 100}%): ${formatMoney(totalOwed)}\n` +
        `⏳ Hạn: ${termDays} ngày (${new Date(newDueAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })})\n` +
        `📚 Tổng tất cả các khoản đang vay: ${formatMoney(totalDebt)} (${user.debts.length} khoản)\n\n` +
        `Xem chi tiết từng khoản: /khoanvay\n` +
        `Trả nợ: /tra <số tiền> [mã khoản, vd #${debtId}]`
    );
}

function repayCommand(user, args) {

    if (!Array.isArray(user.debts)) user.debts = [];
    user.debts = user.debts.filter(d => d.amount > 0);

    if (user.debts.length === 0) {
        return "✅ Bạn không có khoản nợ nào.";
    }

    const totalBefore = user.debts.reduce((s, d) => s + d.amount, 0);

    const amount = parseAmount(args[0]);

    if (!Number.isFinite(amount) || amount <= 0) {
        return `❌ Dùng: /tra <số tiền> [mã khoản #] (tổng còn nợ ${formatMoney(totalBefore)})`;
    }

    if (amount > user.coins) {
        return `💸 Không đủ tiền mặt. Số dư: ${formatMoney(user.coins)}`;
    }

    // Có thể chỉ định trả riêng cho 1 khoản: /tra 500000 #3 (hoặc /tra 500000 3)
    const targetIdArg = args[1] ? args[1].replace("#", "") : null;
    let targetDebts;

    if (targetIdArg) {
        const targetId = Number(targetIdArg);
        const found = user.debts.find(d => d.id === targetId);

        if (!found) {
            return `❌ Không tìm thấy khoản vay #${targetIdArg}. Xem /khoanvay để biết mã khoản.`;
        }

        targetDebts = [found];
    } else {
        // Không chỉ định → trả theo thứ tự khoản nào đến hạn sớm nhất trước (FIFO)
        targetDebts = [...user.debts].sort((a, b) => (a.dueAt || 0) - (b.dueAt || 0));
    }

    let remaining = amount;
    let totalPaid = 0;
    const paidLines = [];

    for (const debt of targetDebts) {
        if (remaining <= 0) break;

        const pay = Math.min(remaining, debt.amount);

        debt.amount -= pay;
        remaining -= pay;
        totalPaid += pay;

        paidLines.push(`• Khoản #${debt.id}: -${formatMoney(pay)} (còn ${formatMoney(Math.max(0, debt.amount))})`);
    }

    user.coins -= totalPaid;
    user.debts = user.debts.filter(d => d.amount > 0);

    addHistory(user, `Trả nợ ${formatMoney(totalPaid)}`);

    const totalRemaining = user.debts.reduce((s, d) => s + d.amount, 0);

    let result =
        `💳 TRẢ NỢ\n\n` +
        `💰 Đã trả: ${formatMoney(totalPaid)}\n` +
        paidLines.join("\n");

    if (user.debts.length === 0) {
        user.lastDebtSeizeAt = null;
        result += `\n\n🎉 Bạn đã trả hết toàn bộ nợ!`;
    } else {
        result += `\n\n📉 Tổng còn lại: ${formatMoney(totalRemaining)} (${user.debts.length} khoản)`;
    }

    saveDB();

    return result;
}

function debtListCommand(user) {
    if (!Array.isArray(user.debts)) user.debts = [];
    user.debts = user.debts.filter(d => d.amount > 0);

    if (user.debts.length === 0) {
        return "✅ Bạn không có khoản nợ nào.";
    }

    const sorted = [...user.debts].sort((a, b) => (a.dueAt || 0) - (b.dueAt || 0));
    const total = sorted.reduce((s, d) => s + d.amount, 0);

    const lines = sorted.map(d => {
        const status = d.overdue
            ? "🔒 ĐANG SIẾT NỢ"
            : `⏳ Hạn: ${new Date(d.dueAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`;

        return `#${d.id} — ${formatMoney(d.amount)}\n   ${status}`;
    });

    return (
        `💳 DANH SÁCH KHOẢN VAY (${sorted.length} khoản)\n\n` +
        lines.join("\n\n") +
        `\n\n📚 Tổng nợ: ${formatMoney(total)}\n` +
        `Trả nợ: /tra <số tiền> [mã khoản #]`
    );
}

// ============================================================
// NHIỆM VỤ HÀNG NGÀY (MỚI)
// ============================================================

const QUEST_GAMES_REQUIRED = 3;
const QUEST_REWARD = 30000;

function questCommand(user, args) {

    ensureQuest(user);

    if (args[0]?.toLowerCase() === "claim" || args[0]?.toLowerCase() === "nhan") {

        if (user.quest.claimed) {
            return "✅ Bạn đã nhận thưởng nhiệm vụ hôm nay rồi.";
        }

        if (
            user.quest.gamesPlayed < QUEST_GAMES_REQUIRED ||
            !user.quest.workDone
        ) {
            return "❌ Chưa hoàn thành nhiệm vụ. Gõ /nhiemvu để xem tiến độ.";
        }

        user.quest.claimed = true;

        addCoins(user, QUEST_REWARD);
        addExp(user, 60);

        addHistory(user, `Nhận thưởng nhiệm vụ ngày (+${formatMoney(QUEST_REWARD)})`);

        saveDB();

        return (
            `🎉 HOÀN THÀNH NHIỆM VỤ!\n\n` +
            `💰 +${formatMoney(QUEST_REWARD)}\n` +
            `⭐ +${Math.round(60 * expMultiplier(user))} EXP`
        );
    }

    saveDB();

    return (
        `📋 NHIỆM VỤ HÔM NAY\n\n` +
        `${user.quest.gamesPlayed >= QUEST_GAMES_REQUIRED ? "✅" : "⬜"} Chơi ${QUEST_GAMES_REQUIRED} lượt game (${Math.min(user.quest.gamesPlayed, QUEST_GAMES_REQUIRED)}/${QUEST_GAMES_REQUIRED})\n` +
        `${user.quest.workDone ? "✅" : "⬜"} Đi làm 1 lần (/work)\n\n` +
        `Phần thưởng: ${formatMoney(QUEST_REWARD)} + 60 EXP\n` +
        `Nhận thưởng: /nhiemvu claim`
    );
}

// ============================================================
// XÌ DÁCH / BLACKJACK ĐƠN GIẢN (MỚI)
// ============================================================

function drawCards(n) {

    // Giá trị lá bài: 1-10, J/Q/K=10, A=11 (hoặc 1 nếu quá 21)
    const cards = [];

    for (let i = 0; i < n; i++) {
        const v = rand(1, 13);
        cards.push(v > 10 ? 10 : (v === 1 ? 11 : v));
    }

    return cards;
}

function bestTotal(cards) {

    let total = cards.reduce((a, b) => a + b, 0);
    let aces = cards.filter(c => c === 11).length;

    while (total > 21 && aces > 0) {
        total -= 10;
        aces--;
    }

    return total;
}

function xiDach(user, args) {

    const bet = parseAmount(args[0]);

    if (!Number.isFinite(bet) || bet <= 0) {
        return "❌ Dùng: /xidach <tiền cược>";
    }

    if (!canUseBet(user, bet)) {
        return `💸 Không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
    }

    const playerCards = drawCards(2);
    const botCards = drawCards(2);

    const playerTotal = bestTotal(playerCards);
    const botTotal = bestTotal(botCards);

    user.stats.games++;

    let result, profit;

    const playerBust = playerTotal > 21;
    const botBust = botTotal > 21;

    if (playerBust && botBust) {
        result = "🤝 CẢ HAI QUẮC — HÒA";
        profit = 0;
    } else if (playerBust) {
        result = "💀 BẠN QUẮC — THUA";
        profit = -bet;
    } else if (botBust) {
        result = "🎉 NHÀ CÁI QUẮC — BẠN THẮNG";
        profit = bet * 2;
    } else if (playerTotal === botTotal) {
        result = "🤝 HÒA";
        profit = 0;
    } else if (playerTotal > botTotal) {
        result = "🎉 BẠN THẮNG";
        profit = playerTotal === 21 ? bet * 3 : bet * 2;
    } else {
        result = "💀 BẠN THUA";
        profit = -bet;
    }

    addCoins(user, profit);

    if (profit > 0) {
        user.stats.wins++;
    } else if (profit < 0) {
        user.stats.losses++;
    }

    addExp(user, 35);

    saveDB();

    return (
        `🃏 XÌ DÁCH\n\n` +
        `👤 Bài của bạn: ${playerCards.join(", ")} = ${playerTotal}\n` +
        `🤖 Bài nhà cái: ${botCards.join(", ")} = ${botTotal}\n\n` +
        `${result}\n` +
        `💰 ${formatMoneySigned(profit)}\n` +
        `💵 Số dư: ${formatMoney(user.coins)}`
    );
}

// ============================================================
// RÚT BÀI CAO THẤP (MỚI) - rút 1 lá so với bot, ai cao hơn thắng
// ============================================================

function rutBai(user, args) {

    const bet = parseAmount(args[0]);

    if (!Number.isFinite(bet) || bet <= 0) {
        return "❌ Dùng: /rutbai <tiền cược>";
    }

    if (!canUseBet(user, bet)) {
        return `💸 Không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
    }

    const playerCard = drawCards(1)[0];
    const botCard = drawCards(1)[0];

    user.stats.games++;

    let result, profit;

    if (playerCard === botCard) {

        result = "🤝 HÒA";
        profit = 0;

    } else if (playerCard > botCard) {

        result = "🎉 BẠN THẮNG";
        profit = bet * 2;
        user.stats.wins++;

    } else {

        result = "💀 BẠN THUA";
        profit = -bet;
        user.stats.losses++;
    }

    addCoins(user, profit);
    addExp(user, 25);

    saveDB();

    return (
        `🃏 RÚT BÀI CAO THẤP\n\n` +
        `👤 Bài của bạn: ${playerCard}\n` +
        `🤖 Bài nhà cái: ${botCard}\n\n` +
        `${result}\n` +
        `💰 ${formatMoneySigned(profit)}\n` +
        `💵 Số dư: ${formatMoney(user.coins)}`
    );
}

// ============================================================
// XÓC ĐĨA (MỚI) - 4 đĩa đỏ/trắng, cược Chẵn hoặc Lẻ
// ============================================================

function xocDia__orig(user, args) {

    const choice = (args[0] || "").toLowerCase();
    const bet = parseAmount(args[1]);

    if (choice !== "chan" && choice !== "le") {
        return "❌ Dùng: /xocdia chan <tiền cược> hoặc /xocdia le <tiền cược>";
    }

    if (!Number.isFinite(bet) || bet <= 0) {
        return "❌ Số tiền cược không hợp lệ.";
    }

    if (!canUseBet(user, bet)) {
        return `💸 Không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
    }

    const discs = [];

    for (let i = 0; i < 4; i++) {
        discs.push(Math.random() < 0.5 ? "🔴" : "⚪");
    }

    const reds = discs.filter(d => d === "🔴").length;
    const isEven = reds % 2 === 0;
    const result = isEven ? "chan" : "le";

    const won = choice === result;
    // 50/50: thắng ăn x2 tiền cược, thua mất đúng số đã cược
    const profit = won ? bet * 2 : -bet;

    addCoins(user, profit);

    user.stats.games++;

    if (won) {
        user.stats.wins++;
    } else {
        user.stats.losses++;
    }

    addExp(user, 30);

    saveDB();

    return (
        `🎲 XÓC ĐĨA\n\n` +
        `${discs.join(" ")}\n\n` +
        `Số đỏ: ${reds} (${isEven ? "CHẴN" : "LẺ"})\n\n` +
        `${won ? "🎉 THẮNG x2" : "💀 THUA"} ${formatMoneySigned(profit)}\n` +
        `💵 Số dư: ${formatMoney(user.coins)}`
    );
}

// ============================================================
// ĐUA NGỰA / ĐUA XE NHIỀU NGƯỜI CÙNG CƯỢC (MỚI)
// ============================================================

const HORSES = ["🐎 Ngựa 1", "🐎 Ngựa 2", "🐎 Ngựa 3", "🐎 Ngựa 4"];
const CARS = ["🚗 Xe 1", "🚗 Xe 2", "🚗 Xe 3", "🚗 Xe 4"];

const raceLobbies = {};

function raceLabel(kind) {
    return kind === "car" ? "đua xe" : "đua ngựa";
}

function raceCommand(kind) {
    return kind === "car" ? "/duaxe" : "/duangua";
}

function raceEntrants(kind) {
    return kind === "car" ? CARS : HORSES;
}

function settleRace(threadID) {

    const lobby = raceLobbies[threadID];

    if (!lobby || lobby.status !== "open") {
        return null;
    }

    lobby.status = "running";

    if (lobby.timer) {
        clearTimeout(lobby.timer);
        lobby.timer = null;
    }

    const entries = raceEntrants(lobby.kind);
    const winner = rand(1, entries.length);

    const raceLine =
        entries.map(
            (h, i) => (i + 1 === winner ? `${h} 🏆` : h)
        ).join("\n");

    const winners = lobby.bets.filter(b => b.choice === winner);
    const losers = lobby.bets.filter(b => b.choice !== winner);
    const totalPot = lobby.bets.reduce((sum, b) => sum + b.amount, 0);
    const winnerPot = winners.reduce((sum, b) => sum + b.amount, 0);

    let result =
        `${lobby.kind === "car" ? "🏎️ ĐUA XE" : "🏇 ĐUA NGỰA"}\n\n` +
        `${raceLine}\n\n` +
        `🏆 Về nhất: ${entries[winner - 1]}\n` +
        `💰 Tổng cược: ${formatMoney(totalPot)}\n\n`;

    if (!lobby.bets.length) {
        delete raceLobbies[threadID];
        return result + "Không có ai đặt cược.";
    }

    for (const bet of losers) {

        const u = getUser(bet.userID, bet.name);
        u.stats.games++;
        u.stats.losses++;
        trackWeekly(u, 0);
        ensureQuest(u);
        u.quest.gamesPlayed++;
        addHistory(u, `Thua ${raceLabel(lobby.kind)} (-${formatMoney(bet.amount)})`);
    }

    if (!winners.length) {

        result += "💀 Không ai cược đúng — nhà cái giữ tiền.";
        saveDB();
        delete raceLobbies[threadID];
        return result;
    }

    for (const bet of winners) {

        const u = getUser(bet.userID, bet.name);
        const share = Math.floor(totalPot * (bet.amount / winnerPot));
        const profit = share - bet.amount;

        addCoins(u, share);
        u.stats.games++;
        u.stats.wins++;
        addExp(u, 40);
        trackWeekly(u, Math.max(profit, 0));
        ensureQuest(u);
        u.quest.gamesPlayed++;
        addHistory(u, `Thắng ${raceLabel(lobby.kind)} (+${formatMoney(profit)})`);

        result += `🎉 ${u.name}: +${formatMoney(share)} (cược ${formatMoney(bet.amount)})\n`;
    }

    saveDB();
    delete raceLobbies[threadID];

    return result;
}

function multiRaceCommand(api, event, user, args, kind) {

    const threadID = event.threadID;
    const senderID = event.senderID || "unknown";
    const cmd = raceCommand(kind);
    const entries = raceEntrants(kind);
    const sub = (args[0] || "").toLowerCase();

    if (!args.length || sub === "help") {

        return (
            `${kind === "car" ? "🏎️ ĐUA XE" : "🏇 ĐUA NGỰA"} NHIỀU NGƯỜI\n\n` +
            `${cmd} mo              → mở ván cược (45 giây)\n` +
            `${cmd} cuoc <1-${entries.length}> <tiền> → đặt cược\n` +
            `${cmd} chay            → bắt đầu ngay\n` +
            `${cmd} <1-${entries.length}> <tiền>     → đua nhanh 1 mình\n\n` +
            entries.map((e, i) => `${i + 1}. ${e}`).join("\n")
        );
    }

    if (sub === "mo") {

        if (raceLobbies[threadID]?.status === "open") {
            return `❌ Đã có ván ${raceLabel(raceLobbies[threadID].kind)} đang mở. Dùng ${raceCommand(raceLobbies[threadID].kind)} cuoc để tham gia.`;
        }

        const lobby = {
            kind,
            status: "open",
            bets: [],
            timer: null
        };

        raceLobbies[threadID] = lobby;

        lobby.timer = setTimeout(() => {

            const msg = settleRace(threadID);

            if (msg) {
                api.sendMessage(msg, threadID);
            }

        }, 45000);

        return (
            `✅ Đã mở ván ${raceLabel(kind)}!\n\n` +
            `Đặt cược: ${cmd} cuoc <1-${entries.length}> <tiền>\n` +
            `Tự chạy sau 45 giây, hoặc ${cmd} chay để bắt đầu ngay.`
        );
    }

    if (sub === "chay") {

        if (!raceLobbies[threadID] || raceLobbies[threadID].status !== "open") {
            return `❌ Chưa có ván nào. Dùng ${cmd} mo`;
        }

        if (raceLobbies[threadID].kind !== kind) {
            return `❌ Ván đang mở là ${raceLabel(raceLobbies[threadID].kind)}.`;
        }

        return settleRace(threadID) || "❌ Không chạy được ván đua.";
    }

    if (sub === "cuoc") {

        const lobby = raceLobbies[threadID];

        if (!lobby || lobby.status !== "open" || lobby.kind !== kind) {
            return `❌ Chưa có ván ${raceLabel(kind)}. Dùng ${cmd} mo`;
        }

        const choice = Number(args[1]);
        const bet = parseAmount(args[2]);

        if (!Number.isInteger(choice) || choice < 1 || choice > entries.length) {
            return `❌ Dùng: ${cmd} cuoc <1-${entries.length}> <tiền cược>`;
        }

        if (!Number.isFinite(bet) || bet <= 0) {
            return "❌ Số tiền cược không hợp lệ.";
        }

        if (!canUseBet(user, bet)) {
            return `💸 Không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
        }

        if (lobby.bets.some(b => b.userID === senderID)) {
            return "❌ Bạn đã đặt cược trong ván này rồi.";
        }

        addCoins(user, -bet);
        addHistory(user, `Cược ${raceLabel(kind)} ${entries[choice - 1]} (-${formatMoney(bet)})`);

        lobby.bets.push({
            userID: senderID,
            name: user.name,
            choice,
            amount: bet
        });

        saveDB();

        return (
            `✅ ${user.name} cược ${formatMoney(bet)} vào ${entries[choice - 1]}\n` +
            `👥 Số người cược: ${lobby.bets.length}\n` +
            `💵 Số dư: ${formatMoney(user.coins)}`
        );
    }

    const choice = Number(args[0]);
    const bet = parseAmount(args[1]);

    if (
        !Number.isInteger(choice) ||
        choice < 1 ||
        choice > entries.length
    ) {
        return `❌ Dùng: ${cmd} <1-${entries.length}> <tiền cược> hoặc ${cmd} mo`;
    }

    if (!Number.isFinite(bet) || bet <= 0) {
        return "❌ Số tiền cược không hợp lệ.";
    }

    if (!canUseBet(user, bet)) {
        return `💸 Không đủ tiền. Số dư: ${formatMoney(user.coins)}`;
    }

    const winner = rand(1, entries.length);

    const raceLine =
        entries.map(
            (h, i) => (i + 1 === winner ? `${h} 🏆` : h)
        ).join("\n");

    user.stats.games++;

    if (winner === choice) {

        const profit = bet * (entries.length - 1);

        addCoins(user, profit);
        user.stats.wins++;
        addExp(user, 40);

        saveDB();

        return (
            `${kind === "car" ? "🏎️ ĐUA XE" : "🏇 ĐUA NGỰA"}\n\n${raceLine}\n\n` +
            `🎉 ${entries[winner - 1]} về nhất — BẠN THẮNG!\n` +
            `💰 ${formatMoneySigned(profit)}\n` +
            `💵 Số dư: ${formatMoney(user.coins)}`
        );
    }

    addCoins(user, -bet);
    user.stats.losses++;

    saveDB();

    return (
        `${kind === "car" ? "🏎️ ĐUA XE" : "🏇 ĐUA NGỰA"}\n\n${raceLine}\n\n` +
        `💀 ${entries[winner - 1]} về nhất — BẠN THUA\n` +
        `💰 ${formatMoneySigned(-bet)}\n` +
        `💵 Số dư: ${formatMoney(user.coins)}`
    );
}

// ============================================================
// XỔ SỐ CHUNG (MỚI)
// ============================================================

function lotteryCommand(user, args, senderID) {

    if (!args.length) {

        const myTickets = db.lottery.tickets[senderID] || 0;
        const totalTickets =
            Object.values(db.lottery.tickets)
                .reduce((a, b) => a + b, 0);

        return (
            `🎟️ XỔ SỐ CHUNG\n\n` +
            `💰 Quỹ hiện tại: ${formatMoney(db.lottery.pool)}\n` +
            `🎫 Tổng số vé đã bán: ${totalTickets}\n` +
            `🎫 Vé của bạn: ${myTickets}\n\n` +
            `Giá vé: ${formatMoney(CONFIG.LOTTERY_TICKET_PRICE)}/vé\n\n` +
            `/xoso mua <số lượng>\n` +
            (isAdmin(senderID, user) ? `/xoso quay  (admin - quay số)\n` : "")
        );
    }

    const sub = args[0].toLowerCase();

    if (sub === "mua") {

        const count = Number(args[1]);

        if (!Number.isInteger(count) || count <= 0) {
            return "❌ Dùng: /xoso mua <số lượng>";
        }

        const cost = count * CONFIG.LOTTERY_TICKET_PRICE;

        if (!canUseBet(user, cost)) {
            return `💸 Không đủ tiền. Cần ${formatMoney(cost)}, bạn có ${formatMoney(user.coins)}`;
        }

        addCoins(user, -cost);

        db.lottery.pool += cost;
        db.lottery.tickets[senderID] =
            (db.lottery.tickets[senderID] || 0) + count;

        addHistory(user, `Mua ${count} vé xổ số (-${formatMoney(cost)})`);

        saveDB();

        return (
            `🎟️ Đã mua ${count} vé!\n\n` +
            `💰 Quỹ hiện tại: ${formatMoney(db.lottery.pool)}\n` +
            `💵 Số dư của bạn: ${formatMoney(user.coins)}`
        );
    }

    if (sub === "quay") {

        if (!isAdmin(senderID, user)) {
            return "❌ Chỉ ADMIN mới được quay số.";
        }

        const ticketOwners = Object.entries(db.lottery.tickets);

        const totalTickets =
            ticketOwners.reduce((sum, [, c]) => sum + c, 0);

        if (totalTickets === 0) {
            return "❌ Chưa có ai mua vé.";
        }

        // Chọn người thắng theo trọng số số vé đã mua
        let roll = rand(1, totalTickets);
        let winnerID = null;

        for (const [id, count] of ticketOwners) {
            roll -= count;
            if (roll <= 0) {
                winnerID = id;
                break;
            }
        }

        const fee = Math.floor(db.lottery.pool * CONFIG.LOTTERY_FEE_PERCENT);
        const prize = db.lottery.pool - fee;

        const winner = getUser(winnerID, "Người chơi");

        addCoins(winner, prize);
        addHistory(winner, `Trúng xổ số chung: ${formatMoney(prize)}`);

        const poolBefore = db.lottery.pool;

        db.lottery.pool = 0;
        db.lottery.tickets = {};

        saveDB();

        return (
            `🎉🎉🎉 KẾT QUẢ XỔ SỐ 🎉🎉🎉\n\n` +
            `💰 Quỹ: ${formatMoney(poolBefore)}\n` +
            `🏆 Người trúng: ${winner.name}\n` +
            `💵 Nhận được: ${formatMoney(prize)}\n\n` +
            `Vòng xổ số mới bắt đầu!`
        );
    }

    return "❌ Dùng: /xoso, /xoso mua <số lượng> hoặc /xoso quay";
}

// ============================================================
// CARO (TIC-TAC-TOE) 2 NGƯỜI CHƠI (MỚI)
// ============================================================

const caroGames = {};

function renderCaroBoard(board) {

    return board.map(
        (cell, i) => cell || String(i + 1)
    ).reduce(
        (str, cell, i) => {
            str += ` ${cell} `;
            if (i % 3 !== 2) str += "|";
            if (i % 3 === 2 && i !== 8) str += "\n-----------\n";
            return str;
        },
        ""
    );
}

const CARO_WIN_LINES = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6]
];

function checkCaroWinner(board) {

    for (const [a, b, c] of CARO_WIN_LINES) {
        if (board[a] && board[a] === board[b] && board[b] === board[c]) {
            return board[a];
        }
    }

    if (board.every(c => c)) {
        return "draw";
    }

    return null;
}

function caroCommand(event, args) {

    const threadID = event.threadID;
    const senderID = event.senderID || "unknown";

    if (!args.length) {

        return (
            `⭕ CARO (X vs O)\n\n` +
            `/caro thach  (trả lời tin nhắn đối thủ)\n` +
            `/danh <1-9>  (đánh vào ô)\n` +
            `/caro huy    (huỷ ván đang chơi)\n\n` +
            `Rủ AI: tag hoặc reply tin bot rồi nhắn "chơi caro" / "chơi x o"`
        );
    }

    const sub = args[0].toLowerCase();

    if (sub === "huy" || sub === "hủy") {

        if (!caroGames[threadID]) {
            return "❌ Không có ván nào đang diễn ra.";
        }

        delete caroGames[threadID];

        return "✅ Đã huỷ ván caro.";
    }

    if (sub === "thach" || sub === "thách") {

        if (caroGames[threadID]) {
            return "❌ Đã có ván đang diễn ra trong đoạn chat này. Dùng /caro huy để huỷ trước.";
        }

        const targetID = event.messageReply?.senderID;

        if (!targetID) {
            return "❌ Bạn cần TRẢ LỜI (reply) tin nhắn của đối thủ để thách đấu.";
        }

        if (targetID === senderID) {
            return "❌ Không thể tự thách đấu chính mình.";
        }

        caroGames[threadID] = {
            board: Array(9).fill(null),
            X: senderID,
            O: targetID,
            turn: "X"
        };

        return (
            `⭕ VÁN CARO BẮT ĐẦU!\n\n` +
            `❌ X: ${event.senderName || "Người chơi 1"}\n` +
            `⭕ O: ${event.messageReply?.senderName || "Người chơi 2"}\n\n` +
            renderCaroBoard(caroGames[threadID].board) +
            `\n\nLượt của X. Đánh bằng /danh <1-9>`
        );
    }

    return "❌ Dùng: /caro thach, /caro huy";
}

function caroMove(event, args) {

    const threadID = event.threadID;
    const senderID = event.senderID || "unknown";

    const game = caroGames[threadID];

    if (!game) {
        return "❌ Chưa có ván caro nào. Dùng /caro thach để bắt đầu.";
    }

    const mySymbol =
        senderID === game.X ? "X" :
        (senderID === game.O ? "O" : null);

    if (!mySymbol) {
        return "❌ Bạn không tham gia ván này.";
    }

    if (mySymbol !== game.turn) {
        return "❌ Chưa tới lượt bạn.";
    }

    const pos = Number(args[0]);

    if (!Number.isInteger(pos) || pos < 1 || pos > 9) {
        return "❌ Dùng: /danh <1-9>";
    }

    const idx = pos - 1;

    if (game.board[idx]) {
        return "❌ Ô này đã được đánh rồi.";
    }

    game.board[idx] = mySymbol;

    const winner = checkCaroWinner(game.board);

    if (winner === "draw") {

        delete caroGames[threadID];

        return (
            renderCaroBoard(game.board) +
            `\n\n🤝 HÒA! Ván kết thúc.`
        );
    }

    if (winner) {

        delete caroGames[threadID];

        return (
            renderCaroBoard(game.board) +
            `\n\n🎉 ${winner} THẮNG!`
        );
    }

    game.turn = game.turn === "X" ? "O" : "X";

    return (
        renderCaroBoard(game.board) +
        `\n\nLượt của ${game.turn}. Đánh bằng /danh <1-9>`
    );
}

// ============================================================
// Ô ĂN QUAN (MỚI)
//
// Bàn 12 ô theo vòng tròn: idx 0-4 = 5 ô dân bên A, idx 5 = ô quan,
// idx 6-10 = 5 ô dân bên B, idx 11 = ô quan còn lại. Hướng rải +1 =
// "phai"/"thuan" (tăng dần idx), -1 = "trai"/"nghich" (giảm dần idx).
//
// Quy tắc được lập trình (ghi rõ vì luật dân gian có nhiều dị bản):
// - Rải mỗi ô 1 quân theo hướng đã chọn.
// - Hạt cuối rơi vào ô dân đang có quân -> bốc hết ô đó rải tiếp.
// - Hạt cuối rơi vào ô dân đang trống -> dừng, ăn hết ô liền kề tiếp
//   theo (nếu có quân, kể cả ô quan còn nguyên chưa ai chạm - "ăn quan
//   non"), có thể ăn liên tiếp nhiều ô cho đến khi gặp ô trống thật sự.
// - Hạt cuối rơi thẳng vào ô quan (còn sống) -> dừng lượt ngay, KHÔNG
//   được ăn tiếp (không được bốc quân từ ô quan lên rải).
// - 1 ô quan bị ăn = quy đổi CONFIG.OAQ_QUAN_VALUE điểm dân, ô đó "chết"
//   vĩnh viễn (bị bỏ qua khi rải từ đó về sau).
// - Đến lượt 1 bên mà toàn bộ 5 ô dân của bên đó đều trống (không có
//   nước đi) -> bên kia thu hết toàn bộ quân còn sót trên bàn (kể cả
//   quan chưa bị ăn), ván kết thúc ngay (đây là cách đơn giản hoá phổ
//   biến trong các bản game Ô ăn quan điện tử, thay cho luật "vay quân"
//   truyền thống, để đảm bảo ván luôn có điểm dừng).
// ============================================================

const oaqGames = {}; // threadID -> game

function oaqCreateBoard() {
    const board = [];
    for (let i = 0; i < 12; i++) {
        if (i === 5 || i === 11) {
            board.push({ quan: true, seeds: 0, dead: false });
        } else {
            board.push({ quan: false, seeds: 5, dead: false });
        }
    }
    return board;
}

function oaqOwnerCells(side) {
    return side === "A" ? [0, 1, 2, 3, 4] : [6, 7, 8, 9, 10];
}

function oaqPitToIndex(side, pit) {
    return side === "A" ? pit - 1 : 11 - pit;
}

function oaqIndexToPit(idx) {
    if (idx >= 0 && idx <= 4) return { side: "A", pit: idx + 1 };
    if (idx >= 6 && idx <= 10) return { side: "B", pit: 11 - idx };
    return null;
}

function oaqParseDirection(text) {
    const t = (text || "").toLowerCase().trim();
    if (["phai", "phải", "thuan", "thuận", "p", "cw"].includes(t)) return 1;
    if (["trai", "trái", "nghich", "nghịch", "t", "ccw"].includes(t)) return -1;
    return null;
}

function oaqNextIndex(idx, dir) {
    return (idx + dir + 12) % 12;
}

function oaqNextLiveIndex(board, idx, dir) {
    let next = oaqNextIndex(idx, dir);
    let guard = 0;
    while (board[next].dead && guard < 12) {
        next = oaqNextIndex(next, dir);
        guard++;
    }
    return next;
}

// Rải quân từ startIdx theo hướng dir. Trả về { capturedValue, capturedCells, stoppedOnQuan }
function oaqSow(board, startIdx, dir) {
    let seedsInHand = board[startIdx].seeds;
    board[startIdx].seeds = 0;

    let idx = startIdx;
    let guard = 0;
    let stoppedOnQuan = false;

    // FIX: khi cả 2 ô quan đã bị ăn, chỉ còn 10 ô dân rải vòng tròn cho
    // nhau -> có thể sinh ra chuỗi "bốc lên rải tiếp" rất dài (hàng chục
    // nghìn bước) trước khi tự nhiên gặp ô trống. Giới hạn cũ (3000) có
    // thể bị chạm giữa chừng và làm MẤT quân đang cầm trên tay (không
    // bảo toàn tổng số quân) -> đây chính là lỗi "đi ô ăn quan bị lỗi".
    // Nâng giới hạn lên rất cao (đủ cho mọi ván thực tế, tính gần như
    // tức thời) và nếu vẫn chạm giới hạn thì trả hết số quân còn cầm
    // trên tay về đúng ô đang đứng, dừng lượt an toàn, KHÔNG bao giờ để
    // mất quân.
    const SOW_SAFETY_LIMIT = 200000;

    while (seedsInHand > 0 && guard < SOW_SAFETY_LIMIT) {
        idx = oaqNextLiveIndex(board, idx, dir);
        board[idx].seeds += 1;
        seedsInHand -= 1;
        guard++;

        if (seedsInHand === 0) {
            if (board[idx].quan) {
                stoppedOnQuan = true;
                break;
            }
            if (board[idx].seeds >= 2) {
                seedsInHand = board[idx].seeds;
                board[idx].seeds = 0;
            }
        }
    }

    if (seedsInHand > 0) {
        // Chạm giới hạn an toàn: trả lại toàn bộ quân còn cầm trên tay
        // vào đúng ô đang đứng để KHÔNG BAO GIỜ làm mất quân, rồi dừng
        // lượt (không xét ăn) như trường hợp dừng ở ô quan.
        board[idx].seeds += seedsInHand;
        seedsInHand = 0;
        stoppedOnQuan = true;
    }

    const capturedCells = [];
    let capturedValue = 0;

    if (!stoppedOnQuan) {
        let checkIdx = idx;

        while (true) {
            const nextIdx = oaqNextLiveIndex(board, checkIdx, dir);
            const cell = board[nextIdx];
            const hasValue = cell.seeds > 0 || (cell.quan && !cell.dead);

            if (!hasValue) break;

            let value = cell.seeds;

            if (cell.quan && !cell.dead) {
                value += CONFIG.OAQ_QUAN_VALUE;
                cell.dead = true;
            }

            cell.seeds = 0;
            capturedValue += value;
            capturedCells.push(nextIdx);
            checkIdx = nextIdx;
        }
    }

    return { capturedValue, capturedCells, stoppedOnQuan };
}

function oaqGetLegalMoves(game, side) {
    const moves = [];

    for (const idx of oaqOwnerCells(side)) {
        if (game.board[idx].seeds > 0) {
            const pit = oaqIndexToPit(idx).pit;
            moves.push({ pit, dir: "phai" });
            moves.push({ pit, dir: "trai" });
        }
    }

    return moves;
}

function oaqApplyMove(game, side, pit, dirStr) {

    if (game.status !== "playing") {
        return { error: "Ván đã kết thúc." };
    }

    if (game.turn !== side) {
        return { error: "Chưa tới lượt bạn." };
    }

    if (!Number.isInteger(pit) || pit < 1 || pit > 5) {
        return { error: "Ô phải từ 1 đến 5." };
    }

    const dir = oaqParseDirection(dirStr);

    if (dir === null) {
        return { error: "Hướng đi không hợp lệ. Dùng: trai hoặc phai." };
    }

    const startIdx = oaqPitToIndex(side, pit);

    if (game.board[startIdx].seeds <= 0) {
        return { error: "Ô này không có quân." };
    }

    const { capturedValue, capturedCells } = oaqSow(game.board, startIdx, dir);

    if (side === "A") game.scoreA += capturedValue;
    else game.scoreB += capturedValue;

    const otherSide = side === "A" ? "B" : "A";
    const otherHasSeeds = oaqOwnerCells(otherSide).some(i => game.board[i].seeds > 0);

    if (!otherHasSeeds) {
        let sweep = 0;

        for (let i = 0; i < 12; i++) {
            const cell = game.board[i];

            if (cell.seeds > 0) {
                sweep += cell.seeds;
                cell.seeds = 0;
            }

            if (cell.quan && !cell.dead) {
                sweep += CONFIG.OAQ_QUAN_VALUE;
                cell.dead = true;
            }
        }

        if (side === "A") game.scoreA += sweep;
        else game.scoreB += sweep;

        game.status = "finished";
        game.sweep = sweep;
    } else {
        game.turn = otherSide;
    }

    return { capturedValue, capturedCells };
}

function oaqCloneBoard(board) {
    return board.map(c => ({ ...c }));
}

function oaqSimulateMove(board, scoreA, scoreB, turn, pit, dirStr) {
    const clonedBoard = oaqCloneBoard(board);
    const dir = oaqParseDirection(dirStr);
    const startIdx = oaqPitToIndex(turn, pit);
    const { capturedValue } = oaqSow(clonedBoard, startIdx, dir);

    let newScoreA = scoreA;
    let newScoreB = scoreB;

    if (turn === "A") newScoreA += capturedValue;
    else newScoreB += capturedValue;

    const otherSide = turn === "A" ? "B" : "A";
    const otherHasSeeds = oaqOwnerCells(otherSide).some(i => clonedBoard[i].seeds > 0);
    let finished = false;

    if (!otherHasSeeds) {
        let sweep = 0;

        for (let i = 0; i < 12; i++) {
            const cell = clonedBoard[i];

            if (cell.seeds > 0) {
                sweep += cell.seeds;
                cell.seeds = 0;
            }

            if (cell.quan && !cell.dead) {
                sweep += CONFIG.OAQ_QUAN_VALUE;
                cell.dead = true;
            }
        }

        if (turn === "A") newScoreA += sweep;
        else newScoreB += sweep;

        finished = true;
    }

    return {
        board: clonedBoard,
        scoreA: newScoreA,
        scoreB: newScoreB,
        turn: finished ? turn : otherSide,
        finished
    };
}

function oaqMinimax(state, depth, maximizingSide) {

    if (state.finished || depth === 0) {
        const diff = state.scoreA - state.scoreB;
        return maximizingSide === "A" ? diff : -diff;
    }

    const moves = oaqGetLegalMoves({ board: state.board }, state.turn);

    if (moves.length === 0) {
        const diff = state.scoreA - state.scoreB;
        return maximizingSide === "A" ? diff : -diff;
    }

    const isMaximizing = state.turn === maximizingSide;
    let best = isMaximizing ? -Infinity : Infinity;

    for (const move of moves) {
        const nextState = oaqSimulateMove(state.board, state.scoreA, state.scoreB, state.turn, move.pit, move.dir);
        const val = oaqMinimax(nextState, depth - 1, maximizingSide);

        if (isMaximizing) best = Math.max(best, val);
        else best = Math.min(best, val);
    }

    return best;
}

// Bot chọn nước đi bằng minimax (nhìn trước OAQ_BOT_THINK_DEPTH nước)
function oaqChooseBotMove(game, side) {
    const moves = oaqGetLegalMoves(game, side);

    if (moves.length === 0) return null;

    let bestMove = moves[0];
    let bestScore = -Infinity;

    for (const move of moves) {
        const nextState = oaqSimulateMove(game.board, game.scoreA, game.scoreB, side, move.pit, move.dir);
        const score = oaqMinimax(nextState, CONFIG.OAQ_BOT_THINK_DEPTH - 1, side);

        if (score > bestScore) {
            bestScore = score;
            bestMove = move;
        }
    }

    return bestMove;
}

function oaqRenderTextBoard(game) {

    const cellStr = (idx) => {
        const c = game.board[idx];
        if (c.quan) return c.dead ? "—" : `Q${c.seeds}`;
        return `${c.seeds}`;
    };

    const top = [10, 9, 8, 7, 6].map(i => cellStr(i).padStart(3)).join(" ");
    const bottom = [0, 1, 2, 3, 4].map(i => cellStr(i).padStart(3)).join(" ");

    return (
        `🎲 Ô ĂN QUAN\n\n` +
        `[${cellStr(11)}]  ${top}\n` +
        `      ${bottom}  [${cellStr(5)}]\n` +
        `      (B1-B5 hàng trên, A1-A5 hàng dưới, [Q] 2 đầu)\n\n` +
        `👤 A — ${game.playerA.name}: ${game.scoreA} điểm\n` +
        `👤 B — ${game.playerB.name}: ${game.scoreB} điểm` +
        (game.status === "playing"
            ? `\n\n➡️ Lượt của: ${game.turn === "A" ? game.playerA.name : game.playerB.name} (bên ${game.turn})`
            : `\n\n🏁 Ván đã kết thúc.`)
    );
}

function oaqRenderBoardImage(game) {
    if (!canvasLib) return null;

    const { createCanvas } = canvasLib;
    const width = 960, height = 480;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext("2d");

    // Nền phòng chơi
    const roomBg = ctx.createLinearGradient(0, 0, 0, height);
    roomBg.addColorStop(0, "#2d1b0e");
    roomBg.addColorStop(1, "#1a0f08");
    ctx.fillStyle = roomBg;
    ctx.fillRect(0, 0, width, height);

    // ---------- Thanh điểm số trên cùng ----------
    function drawPlayerBadge(x, align, side, name, score, color) {
        const isTurn = game.status === "playing" && game.turn === side;
        ctx.textAlign = align;

        ctx.fillStyle = isTurn ? "#fbbf24" : "#e5e7eb";
        ctx.font = "bold 20px sans-serif";
        ctx.fillText(`${side === "A" ? "🅰️" : "🅱️"} ${name}`, x, 34);

        ctx.fillStyle = color;
        ctx.font = "bold 28px sans-serif";
        ctx.fillText(`${score} điểm`, x, 64);

        if (isTurn) {
            ctx.fillStyle = "#fbbf24";
            ctx.font = "13px sans-serif";
            ctx.fillText("▶ đang đến lượt", x, 84);
        }
    }

    drawPlayerBadge(36, "left", "B", game.playerB.name, game.scoreB, "#f87171");
    drawPlayerBadge(width - 36, "right", "A", game.playerA.name, game.scoreA, "#60a5fa");

    // ---------- Bàn gỗ ----------
    const boardX = 50, boardY = 110, boardW = width - 100, boardH = height - 200;
    const woodGrad = ctx.createLinearGradient(boardX, boardY, boardX, boardY + boardH);
    woodGrad.addColorStop(0, "#a0632f");
    woodGrad.addColorStop(0.5, "#8a5228");
    woodGrad.addColorStop(1, "#6f4220");
    ctx.fillStyle = woodGrad;
    drawRoundedRect(ctx, boardX, boardY, boardW, boardH, 28);
    ctx.fill();
    ctx.strokeStyle = "#4a2c14";
    ctx.lineWidth = 5;
    drawRoundedRect(ctx, boardX, boardY, boardW, boardH, 28);
    ctx.stroke();

    const quanW = 110;
    const cellW = (boardW - quanW * 2) / 5;
    const cellH = boardH / 2;

    function drawSeeds(cx, cy, radius, count) {
        if (count <= 0) return;

        if (count > 12) {
            ctx.fillStyle = "#fffbeb";
            ctx.font = "bold 22px sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(count), cx, cy);
            ctx.textBaseline = "alphabetic";
            return;
        }

        const dotR = Math.max(3, radius / 7);
        for (let i = 0; i < count; i++) {
            const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
            const ringR = count === 1 ? 0 : radius * 0.55;
            const dx = cx + Math.cos(angle) * ringR;
            const dy = cy + Math.sin(angle) * ringR;

            ctx.beginPath();
            ctx.arc(dx, dy, dotR, 0, Math.PI * 2);
            ctx.fillStyle = "#fde68a";
            ctx.fill();
            ctx.strokeStyle = "#92400e";
            ctx.lineWidth = 1;
            ctx.stroke();
        }
    }

    function drawDanPit(x, y, w, h, label, seeds, highlight) {
        const cx = x + w / 2;
        const cy = y + h / 2;
        const radius = Math.min(w, h) / 2 - 8;

        if (highlight) {
            ctx.beginPath();
            ctx.arc(cx, cy, radius + 8, 0, Math.PI * 2);
            ctx.strokeStyle = "#fbbf24";
            ctx.lineWidth = 3;
            ctx.stroke();
        }

        const pitGrad = ctx.createRadialGradient(cx, cy - radius * 0.3, radius * 0.2, cx, cy, radius);
        pitGrad.addColorStop(0, "#fefce8");
        pitGrad.addColorStop(1, "#eaddc0");
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = pitGrad;
        ctx.fill();
        ctx.strokeStyle = "#5c3a1e";
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.fillStyle = "#78350f";
        ctx.font = "bold 12px sans-serif";
        ctx.fillText(label, cx, y + 16);

        drawSeeds(cx, cy + 4, radius - 8, seeds);
    }

    function drawQuanPit(x, w, alive, seeds, side) {
        const cx = x + w / 2;
        const cy = boardY + boardH / 2;
        const rx = w / 2 - 10;
        const ry = boardH / 2 - 10;

        const quanGrad = ctx.createRadialGradient(cx, cy, 5, cx, cy, Math.max(rx, ry));
        if (alive) {
            quanGrad.addColorStop(0, "#fef3c7");
            quanGrad.addColorStop(1, "#d97706");
        } else {
            quanGrad.addColorStop(0, "#6b7280");
            quanGrad.addColorStop(1, "#374151");
        }

        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = quanGrad;
        ctx.fill();
        ctx.strokeStyle = "#3f2410";
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.textAlign = "center";
        ctx.fillStyle = alive ? "#4a2c14" : "#e5e7eb";
        ctx.font = "bold 15px sans-serif";
        ctx.fillText("QUAN", cx, cy - ry + 26);

        ctx.font = "bold 26px sans-serif";
        ctx.fillStyle = alive ? "#4a2c14" : "#d1d5db";
        ctx.fillText(alive ? "★" : "✕", cx, cy - 4);

        if (seeds > 0) {
            ctx.font = "13px sans-serif";
            ctx.fillStyle = alive ? "#4a2c14" : "#d1d5db";
            ctx.fillText(`+${seeds}`, cx, cy + 20);
        }

        ctx.font = "11px sans-serif";
        ctx.fillStyle = alive ? "#78350f" : "#9ca3af";
        ctx.fillText(alive ? "còn quan" : "đã ăn", cx, cy + ry - 14);
    }

    const activeSideCells = game.status === "playing" ? (game.turn === "A" ? [0, 1, 2, 3, 4] : [6, 7, 8, 9, 10]) : [];

    drawQuanPit(boardX, quanW, !game.board[11].dead, game.board[11].seeds, "left");

    [10, 9, 8, 7, 6].forEach((idx, i) => {
        const x = boardX + quanW + i * cellW;
        drawDanPit(x, boardY, cellW, cellH, `B${5 - i}`, game.board[idx].seeds, activeSideCells.includes(idx));
    });

    [0, 1, 2, 3, 4].forEach((idx, i) => {
        const x = boardX + quanW + i * cellW;
        drawDanPit(x, boardY + cellH, cellW, cellH, `A${i + 1}`, game.board[idx].seeds, activeSideCells.includes(idx));
    });

    drawQuanPit(boardX + boardW - quanW, quanW, !game.board[5].dead, game.board[5].seeds, "right");

    // ---------- Thanh trạng thái dưới cùng ----------
    const statusY = height - 46;
    const statusText = game.status === "playing"
        ? `➡️  Lượt của ${game.turn === "A" ? game.playerA.name : game.playerB.name}  (bên ${game.turn})`
        : "🏁  Ván đã kết thúc";

    ctx.font = "bold 18px sans-serif";
    const textW = ctx.measureText(statusText).width;
    const pillW = textW + 48;
    const pillX = width / 2 - pillW / 2;

    ctx.fillStyle = "rgba(0,0,0,0.35)";
    drawRoundedRect(ctx, pillX, statusY - 24, pillW, 40, 20);
    ctx.fill();

    ctx.textAlign = "center";
    ctx.fillStyle = "#fde68a";
    ctx.fillText(statusText, width / 2, statusY + 2);

    ensureCacheDir();
    const filePath = `${CARD_CACHE_DIR}/oaq_${game.threadID}_${Date.now()}.png`;
    fs.writeFileSync(filePath, canvas.toBuffer("image/png"));

    return filePath;
}

function oaqCreateGame(threadID, playerA, playerB, bet) {
    return {
        threadID,
        board: oaqCreateBoard(),
        playerA,
        playerB,
        turn: "A",
        scoreA: 0,
        scoreB: 0,
        bet: bet || 0,
        status: "playing",
        createdAt: Date.now()
    };
}

// Kết thúc ván: forcedWinner = "A"/"B" (xin thua) hoặc null (tự tính theo điểm).
// Trả về text kết quả, xử lý luôn thanh toán tiền cược (nếu có).
function oaqFinishGame(game, forcedWinner) {

    let winnerSide = forcedWinner;

    if (!winnerSide) {
        if (game.scoreA > game.scoreB) winnerSide = "A";
        else if (game.scoreB > game.scoreA) winnerSide = "B";
        else winnerSide = "draw";
    }

    let resultText;

    if (winnerSide === "draw") {

        resultText = `🤝 HÒA! ${game.scoreA} - ${game.scoreB} điểm.`;

        if (game.bet > 0) {
            if (!game.playerA.isBot) {
                getUser(game.playerA.id, game.playerA.name).coins += game.bet;
            }
            if (!game.playerB.isBot) {
                getUser(game.playerB.id, game.playerB.name).coins += game.bet;
            }
            saveDB();
            resultText += `\n💰 Hoà nên hoàn lại tiền cược cho cả 2 bên.`;
        }
    } else {

        const winner = winnerSide === "A" ? game.playerA : game.playerB;
        const loser = winnerSide === "A" ? game.playerB : game.playerA;

        resultText = `🎉 ${winner.name} (bên ${winnerSide}) THẮNG! ${game.scoreA} - ${game.scoreB} điểm.`;

        if (game.bet > 0) {
            if (!winner.isBot) {
                const wu = getUser(winner.id, winner.name);
                wu.coins += game.bet * 2;
                addHistory(wu, `Thắng cược Ô ăn quan: +${formatMoney(game.bet)}`);
            }
            if (!loser.isBot) {
                const lu = getUser(loser.id, loser.name);
                addHistory(lu, `Thua cược Ô ăn quan: -${formatMoney(game.bet)}`);
            }
            saveDB();
            resultText += `\n💰 Tiền cược ${formatMoney(game.bet)} → về tay ${winner.name}.`;
        }
    }

    game.status = "finished";
    delete oaqGames[game.threadID];

    return resultText;
}

async function oaqCommand(api, event, user, args) {

    const threadID = event.threadID;
    const senderID = event.senderID || "unknown";
    const senderName = event.senderName || user.name || "Người chơi";

    const sub = (args[0] || "").toLowerCase();

    if (!sub || sub === "luat" || sub === "help") {
        return (
            `🎲 Ô ĂN QUAN\n\n` +
            `Bàn có 10 ô dân (mỗi ô 5 quân) và 2 ô quan (2 đầu bàn, mỗi ô 1 quân quan).\n` +
            `Mỗi lượt: bốc hết quân ở 1 ô dân của mình, rải mỗi ô 1 quân theo 1 hướng.\n` +
            `• Hạt cuối rơi vào ô đang có quân → bốc hết ô đó lên rải tiếp.\n` +
            `• Hạt cuối rơi vào ô TRỐNG → dừng, ăn hết ô liền kề tiếp theo (nếu có quân), có thể ăn liên tiếp.\n` +
            `• Hạt cuối rơi thẳng vào ô QUAN → dừng lượt, không ăn được gì.\n` +
            `• Hết quân dân 1 bên → bên kia thu hết quân còn lại trên bàn, ván kết thúc.\n` +
            `• 1 ô quan bị ăn = ${CONFIG.OAQ_QUAN_VALUE} điểm dân.\n\n` +
            `📋 LỆNH:\n` +
            `/oaq bot [cược] — chơi với bot (bot tính nước đi thông minh)\n` +
            `/oaq thach [cược] — thách đấu người khác (reply tin nhắn đối thủ)\n` +
            `/oaq danh <ô 1-5> <trai|phai> — đánh 1 nước\n` +
            `/oaq xem — xem bàn cờ dạng chữ\n` +
            `/oaq anh — xem bàn cờ dạng ảnh\n` +
            `/oaq huy — xin thua / huỷ ván đang chơi`
        );
    }

    if (sub === "bot") {

        if (oaqGames[threadID]) {
            return "❌ Đang có ván Ô ăn quan diễn ra trong đoạn chat này. Dùng /oaq huy để huỷ trước.";
        }

        const bet = args[1] ? parseAmount(args[1]) : 0;

        if (args[1] && (!Number.isFinite(bet) || bet <= 0)) {
            return "❌ Số tiền cược không hợp lệ.";
        }

        if (bet > CONFIG.OAQ_MAX_BET) {
            return `❌ Cược tối đa ${formatMoney(CONFIG.OAQ_MAX_BET)}.`;
        }

        if (bet > 0) {
            if (bet > user.coins) {
                return `💸 Không đủ tiền mặt để cược. Số dư: ${formatMoney(user.coins)}`;
            }
            user.coins -= bet;
            saveDB();
        }

        oaqGames[threadID] = oaqCreateGame(
            threadID,
            { id: senderID, name: senderName, isBot: false },
            { id: "bot", name: "🤖 Bot", isBot: true },
            bet
        );

        return (
            `🎲 VÁN Ô ĂN QUAN BẮT ĐẦU!\n\n` +
            `👤 A: ${senderName}\n🤖 B: Bot` +
            (bet > 0 ? `\n💰 Cược: ${formatMoney(bet)}` : "") +
            `\n\n` +
            oaqRenderTextBoard(oaqGames[threadID]) +
            `\n\nĐánh bằng: /oaq danh <ô 1-5> <trai|phai>`
        );
    }

    if (sub === "thach") {

        if (oaqGames[threadID]) {
            return "❌ Đang có ván Ô ăn quan diễn ra trong đoạn chat này. Dùng /oaq huy để huỷ trước.";
        }

        const targetID = event.messageReply?.senderID;

        if (!targetID) {
            return "❌ Bạn cần TRẢ LỜI (reply) tin nhắn của đối thủ để thách đấu.";
        }

        if (targetID === senderID) {
            return "❌ Không thể tự thách đấu chính mình.";
        }

        const bet = args[1] ? parseAmount(args[1]) : 0;

        if (args[1] && (!Number.isFinite(bet) || bet <= 0)) {
            return "❌ Số tiền cược không hợp lệ.";
        }

        if (bet > CONFIG.OAQ_MAX_BET) {
            return `❌ Cược tối đa ${formatMoney(CONFIG.OAQ_MAX_BET)}.`;
        }

        const targetName = event.messageReply?.senderName || "Đối thủ";
        const targetUser = getUser(targetID, targetName);

        if (bet > 0) {
            if (bet > user.coins) {
                return `💸 Bạn không đủ tiền để cược ${formatMoney(bet)}.`;
            }
            if (bet > targetUser.coins) {
                return `💸 ${targetName} không đủ tiền để cược ${formatMoney(bet)}.`;
            }
            user.coins -= bet;
            targetUser.coins -= bet;
            saveDB();
        }

        oaqGames[threadID] = oaqCreateGame(
            threadID,
            { id: senderID, name: senderName, isBot: false },
            { id: targetID, name: targetName, isBot: false },
            bet
        );

        return (
            `🎲 VÁN Ô ĂN QUAN BẮT ĐẦU!\n\n` +
            `👤 A: ${senderName}\n👤 B: ${targetName}` +
            (bet > 0 ? `\n💰 Cược mỗi bên: ${formatMoney(bet)}` : "") +
            `\n\n` +
            oaqRenderTextBoard(oaqGames[threadID]) +
            `\n\nĐánh bằng: /oaq danh <ô 1-5> <trai|phai>`
        );
    }

    const game = oaqGames[threadID];

    if (sub === "huy") {

        if (!game) return "❌ Không có ván Ô ăn quan nào đang diễn ra.";

        const mySide =
            senderID === game.playerA.id ? "A" :
            (senderID === game.playerB.id ? "B" : null);

        if (!mySide) return "❌ Bạn không tham gia ván này.";

        if (game.playerB.isBot) {
            if (game.bet > 0) {
                user.coins += game.bet;
                saveDB();
            }
            delete oaqGames[threadID];
            return "✅ Đã huỷ ván. Tiền cược (nếu có) đã được hoàn lại.";
        }

        const otherSide = mySide === "A" ? "B" : "A";
        const resultText = oaqFinishGame(game, otherSide);

        return `🏳️ ${senderName} xin thua!\n\n${resultText}`;
    }

    if (sub === "xem" || sub === "banco") {

        if (!game) return "❌ Không có ván Ô ăn quan nào đang diễn ra. Dùng /oaq bot hoặc /oaq thach.";

        return oaqRenderTextBoard(game);
    }

    if (sub === "anh") {

        if (!game) return "❌ Không có ván Ô ăn quan nào đang diễn ra.";

        const imgPath = oaqRenderBoardImage(game);

        if (!imgPath) {
            return "❌ Chưa cài package \"canvas\" trên server (chạy: npm install canvas) nên chưa vẽ được ảnh bàn cờ.";
        }

        await api.sendMessage({ attachment: fs.createReadStream(imgPath) }, threadID);
        return null;
    }

    if (sub === "danh") {

        if (!game) return "❌ Không có ván Ô ăn quan nào đang diễn ra. Dùng /oaq bot hoặc /oaq thach.";

        const mySide =
            senderID === game.playerA.id ? "A" :
            (senderID === game.playerB.id ? "B" : null);

        if (!mySide) return "❌ Bạn không tham gia ván này.";

        const pit = Number(args[1]);
        const dirStr = args[2];

        const result = oaqApplyMove(game, mySide, pit, dirStr);

        if (result.error) return `❌ ${result.error}`;

        let text =
            `${senderName} đánh ô ${pit} (${dirStr})` +
            (result.capturedValue > 0 ? `, ăn được ${result.capturedValue} điểm!` : ", không ăn được gì.") +
            `\n\n` +
            oaqRenderTextBoard(game);

        if (game.status === "finished") {
            text += `\n\n${oaqFinishGame(game, null)}`;
            return text;
        }

        const nextPlayer = game.turn === "A" ? game.playerA : game.playerB;

        if (nextPlayer.isBot) {
            const botMove = oaqChooseBotMove(game, game.turn);

            if (botMove) {
                const botResult = oaqApplyMove(game, game.turn, botMove.pit, botMove.dir);

                text +=
                    `\n\n🤖 Bot đánh ô ${botMove.pit} (${botMove.dir})` +
                    (botResult.capturedValue > 0 ? `, ăn được ${botResult.capturedValue} điểm!` : ", không ăn được gì.") +
                    `\n\n` +
                    oaqRenderTextBoard(game);

                if (game.status === "finished") {
                    text += `\n\n${oaqFinishGame(game, null)}`;
                }
            }
        }

        return text;
    }

    return "❌ Dùng: /oaq, /oaq bot [cược], /oaq thach [cược], /oaq danh <ô> <trai|phai>, /oaq xem, /oaq anh, /oaq huy";
}

// ============================================================
// GHI CHÚ CÁ NHÂN (MỚI)
// ============================================================

function noteCommand(user, args) {

    const text = args.join(" ").trim();

    if (!text) {
        return "❌ Dùng: /nhac <nội dung>";
    }

    user.notes.push({
        time: Date.now(),
        text
    });

    if (user.notes.length > 20) {
        user.notes.shift();
    }

    saveDB();

    return `✅ Đã lưu ghi chú (${user.notes.length}/20)`;
}

function noteListCommand(user) {

    if (!user.notes.length) {
        return "📋 Bạn chưa có ghi chú nào. Dùng /nhac <nội dung> để thêm.";
    }

    return (
        `📋 GHI CHÚ CỦA BẠN\n\n` +
        user.notes.map(
            (n, i) =>
                `${i + 1}. ${n.text}\n` +
                `   (${new Date(n.time).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })})`
        ).join("\n\n")
    );
}

// ============================================================
// TỶ GIÁ NGOẠI TỆ (MỚI)
// ============================================================

async function exchangeRate(code) {

    const upper = String(code || "USD").toUpperCase();

    const data =
        await httpGet(`https://open.er-api.com/v6/latest/${upper}`);

    if (!data || typeof data !== "object" || !data.rates || !data.rates.VND) {
        throw new Error("Không lấy được tỷ giá. Kiểm tra lại mã tiền tệ (vd: USD, EUR, JPY).");
    }

    return (
        `💱 TỶ GIÁ\n\n` +
        `1 ${upper} = ${data.rates.VND.toLocaleString("vi-VN")} VNĐ\n\n` +
        `📅 Cập nhật: ${data.time_last_update_utc || "N/A"}`
    );
}

// ============================================================
// LỊCH SỬ GIAO DỊCH (MỚI)
// ============================================================

function historyCommand(user) {

    if (!user.history.length) {
        return "📋 Chưa có giao dịch nào.";
    }

    return (
        `📋 LỊCH SỬ GIAO DỊCH GẦN ĐÂY\n\n` +
        user.history.slice(0, 10).map(
            h =>
                `• ${h.text}\n` +
                `  (${new Date(h.time).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })})`
        ).join("\n\n")
    );
}

// ============================================================
// THỐNG KÊ TUẦN (MỚI)
// ============================================================

function weeklyStatsCommand() {

    const key = getWeekKey();

    const users =
        Object.values(db.users)
            .filter(u => u.weekly && u.weekly.weekKey === key && u.weekly.games > 0)
            .sort((a, b) => b.weekly.games - a.weekly.games)
            .slice(0, 10);

    if (!users.length) {
        return "📊 Chưa có ai chơi game tuần này.";
    }

    let text = `📊 THỐNG KÊ TUẦN NÀY\n\n`;

    users.forEach((u, i) => {

        const medals = ["🥇", "🥈", "🥉"];
        const medal = medals[i] || `${i + 1}.`;

        text += `${medal} ${u.name} — ${u.weekly.games} lượt chơi (kiếm ${formatMoney(u.weekly.coinsEarned)})\n`;
    });

    return text;
}

// ============================================================
// REMINDER
// ============================================================

const reminders = [];

function parseDuration(text) {

    const match =
        text.match(
            /^(\d+)(s|m|h|d)$/i
        );

    if (!match) {
        return null;
    }

    const value =
        Number(match[1]);

    const unit =
        match[2].toLowerCase();

    const multipliers = {
        s: 1000,
        m: 60 * 1000,
        h: 60 * 60 * 1000,
        d: 24 * 60 * 60 * 1000
    };

    return (
        value *
        multipliers[unit]
    );
}

function createReminder(
    api,
    event,
    args
) {

    if (args.length < 2) {

        return (
            `⏰ Cách dùng:\n\n` +
            `/remind 10m uống nước\n` +
            `/remind 1h học bài`
        );
    }

    const duration =
        parseDuration(args[0]);

    if (!duration) {

        return (
            `❌ Thời gian không hợp lệ.\n\n` +
            `Ví dụ: 10s, 10m, 2h, 1d`
        );
    }

    const message =
        args.slice(1).join(" ");

    const timer =
        setTimeout(() => {

            api.sendMessage(
                `⏰ NHẮC NHỞ\n\n` +
                `👤 ${event.senderName || "Bạn"}\n` +
                `📝 ${message}`,
                event.threadID
            );

            // BUGFIX: gỡ bỏ timer khỏi mảng sau khi đã chạy xong,
            // tránh mảng "reminders" phình to mãi (memory leak)
            const idx = reminders.indexOf(timer);
            if (idx !== -1) {
                reminders.splice(idx, 1);
            }

        }, duration);

    reminders.push(timer);

    return (
        `⏰ Đã đặt nhắc nhở!\n\n` +
        `📝 ${message}\n` +
        `⏳ Sau ${args[0]}`
    );
}

// ============================================================
// TIME
// ============================================================

function currentTime() {

    return (
        new Date()
            .toLocaleString(
                "vi-VN",
                {
                    timeZone:
                        "Asia/Ho_Chi_Minh"
                }
            )
    );
}

// ============================================================
// PING
// ============================================================

function ping(latency) {
    return (
        `🏓 PONG!\n\n` +
        `🤖 Bot: ONLINE\n` +
        `⚡ Độ trễ: ${latency}ms`
    );
}

// ============================================================
// UPTIME
// ============================================================

const START_TIME =
    Date.now();

function uptime() {

    let seconds =
        Math.floor(
            (Date.now() - START_TIME) /
            1000
        );

    const days =
        Math.floor(seconds / 86400);

    seconds %= 86400;

    const hours =
        Math.floor(seconds / 3600);

    seconds %= 3600;

    const minutes =
        Math.floor(seconds / 60);

    seconds %= 60;

    return (
        `⏱️ BOT UPTIME\n\n` +
        `📅 ${days} ngày\n` +
        `🕐 ${hours} giờ\n` +
        `⏰ ${minutes} phút\n` +
        `⚡ ${seconds} giây`
    );
}

// ============================================================
// COMMAND HANDLER
// ============================================================

// ============================================================
// BẢN VÁ v2 — PHẦN 1: "all" ở mọi lệnh liên quan tới tiền
// ============================================================

const ALLIN_WORDS = new Set(["all", "allin", "all-in", "het", "hết", "tatca", "max"]);

const ALLIN_COMMANDS = new Set([
    "taixiu", "dice", "coin", "rps", "baucua", "slots", "xidach", "rutbai", "xocdia",
    "vongquay", "duangua", "duaxe", "thachdau", "crash",
    "give", "bank", "tra", "vay", "xoso", "oaq"
]);

// "all" nghĩa là gì tuỳ lệnh
function allInValue(command, args, user) {

    const coins = Math.max(0, Math.floor(user.coins || 0));
    const sub = String(args[0] || "").toLowerCase();

    if (command === "bank") {
        if (sub === "gui" || sub === "gửi") return coins;
        if (sub === "rut" || sub === "rút") return Math.max(0, Math.floor(user.bank ? user.bank.amount : 0));
        return null;
    }

    if (command === "tra") {
        const debts = (user.debts || []).filter(d => d && d.amount > 0);
        const idArg = String(args[1] || "").replace("#", "");
        const one = idArg ? debts.find(d => String(d.id) === idArg) : null;
        const owed = one ? one.amount : debts.reduce((s, d) => s + d.amount, 0);
        return owed > 0 ? Math.min(coins, Math.ceil(owed)) : coins;
    }

    if (command === "vay") return CONFIG.LOAN_MAX_AMOUNT;
    if (command === "xoso") return Math.floor(coins / CONFIG.LOTTERY_TICKET_PRICE);
    if (command === "oaq") return Math.min(coins, CONFIG.OAQ_MAX_BET);

    return coins;
}

function resolveAllIn(command, args, user) {

    if (!ALLIN_COMMANDS.has(command)) return;

    for (let i = 0; i < args.length; i++) {
        if (ALLIN_WORDS.has(String(args[i]).toLowerCase())) {
            const v = allInValue(command, args, user);
            if (v !== null) args[i] = String(v);
        }
    }
}

// ============================================================
// BẢN VÁ v2 — PHẦN 2: nhà cái thông minh (chỉ dùng cho tiền ảo trong game)
// ============================================================

const RIG_CFG = {
    baseP: 0.04,                           // lợi thế nền của nhà cái (cho tự nhiên)
    streak: { 3: 0.45, 4: 0.65, 5: 0.80 }, // spam cùng 1 lựa chọn: lần thứ 3, 4, 5+
    altP: 0.55,                            // đánh luân phiên tài/xỉu/tài/xỉu...
    winStep: 0.10,                         // mỗi ván thắng liên tiếp (từ ván thứ 3) cộng thêm
    winMax: 0.30,
    allInBonus: 0.10,                      // all-in (từ allInMin trở lên) cộng thêm
    allInMin: 50000,
    maxP: 0.92,
    windowMs: 15 * 60 * 1000               // quá 15 phút không chơi thì quên thói quen
};

function isRigOn() {
    return typeof db.rigEnabled === "boolean" ? db.rigEnabled : true;
}

// 3 viên xúc xắc thoả điều kiện → dãy số "ép" cho rand(1,6)
function rigDice(cond) {
    for (let i = 0; i < 500; i++) {
        const d = [0, 0, 0].map(() => Math.floor(Math.random() * 6) + 1);
        if (cond(d[0] + d[1] + d[2])) return d.map(x => (x - 0.5) / 6);
    }
    return [];
}

// valid = lựa chọn hợp lệ; lose(c) = dãy giá trị Math.random khiến người chơi THUA
// (game gọi ngẫu nhiên đúng thứ tự này)
const RIG_GAMES = {
    taixiu: {
        valid: ["tai", "xiu"], binary: true,
        lose: c => rigDice(t => (c === "tai" ? t <= 10 : t >= 11))
    },
    dice: {
        valid: ["chan", "le"], binary: true,
        lose: c => rigDice(t => (c === "chan" ? t % 2 === 1 : t % 2 === 0))
    },
    coin: {
        valid: ["ngua", "sap"], binary: true,
        lose: c => [c === "ngua" ? 0.75 : 0.25]
    },
    xocdia: {
        valid: ["chan", "le"], binary: true,
        lose: c => {
            for (let i = 0; i < 500; i++) {
                const d = [0, 0, 0, 0].map(() => Math.random() < 0.5);
                const reds = d.filter(Boolean).length;
                if (c === "chan" ? reds % 2 === 1 : reds % 2 === 0) {
                    return d.map(r => (r ? 0.25 : 0.75));
                }
            }
            return [];
        }
    },
    baucua: {
        valid: ["bau", "cua", "tom", "ca", "ga", "nai"], binary: false,
        lose: c => {
            const idx = ["bau", "cua", "tom", "ca", "ga", "nai"].indexOf(c);
            return [0, 0, 0].map(() => {
                let i;
                do { i = Math.floor(Math.random() * 6); } while (i === idx);
                return (i + 0.5) / 6;
            });
        }
    },
    rps: {
        valid: ["keo", "bua", "bao"], binary: false,
        // bot ra đúng nước thắng người chơi: keo<bua, bua<bao, bao<keo
        lose: c => [({ keo: 1, bua: 2, bao: 0 }[c] + 0.5) / 3]
    }
};

function rigState(user, game) {
    if (!user.rig || typeof user.rig !== "object") user.rig = {};
    if (!user.rig[game] || !Array.isArray(user.rig[game].hist)) user.rig[game] = { hist: [], ts: 0 };
    return user.rig[game];
}

// Xác suất nhà cái "can thiệp" cho người chơi thua ván này
function rigProbability(user, game, choice, amount, coinsBefore) {

    const def = RIG_GAMES[game];
    const st = rigState(user, game);
    const now = Date.now();

    if (now - st.ts > RIG_CFG.windowMs) st.hist = [];

    st.hist.push(choice);
    if (st.hist.length > 8) st.hist.shift();
    st.ts = now;

    let streak = 0;
    for (let i = st.hist.length - 1; i >= 0 && st.hist[i] === choice; i--) streak++;

    let p = RIG_CFG.baseP;

    if (streak >= 3) p = RIG_CFG.streak[Math.min(streak, 5)];

    // đánh luân phiên liên tục (tài, xỉu, tài, xỉu...) cũng bị đọc ra
    if (def.binary && st.hist.length >= 4) {
        const h = st.hist.slice(-4);
        if (h[0] !== h[1] && h[1] !== h[2] && h[2] !== h[3]) p = Math.max(p, RIG_CFG.altP);
    }

    // thắng liên tiếp thì nhà cái gỡ lại
    const w = Math.max(0, (user.rigWins || 0) - 2);
    p += Math.min(RIG_CFG.winMax, w * RIG_CFG.winStep);

    // all-in
    if (amount >= coinsBefore * 0.9 && amount >= RIG_CFG.allInMin) p += RIG_CFG.allInBonus;

    return Math.min(RIG_CFG.maxP, p);
}

// Thay Math.random bằng 1 dãy giá trị định sẵn trong lúc chạy hàm game (hàm game chạy đồng bộ)
function withRandomQueue(queue, fn) {

    const real = Math.random;
    let i = 0;

    Math.random = () => (i < queue.length ? queue[i++] : real());

    try {
        return fn();
    } finally {
        Math.random = real;
    }
}

function rigWrap(game, user, args, orig) {

    const def = RIG_GAMES[game];
    const choice = String(args[0] || "").toLowerCase();
    const amount = parseAmount(args[1]);

    const valid =
        def.valid.includes(choice) &&
        Number.isFinite(amount) && amount > 0 &&
        canUseBet(user, amount);

    // không hợp lệ / không cược tiền / đang tắt → game chạy nguyên bản
    if (!isRigOn() || !valid) return orig(user, args);

    const before = user.coins;
    const p = rigProbability(user, game, choice, amount, before);
    const lose = Math.random() < p;

    const out = withRandomQueue(lose ? def.lose(choice) : [], () => orig(user, args));

    const delta = user.coins - before;

    user.rigWins = delta > 0 ? (user.rigWins || 0) + 1 : (delta < 0 ? 0 : (user.rigWins || 0));

    if (amount >= before && before > 0 && typeof out === "string") {
        return "🔥 ALL-IN " + formatMoney(amount) + "\n\n" + out;
    }

    return out;
}

function rigCommand(event, args) {

    const sub = String(args[0] || "").toLowerCase();

    if (sub === "bat") {
        db.rigEnabled = true;
        saveDB();
        return "✅ Đã BẬT nhà cái thông minh.";
    }

    if (sub === "tat") {
        db.rigEnabled = false;
        saveDB();
        return "✅ Đã TẮT — các game chơi công bằng.";
    }

    return "🎩 Nhà cái thông minh: " + (isRigOn() ? "BẬT" : "TẮT") + "\n/bip bat | /bip tat";
}

// ============================================================
// BẢN VÁ v2 — PHẦN 3: game vui (shop nâng cấp, /crash, /trom, túi tiền rơi)
// ============================================================

["crash", "trom", "nhat"].forEach(c => RESTRICTED_WHEN_BANNED.add(c));

function fmtDuration(ms) {
    const m = Math.max(0, Math.ceil(ms / 60000));
    const h = Math.floor(m / 60);
    return h > 0 ? h + " giờ " + (m % 60) + " phút" : m + " phút";
}

// ---------- ĐỒ NGHỀ + KHIÊN (mở rộng /shop) ----------

const GEAR = {
    canca:   { field: "rod",  name: "🎣 Cần câu",      prices: [50000, 150000, 400000] },
    dungcu:  { field: "tool", name: "🧰 Bộ đồ nghề",   prices: [50000, 150000, 400000] },
    sungsan: { field: "hunt", name: "🏹 Dụng cụ săn",  prices: [50000, 150000, 400000] }
};

const GEAR_BONUS = 0.25;   // +25% tiền mỗi cấp
const GEAR_CD = 0.10;      // nghỉ ngắn hơn 10% mỗi cấp
const GEAR_MAX = 3;
const SHIELD_PRICE = 30000;
const SHIELD_MS = 12 * 3600 * 1000;
const SHIELD_CAP_MS = 7 * 24 * 3600 * 1000;

function gearLevel(user, field) {
    return (user.gear && user.gear[field]) || 0;
}

function gearShopText(user) {

    const lines = ["⚙️ NÂNG CẤP & TIỆN ÍCH", ""];

    for (const id of Object.keys(GEAR)) {
        const g = GEAR[id];
        const lv = gearLevel(user, g.field);

        lines.push(g.name + " (cấp " + lv + "/" + GEAR_MAX + ") — mã: " + id);
        lines.push(lv >= GEAR_MAX ? "✅ Đã tối đa" : "💰 Cấp tiếp theo: " + formatMoney(g.prices[lv]));
    }

    lines.push("(+" + Math.round(GEAR_BONUS * 100) + "% tiền mỗi cấp, nghỉ ngắn hơn " + Math.round(GEAR_CD * 100) + "% mỗi cấp; dụng cụ săn còn giảm thiệt hại)");
    lines.push("");
    lines.push("🛡️ Khiên chống trộm 12 giờ — mã: khien — " + formatMoney(SHIELD_PRICE) + "/cái");
    lines.push("Mua: /shop mua <mã>   (khiên: /shop mua khien 3 hoặc all)");

    return lines.join("\n");
}

function buyGear(user, id) {

    const g = GEAR[id];
    const lv = gearLevel(user, g.field);

    if (lv >= GEAR_MAX) return "✅ " + g.name + " đã đạt cấp tối đa.";

    const price = g.prices[lv];

    if (user.coins < price) {
        return "💸 Không đủ tiền. Cần " + formatMoney(price) + ", bạn có " + formatMoney(user.coins);
    }

    addCoins(user, -price);

    if (!user.gear) user.gear = {};
    user.gear[g.field] = lv + 1;

    addHistory(user, "Nâng cấp " + g.name + " lên cấp " + (lv + 1) + " (-" + formatMoney(price) + ")");
    saveDB();

    return "✅ Đã nâng cấp " + g.name + " lên cấp " + (lv + 1) + "/" + GEAR_MAX + "\n💵 Số dư: " + formatMoney(user.coins);
}

function buyShield(user, qtyArg) {

    const isAll = ALLIN_WORDS.has(String(qtyArg || "").toLowerCase());
    let qty = isAll ? Math.floor(user.coins / SHIELD_PRICE) : (qtyArg === undefined ? 1 : parseInt(qtyArg, 10));

    if (!Number.isInteger(qty) || qty <= 0) {
        return isAll
            ? "💸 Không đủ tiền mua khiên (" + formatMoney(SHIELD_PRICE) + "/cái)."
            : "❌ Dùng: /shop mua khien [số lượng | all]";
    }

    const now = Date.now();
    const current = Math.max(now, user.shieldUntil || 0);
    const room = Math.floor((now + SHIELD_CAP_MS - current) / SHIELD_MS);

    if (room <= 0) return "🛡️ Khiên đã đạt tối đa 7 ngày.";

    if (qty > room) qty = room;

    const cost = qty * SHIELD_PRICE;

    if (user.coins < cost) {
        return "💸 Không đủ tiền. Cần " + formatMoney(cost) + ", bạn có " + formatMoney(user.coins);
    }

    addCoins(user, -cost);
    user.shieldUntil = current + qty * SHIELD_MS;

    addHistory(user, "Mua " + qty + " khiên chống trộm (-" + formatMoney(cost) + ")");
    saveDB();

    return "🛡️ Đã mua " + qty + " khiên. Được bảo vệ thêm " + fmtDuration(user.shieldUntil - now) + ".\n💵 Số dư: " + formatMoney(user.coins);
}

// Cấp đồ nghề → thưởng thêm + nghỉ ngắn hơn, KHÔNG viết lại hàm gốc
function gearRun(user, field, slot, cooldown, run, isHunt) {

    const lv = gearLevel(user, field);

    if (!lv) return run();

    const rec = user[slot];

    // đã đủ thời gian nghỉ (sau khi rút ngắn) thì cho hàm gốc coi như hết nghỉ
    if (rec && Date.now() - rec.last >= cooldown * (1 - GEAR_CD * lv)) rec.last = 0;

    const lastBefore = rec ? rec.last : 0;
    const coinsBefore = user.coins;

    const out = run();

    // hàm gốc chưa chạy (còn nghỉ) → không thưởng thêm
    if (!rec || rec.last === lastBefore) return out;

    const gained = user.coins - coinsBefore;
    let extra = 0;
    let note = "";

    if (gained > 0) {
        extra = Math.round(gained * GEAR_BONUS * lv);
        note = "+" + formatMoney(extra);
    } else if (gained < 0 && isHunt) {
        extra = Math.min(-gained, Math.round(-gained * GEAR_BONUS * lv));
        note = "giảm thiệt hại " + formatMoney(extra);
    }

    if (extra > 0) {
        addCoins(user, extra);
        saveDB();
        return String(out) + "\n\n🛠️ Đồ nghề cấp " + lv + ": " + note;
    }

    return out;
}

// ---------- /crash — máy bay ----------

function crashGame(user, args) {

    if (!args.length) {
        return (
            "🚀 MÁY BAY (CRASH)\n\n" +
            "Máy bay càng bay cao càng nhân tiền, nhưng có thể nổ bất cứ lúc nào.\n" +
            "Bạn chọn trước mức muốn rút. Bay qua mức đó là thắng.\n\n" +
            "/crash <cược> [mức rút]\n" +
            "Ví dụ: /crash 10000 2.5  (mặc định rút ở x2)\n" +
            "/crash all 3  (all-in, rút ở x3)"
        );
    }

    const bet = parseAmount(args[0]);

    if (!Number.isFinite(bet) || bet <= 0) return "❌ Dùng: /crash <tiền cược> [mức rút, vd 2.5]";

    if (!canUseBet(user, bet)) return "💸 Không đủ tiền. Số dư: " + formatMoney(user.coins);

    let target = 2;

    if (args[1] !== undefined) {
        target = Number(String(args[1]).toLowerCase().replace(/^x/, "").replace(/x$/, "").replace(",", "."));
    }

    if (!Number.isFinite(target) || target < 1.1 || target > 100) {
        return "❌ Mức rút phải từ x1.1 đến x100 (ví dụ /crash 10000 2.5)";
    }

    // xác suất bay qua mức t = 0.97 / t  → nhà cái chỉ lợi thế 3%, càng tham càng khó
    const r = Math.random();
    const crash = Math.min(1000, Math.max(1, Math.floor((0.97 / (1 - r)) * 100) / 100));

    const won = crash >= target;
    const profit = won ? Math.round(bet * (target - 1)) : -bet;

    addCoins(user, profit);

    user.stats.games++;

    if (won) user.stats.wins++;
    else user.stats.losses++;

    addExp(user, 30);
    saveDB();

    return (
        "🚀 MÁY BAY (CRASH)\n\n" +
        "🎯 Bạn rút ở: x" + target.toFixed(2) + "\n" +
        "💥 Máy bay nổ ở: x" + crash.toFixed(2) + "\n\n" +
        (won ? "🎉 RÚT KỊP! " : "💀 NỔ TRƯỚC KHI RÚT! ") + formatMoneySigned(profit) + "\n" +
        "💵 Số dư: " + formatMoney(user.coins)
    );
}

// ---------- /trom — trộm tiền người khác ----------

const TROM_COOLDOWN = 20 * 60 * 1000;
const TROM_PROTECT_MS = 10 * 60 * 1000;
const TROM_SUCCESS = 0.4;
const TROM_MIN_THIEF = 5000;
const TROM_MIN_VICTIM = 20000;
const TROM_MAX_TAKE = 2000000;

function tromCommand(user, event) {

    const senderID = String(event.senderID || "unknown");
    const targetID = event.messageReply && event.messageReply.senderID;

    if (!targetID) return "❌ Trả lời (reply) tin nhắn của người bạn muốn trộm rồi gõ /trom";

    if (String(targetID) === senderID) return "❌ Không thể tự trộm chính mình.";

    if (typeof AI_PLAYER_ID !== "undefined" && String(targetID) === AI_PLAYER_ID) {
        return "🤖 AI canh tiền kỹ lắm, đừng thử.";
    }

    const now = Date.now();

    if (!user.trom) user.trom = { last: 0, protectUntil: 0 };

    const wait = TROM_COOLDOWN - (now - user.trom.last);

    if (wait > 0) return "🥷 Vừa ra tay xong, nấp " + fmtDuration(wait) + " nữa đã.";

    if (user.coins < TROM_MIN_THIEF) {
        return "💸 Cần ít nhất " + formatMoney(TROM_MIN_THIEF) + " để lỡ bị bắt còn có tiền nộp phạt.";
    }

    const victim = getUser(targetID, (event.messageReply && event.messageReply.senderName) || "Người chơi");

    if (!victim.trom) victim.trom = { last: 0, protectUntil: 0 };

    if ((victim.shieldUntil || 0) > now) return "🛡️ " + victim.name + " đang có khiên chống trộm!";

    if (victim.trom.protectUntil > now) return "⏳ " + victim.name + " vừa bị trộm, đang được bảo vệ " + fmtDuration(victim.trom.protectUntil - now) + ".";

    if (victim.coins < TROM_MIN_VICTIM) return "🪹 " + victim.name + " nghèo quá, không đáng để trộm.";

    user.trom.last = now;

    if (Math.random() < TROM_SUCCESS) {

        const pct = rand(5, 15) / 100;
        const take = Math.min(victim.coins, TROM_MAX_TAKE, Math.max(1000, Math.floor(victim.coins * pct)));

        addCoins(victim, -take);
        addCoins(user, take);

        victim.trom.protectUntil = now + TROM_PROTECT_MS;

        addHistory(user, "Trộm " + formatMoney(take) + " của " + victim.name);
        addHistory(victim, "Bị " + user.name + " trộm " + formatMoney(take));
        saveDB();

        return (
            "🥷 TRỘM THÀNH CÔNG!\n\n" +
            user.name + " lẻn vào túi " + victim.name + " và lấy " + formatMoney(take) + "\n" +
            "💵 Số dư của bạn: " + formatMoney(user.coins)
        );
    }

    const fine = Math.min(user.coins, Math.max(5000, Math.floor(user.coins * 0.05)));

    addCoins(user, -fine);
    addCoins(victim, fine);

    addHistory(user, "Trộm hụt, đền " + formatMoney(fine) + " cho " + victim.name);
    addHistory(victim, "Nhận " + formatMoney(fine) + " tiền đền từ " + user.name + " (trộm hụt)");
    saveDB();

    return (
        "🚨 BỊ BẮT QUẢ TANG!\n\n" +
        user.name + " trộm hụt và phải đền " + formatMoney(fine) + " cho " + victim.name + "\n" +
        "💵 Số dư của bạn: " + formatMoney(user.coins)
    );
}

// ---------- túi tiền rơi ngẫu nhiên + /nhat ----------

const DROP_CFG = {
    minGapMs: 90 * 60 * 1000,   // cách nhau ít nhất 90 phút
    chancePerTick: 0.003,       // mỗi 30 giây (≈ 1 lần / 2-3 giờ)
    durationMs: 90 * 1000,
    hourFrom: 8,
    hourTo: 23,
    minTotal: 20000,
    maxTotal: 100000
};

function dropState() {
    if (!db.drop || typeof db.drop !== "object") db.drop = { active: null, lastAt: 0 };
    return db.drop;
}

// chia total thành n phần ngẫu nhiên, tổng đúng bằng total
function dropSplit(total, n) {

    const w = Array.from({ length: n }, () => 0.5 + Math.random());
    const sum = w.reduce((a, b) => a + b, 0);
    const parts = w.map(x => Math.max(1, Math.floor(total * x / sum)));

    parts[0] += total - parts.reduce((a, b) => a + b, 0);

    return parts;
}

function spawnDrop(threadID, total, n) {

    const d = dropState();

    d.active = {
        threadID: String(threadID),
        packets: dropSplit(total, n),
        claimed: {},
        expiresAt: Date.now() + DROP_CFG.durationMs
    };

    d.lastAt = Date.now();
    saveDB();

    return (
        "💰 TÚI TIỀN RƠI!\n\n" +
        "Có " + n + " túi (tổng " + formatMoney(total) + ") vừa rơi ra.\n" +
        "Gõ /nhat nhanh tay để nhặt! (" + Math.round(DROP_CFG.durationMs / 1000) + " giây, mỗi người 1 túi)"
    );
}

async function dropTick(api) {

    const d = dropState();
    const now = Date.now();

    if (d.active && now > d.active.expiresAt) {

        const a = d.active;

        d.active = null;
        saveDB();

        if (a.packets.length) {
            try {
                await api.sendMessage("⌛ Hết giờ, còn " + a.packets.length + " túi bay mất.", a.threadID);
            } catch (e) { /* bỏ qua */ }
        }

        return;
    }

    if (d.active || db.dropEnabled === false) return;

    const thread = CONFIG.DEFAULT_THREAD_ID;

    if (!thread) return;
    if (now - d.lastAt < DROP_CFG.minGapMs) return;

    const hour = Number(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", hour12: false })) % 24;

    if (hour < DROP_CFG.hourFrom || hour >= DROP_CFG.hourTo) return;
    if (Math.random() >= DROP_CFG.chancePerTick) return;

    const total = rand(DROP_CFG.minTotal / 1000, DROP_CFG.maxTotal / 1000) * 1000;
    const text = spawnDrop(thread, total, rand(3, 5));

    try {
        await api.sendMessage(text, thread);
    } catch (e) { /* bỏ qua */ }
}

function nhatCommand(user, event) {

    const d = dropState();
    const a = d.active;
    const senderID = String(event.senderID || "unknown");

    if (!a || Date.now() > a.expiresAt) return "🤷 Không có túi tiền nào đang rơi.";

    if (String(event.threadID) !== a.threadID) return "🤷 Túi tiền đang rơi ở nhóm khác.";

    if (a.claimed[senderID]) return "😅 Bạn đã nhặt một túi rồi, nhường người khác nhé!";

    const amount = a.packets.shift();

    if (amount === undefined) return "💨 Hết túi mất rồi, chậm một nhịp!";

    a.claimed[senderID] = amount;

    addCoins(user, amount);
    addHistory(user, "Nhặt túi tiền rơi +" + formatMoney(amount));

    const left = a.packets.length;

    if (!left) d.active = null;

    saveDB();

    return "💰 " + user.name + " nhặt được " + formatMoney(amount) + "!" + (left ? " (còn " + left + " túi)" : " — đã hết túi!");
}

// Admin: /roitien [tổng] [số túi]  |  /roitien tat|bat (tắt/bật rơi tự động)
function roiTienCommand(event, user, args) {

    if (!isAdmin(event.senderID || "unknown", user)) return "❌ Chỉ ADMIN mới dùng được lệnh này.";

    const sub = String(args[0] || "").toLowerCase();

    if (sub === "tat" || sub === "bat") {
        db.dropEnabled = sub === "bat";
        saveDB();
        return "✅ Túi tiền rơi tự động: " + (db.dropEnabled ? "BẬT" : "TẮT");
    }

    const d = dropState();

    if (d.active && Date.now() <= d.active.expiresAt) return "❌ Đang có túi tiền rơi rồi.";

    const total = args[0] ? parseAmount(args[0]) : rand(DROP_CFG.minTotal / 1000, DROP_CFG.maxTotal / 1000) * 1000;
    const n = args[1] ? parseInt(args[1], 10) : rand(3, 5);

    if (!Number.isFinite(total) || total < 1000) return "❌ Dùng: /roitien [tổng tiền] [số túi 1-10]";
    if (!Number.isInteger(n) || n < 1 || n > 10) return "❌ Số túi phải từ 1 đến 10.";

    return spawnDrop(event.threadID, Math.round(total), n);
}

// ---------- /tuido ----------

function tuidoCommand(user) {

    const now = Date.now();
    const lines = ["🎒 TÚI ĐỒ — " + user.name, ""];

    for (const id of Object.keys(GEAR)) {
        const g = GEAR[id];
        lines.push(g.name + ": cấp " + gearLevel(user, g.field) + "/" + GEAR_MAX);
    }

    lines.push("🛡️ Khiên chống trộm: " + ((user.shieldUntil || 0) > now ? "còn " + fmtDuration(user.shieldUntil - now) : "không có"));

    const t = user.trom && user.trom.last ? Math.max(0, TROM_COOLDOWN - (now - user.trom.last)) : 0;

    lines.push("🥷 Trộm: " + (t > 0 ? "nghỉ " + fmtDuration(t) : "sẵn sàng"));
    lines.push("");
    lines.push("Mua đồ: /shop");

    return lines.join("\n");
}

function taiXiu(user, args) {
    return rigWrap("taixiu", user, args, taiXiu__orig);
}

function diceGame(user, args) {
    return rigWrap("dice", user, args, diceGame__orig);
}

function coinGame(user, args) {
    return rigWrap("coin", user, args, coinGame__orig);
}

function xocDia(user, args) {
    return rigWrap("xocdia", user, args, xocDia__orig);
}

function baucua(user, args) {
    return rigWrap("baucua", user, args, baucua__orig);
}

function rpsGame(user, choice, betArg) {
    return rigWrap("rps", user, [choice, betArg], (u, a) => rpsGame__orig(u, a[0], a[1]));
}

function fishing(user) {
    return gearRun(user, "rod", "fishing", CONFIG.FISHING_COOLDOWN_MS, () => fishing__orig(user), false);
}

function work(user) {
    return gearRun(user, "tool", "work", CONFIG.WORK_COOLDOWN_MS, () => work__orig(user), false);
}

function hunt(user) {
    return gearRun(user, "hunt", "hunt", CONFIG.HUNT_COOLDOWN_MS, () => hunt__orig(user), true);
}

function shopCommand(user, args) {
    const sub = String(args[0] || "").toLowerCase();
    if (!args.length) return shopCommand__orig(user, args) + "\n\n" + gearShopText(user);
    if (sub === "mua") {
        const id = String(args[1] || "").toLowerCase();
        if (GEAR[id]) return buyGear(user, id);
        if (id === "khien") return buyShield(user, args[2]);
    }
    return shopCommand__orig(user, args);
}

// ============================================================
// BẢN VÁ v3: boss thế giới + thành tựu + hũ jackpot
// ============================================================

["danhboss", "boss"].forEach(c => RESTRICTED_WHEN_BANNED.add(c));

function fmtDur(ms) {
    const m = Math.max(0, Math.ceil(ms / 60000));
    return m >= 60 ? Math.floor(m / 60) + " giờ " + (m % 60) + " phút" : m + " phút";
}

function ensureAch(user) {
    if (!user.ach || typeof user.ach !== "object") user.ach = {};
    if (!user.ach.unlocked || typeof user.ach.unlocked !== "object") user.ach.unlocked = {};
    return user.ach;
}

// ---------- BOSS THẾ GIỚI ----------

const BOSS_CFG = {
    minGapMs: 4 * 3600 * 1000,    // cách nhau ít nhất 4 giờ
    chancePerTick: 0.001,         // mỗi 30 giây (sau khi đủ thời gian nghỉ)
    durationMs: 30 * 60 * 1000,   // boss ở lại 30 phút
    hourFrom: 9,
    hourTo: 22,
    attackCdMs: 60 * 1000,        // mỗi người đánh cách nhau 60 giây
    leaderBonus: 0.2              // người kết liễu được thêm 20% quỹ thưởng
};

const BOSS_LIST = [
    ["🐉", "Rồng Lửa"], ["👹", "Quỷ Vương"], ["🦖", "Khủng Long Chúa"],
    ["🧟", "Zombie Khổng Lồ"], ["🦑", "Kraken Biển Sâu"]
];

function bossState() {
    if (!db.boss || typeof db.boss !== "object") db.boss = { active: null, lastAt: 0, kills: 0 };
    return db.boss;
}

function hpBar(cur, max) {
    const n = 10;
    const f = Math.max(0, Math.min(n, Math.ceil((cur / max) * n)));
    return "█".repeat(f) + "░".repeat(n - f) + " " + Math.round((cur / max) * 100) + "%";
}

function spawnBoss(threadID) {

    const b = bossState();
    const pickBoss = BOSS_LIST[rand(0, BOSS_LIST.length - 1)];
    const hp = rand(8, 15) * 1000;

    b.active = {
        emoji: pickBoss[0], name: pickBoss[1],
        hp, maxHp: hp, pool: hp * 12,
        threadID: String(threadID),
        expiresAt: Date.now() + BOSS_CFG.durationMs,
        hits: {}
    };

    b.lastAt = Date.now();
    saveDB();

    return (
        "🚨 BOSS XUẤT HIỆN!\n\n" +
        b.active.emoji + " " + b.active.name + "\n" +
        "❤️ " + hpBar(hp, hp) + " (" + hp + " máu)\n" +
        "🎁 Quỹ thưởng: " + formatMoney(b.active.pool) + "\n\n" +
        "Cả nhóm gõ /danhboss để cùng hạ gục! (" + Math.round(BOSS_CFG.durationMs / 60000) + " phút)"
    );
}

function bossStatus() {

    const a = bossState().active;

    if (!a || Date.now() > a.expiresAt) return "🤷 Hiện chưa có boss nào. Boss xuất hiện ngẫu nhiên trong nhóm, cứ chờ nhé!";

    const top = Object.values(a.hits).sort((x, y) => y.dmg - x.dmg).slice(0, 5);

    return (
        a.emoji + " " + a.name + "\n" +
        "❤️ " + hpBar(a.hp, a.maxHp) + " (" + a.hp + "/" + a.maxHp + ")\n" +
        "🎁 Quỹ thưởng: " + formatMoney(a.pool) + "\n" +
        "⏳ Còn " + fmtDur(a.expiresAt - Date.now()) + "\n" +
        (top.length ? "\n🏅 Sát thương cao nhất:\n" + top.map((h, i) => (i + 1) + ". " + h.name + " — " + h.dmg).join("\n") + "\n" : "") +
        "\nGõ /danhboss để ra đòn!"
    );
}

function finishBoss(a, killerId) {

    const totalDmg = Object.values(a.hits).reduce((s, h) => s + h.dmg, 0) || 1;
    const bonus = Math.round(a.pool * BOSS_CFG.leaderBonus);
    const share = a.pool - bonus;
    const lines = [];

    const ranked = Object.entries(a.hits).sort((x, y) => y[1].dmg - x[1].dmg);

    for (const [id, h] of ranked) {

        const reward = Math.floor(share * h.dmg / totalDmg) + (id === killerId ? bonus : 0);
        const u = getUser(id, h.name);

        addCoins(u, reward);

        const ach = ensureAch(u);
        ach.boss = (ach.boss || 0) + 1;

        addHistory(u, "Hạ " + a.name + ": +" + formatMoney(reward));

        lines.push((lines.length + 1) + ". " + h.name + " — " + h.dmg + " sát thương → " + formatMoney(reward) + (id === killerId ? " 🗡️ (kết liễu)" : ""));
    }

    return "🏆 " + a.emoji + " " + a.name + " ĐÃ BỊ HẠ GỤC!\n\n" + lines.slice(0, 10).join("\n");
}

function danhBossCommand(user, event) {

    const b = bossState();
    const a = b.active;
    const now = Date.now();

    if (!a || now > a.expiresAt) return "🤷 Hiện không có boss nào. Boss xuất hiện ngẫu nhiên trong nhóm!";

    if (String(event.threadID) !== a.threadID) return "🤷 Boss đang ở nhóm khác.";

    const id = String(event.senderID || "unknown");

    if (!a.hits[id]) a.hits[id] = { dmg: 0, n: 0, last: 0, name: user.name };

    const rec = a.hits[id];

    rec.name = user.name;

    const wait = BOSS_CFG.attackCdMs - (now - rec.last);

    if (wait > 0) return "⏳ Đang hồi sức, " + Math.ceil(wait / 1000) + " giây nữa mới đánh tiếp được.";

    let dmg = rand(80, 200) + (user.level || 1) * 3;
    const crit = Math.random() < 0.15;

    if (crit) dmg *= 2;

    dmg = Math.min(dmg, a.hp);
    a.hp -= dmg;
    rec.dmg += dmg;
    rec.n++;
    rec.last = now;

    addExp(user, 10);

    let text =
        "⚔️ " + user.name + (crit ? " 💥 CHÍ MẠNG" : "") + " đánh " + a.emoji + " " + a.name + ": -" + dmg + " máu\n" +
        "❤️ " + hpBar(a.hp, a.maxHp) + " (" + a.hp + "/" + a.maxHp + ")";

    if (a.hp <= 0) {
        text += "\n\n" + finishBoss(a, id);
        b.active = null;
        b.kills = (b.kills || 0) + 1;
    }

    saveDB();

    return text;
}

function bossCommand(event, user, args) {

    const sub = String(args[0] || "").toLowerCase();

    if (sub === "danh") return danhBossCommand(user, event);

    if (sub === "spawn" || sub === "tat" || sub === "bat") {

        if (!isAdmin(event.senderID || "unknown", user)) return "❌ Chỉ ADMIN mới dùng được lệnh này.";

        if (sub === "tat" || sub === "bat") {
            db.bossEnabled = sub === "bat";
            saveDB();
            return "✅ Boss tự xuất hiện: " + (db.bossEnabled ? "BẬT" : "TẮT");
        }

        const a = bossState().active;

        if (a && Date.now() <= a.expiresAt) return "❌ Đang có boss rồi.";

        return spawnBoss(event.threadID);
    }

    return bossStatus();
}

async function bossTick(api) {

    const b = bossState();
    const now = Date.now();

    if (b.active && now > b.active.expiresAt) {

        const a = b.active;

        b.active = null;
        saveDB();

        try {
            await api.sendMessage("💨 " + a.emoji + " " + a.name + " đã bỏ chạy (còn " + a.hp + "/" + a.maxHp + " máu). Không ai nhận thưởng!", a.threadID);
        } catch (e) { /* bỏ qua */ }

        return;
    }

    if (b.active || db.bossEnabled === false) return;

    const thread = CONFIG.DEFAULT_THREAD_ID;

    if (!thread) return;
    if (now - b.lastAt < BOSS_CFG.minGapMs) return;

    const hour = Number(new Date().toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", hour12: false })) % 24;

    if (hour < BOSS_CFG.hourFrom || hour >= BOSS_CFG.hourTo) return;
    if (Math.random() >= BOSS_CFG.chancePerTick) return;

    const text = spawnBoss(thread);

    try {
        await api.sendMessage(text, thread);
    } catch (e) { /* bỏ qua */ }
}

// ---------- THÀNH TỰU ----------

const ACH_LIST = [
    { id: "g10",     name: "🎮 Tân binh",            desc: "Chơi 10 ván",              reward: 5000,   prog: u => [u.stats.games, 10] },
    { id: "g100",    name: "🎮 Dân chơi",            desc: "Chơi 100 ván",             reward: 30000,  prog: u => [u.stats.games, 100] },
    { id: "g1000",   name: "🎮 Cao thủ",             desc: "Chơi 1000 ván",            reward: 200000, prog: u => [u.stats.games, 1000] },
    { id: "w50",     name: "🏆 Hay thắng",           desc: "Thắng 50 ván",             reward: 30000,  prog: u => [u.stats.wins, 50] },
    { id: "lv5",     name: "⭐ Level 5",             desc: "Đạt level 5",              reward: 20000,  prog: u => [u.level, 5] },
    { id: "lv10",    name: "⭐ Level 10",            desc: "Đạt level 10",             reward: 80000,  prog: u => [u.level, 10] },
    { id: "lv25",    name: "🌟 Level 25",            desc: "Đạt level 25",             reward: 300000, prog: u => [u.level, 25] },
    { id: "rich1",   name: "💰 Triệu phú",           desc: "Có 1 triệu (mặt + tiết kiệm)",   reward: 20000,  prog: u => [u.coins + ((u.bank && u.bank.amount) || 0), 1000000] },
    { id: "rich100", name: "🏦 Đại gia",             desc: "Có 100 triệu (mặt + tiết kiệm)", reward: 500000, prog: u => [u.coins + ((u.bank && u.bank.amount) || 0), 100000000] },
    { id: "bank",    name: "🏧 Biết tiết kiệm",      desc: "Gửi tiết kiệm 1 triệu",    reward: 20000,  prog: u => [(u.bank && u.bank.amount) || 0, 1000000] },
    { id: "streak7", name: "🔥 Chuyên cần",          desc: "Nhận /daily 7 ngày liền",  reward: 30000,  prog: u => [(u.daily && u.daily.streak) || 0, 7] },
    { id: "boss",    name: "🐉 Thợ săn boss",        desc: "Cùng hạ gục 1 boss",       reward: 50000,  prog: u => [(u.ach && u.ach.boss) || 0, 1] },
    { id: "jackpot", name: "💎 Con cưng thần may mắn", desc: "Nổ hũ jackpot /slots",   reward: 100000, prog: u => [(u.ach && u.ach.jackpot) || 0, 1] }
];

function thanhTichCommand(user) {

    const ach = ensureAch(user);
    const fresh = [];

    for (const a of ACH_LIST) {

        const p = a.prog(user);

        if (p[0] >= p[1] && !ach.unlocked[a.id]) {
            ach.unlocked[a.id] = Date.now();
            addCoins(user, a.reward);
            addHistory(user, "Thành tựu " + a.name + ": +" + formatMoney(a.reward));
            fresh.push(a);
        }
    }

    if (fresh.length) saveDB();

    const done = ACH_LIST.filter(a => ach.unlocked[a.id]).length;

    const lines = ACH_LIST.map(a => {
        if (ach.unlocked[a.id]) return "✅ " + a.name + " — " + a.desc;
        const p = a.prog(user);
        return "⬜ " + a.name + " — " + a.desc + " (" + Math.min(p[0], p[1]).toLocaleString("vi-VN") + "/" + p[1].toLocaleString("vi-VN") + ")";
    });

    return (
        (fresh.length
            ? "🎉 MỞ KHOÁ THÀNH TỰU!\n" + fresh.map(a => a.name + "  " + formatMoneySigned(a.reward)).join("\n") + "\n\n"
            : "") +
        "🏅 THÀNH TỰU của " + user.name + " (" + done + "/" + ACH_LIST.length + ")\n\n" +
        lines.join("\n")
    );
}

// ---------- HŨ JACKPOT cho /slots ----------

const JACKPOT_SEED = 50000;
const JACKPOT_RATE = 0.05;

function jackpotState() {
    if (!db.jackpot || typeof db.jackpot !== "object" || !Number.isFinite(db.jackpot.pool)) {
        db.jackpot = { pool: JACKPOT_SEED };
    }
    return db.jackpot;
}

function slotsWithJackpot(user, args) {

    const before = user.coins;
    const out = slots__orig(user, args);

    // lỗi nhập / không đủ tiền → giữ nguyên
    if (typeof out !== "string" || !out.startsWith("🎰 SLOTS")) return out;

    const j = jackpotState();
    const bet = args.length ? parseAmount(args[0]) : 10000;
    let extra = "";

    if (out.includes("7️⃣ | 7️⃣ | 7️⃣")) {

        const win = j.pool;

        addCoins(user, win);
        j.pool = JACKPOT_SEED;

        const ach = ensureAch(user);
        ach.jackpot = (ach.jackpot || 0) + 1;

        addHistory(user, "Nổ hũ jackpot " + formatMoney(win));

        extra = "\n\n💎💎💎 JACKPOT!!! " + user.name + " nổ hũ " + formatMoneySigned(win) + "\n💵 Số dư: " + formatMoney(user.coins);

    } else if (user.coins < before && Number.isFinite(bet) && bet > 0) {
        j.pool += Math.max(1, Math.floor(bet * JACKPOT_RATE));
    }

    saveDB();

    return out + extra + "\n\n💎 Hũ jackpot: " + formatMoney(j.pool);
}

function huCommand() {
    return (
        "💎 HŨ JACKPOT\n\n" +
        "Hiện có: " + formatMoney(jackpotState().pool) + "\n" +
        "Mỗi ván /slots thua góp " + Math.round(JACKPOT_RATE * 100) + "% tiền cược vào hũ.\n" +
        "Ra 3 con 7️⃣ là nổ hũ!"
    );
}

function slots(user, args) {
    return slotsWithJackpot(user, args);
}

async function handleCommand(
    api,
    event
) {

    let body =
        String(event.body || "")
            .trim();

    if (!body.startsWith("/")) {
        return;
    }

    const parts =
        body.split(/\s+/);

    const command =
        parts[0]
            .slice(1)
            .toLowerCase();

    const args =
        parts.slice(1);

    const senderID =
        event.senderID || "unknown";

    if (
        db.botDisabled &&
        (!isOwner(senderID) || !["tatbot", "batbot"].includes(command))
    ) {
        return;
    }

    const senderName =
        event.senderName ||
        "Player";

    const user =
        getUser(
            senderID,
            senderName
        );

    // Ghi nhớ thread gần nhất user nhắn tin, để scheduler siết nợ nền
    // vẫn có chỗ gửi thông báo kể cả khi user không gõ lệnh hôm đó.
    user.lastThreadID = event.threadID;

    const debtNotifications = refreshDebtStatus(user);

    if (debtNotifications.length > 0) {
        saveDB();
        await sendDebtNotifications(api, event.threadID, debtNotifications);
    }

    const commandStart = Date.now();

    // "all" / "allin" / "het" / "max" → toàn bộ tiền (tuỳ lệnh)
    resolveAllIn(command, args, user);

    // Chặn user bị /cam khỏi các lệnh game/kinh tế
    if (user.banned && RESTRICTED_WHEN_BANNED.has(command)) {

        return api.sendMessage(
            "🚫 Bạn đã bị cấm dùng lệnh game/kinh tế trong nhóm này.",
            event.threadID
        );
    }

    try {

        switch (command) {

            // ==============================
            // TOOL
            // ==============================

            case "tatbot":
            case "batbot": {
                if (!isOwner(senderID)) {
                    return api.sendMessage(
                        "🚫 Chỉ chủ bot mới được bật hoặc tắt bot.",
                        event.threadID
                    );
                }

                const disabled = command === "tatbot";

                if (db.botDisabled === disabled) {
                    return api.sendMessage(
                        disabled ? "⏸️ Bot đã được tắt." : "✅ Bot đang hoạt động.",
                        event.threadID
                    );
                }

                db.botDisabled = disabled;
                saveDB();

                return api.sendMessage(
                    disabled
                        ? "⏸️ Đã tắt bot. Bot sẽ bỏ qua tin nhắn cho đến khi bạn dùng /batbot."
                        : "✅ Đã bật lại bot.",
                    event.threadID
                );
            }

            case "update": {
                const result = await autoUpdate.handleCommand(api, event, user, args);
                return api.sendMessage(result, event.threadID);
            }

            case "help":

                return api.sendMessage(
                    help(args[0]),
                    event.threadID
                );

            case "version":
            case "phienban":
                return api.sendMessage(`🤖 Bot version ${APP_VERSION}`, event.threadID);

            case "thaydoi":
                return api.sendMessage(help("thaydoi"), event.threadID);

            case "system":
            case "sysinfo":
            case "trangthai":
                return api.sendMessage(await systemStatusCommand(senderID, user), event.threadID);

            case "game":
            case "games":
            case "danhsachgame":

                return api.sendMessage(
                    gameList(),
                    event.threadID
                );

            case "ping": {
                    const latency = Date.now() - commandStart;
                    return api.sendMessage(
                        ping(latency),
                        event.threadID
                    );
            }
            case "idnhom":
            case "threadid":

                return api.sendMessage(
                    `🆔 ID NHÓM NÀY\n\n` +
                    `${event.threadID}\n\n` +
                    `📋 Dùng ID này với /addnhom <id> để cho phép bot hoạt động ở nhóm.`,
                    event.threadID
                );

            case "uptime":

                return api.sendMessage(
                    uptime(),
                    event.threadID
                );

            case "time":

                return api.sendMessage(
                    `🕐 Giờ Việt Nam:\n\n${currentTime()}`,
                    event.threadID
                );

            case "cal":

                return api.sendMessage(
                    calculator(
                        args.join("")
                    ),
                    event.threadID
                );

            case "random":

                return api.sendMessage(
                    randomCommand(args),
                    event.threadID
                );

            case "translate":

                if (!args.length) {

                    return api.sendMessage(
                        "❌ Ví dụ: /translate hello",
                        event.threadID
                    );
                }

                return api.sendMessage(
                    `🌐 ${await translate(args.join(" "))}`,
                    event.threadID
                );

            case "8ball":

                if (!args.length) {

                    return api.sendMessage(
                        "❌ Ví dụ: /8ball hôm nay có nên đi ngủ sớm không",
                        event.threadID
                    );
                }

                return api.sendMessage(
                    eightBall(),
                    event.threadID
                );

            case "joke":

                return api.sendMessage(
                    randomJoke(),
                    event.threadID
                );

            case "quote":

                return api.sendMessage(
                    randomQuote(),
                    event.threadID
                );

            case "xemnhom":
            case "listnhom": {
                const senderID = event.senderID || "unknown";
                const user = getUser(senderID, event.senderName || "Player");
                if (!isAdmin(senderID, user)) return api.sendMessage("❌ Chỉ ADMIN mới xem được danh sách nhóm.", event.threadID);
                if (!db.allowedThreads || db.allowedThreads.length === 0) return api.sendMessage("📋 Danh sách nhóm cho phép: TRỐNG (bot hoạt động ở tất cả các nhóm).", event.threadID);
                return api.sendMessage(`📋 DANH SÁCH NHÓM CHO PHÉP (${db.allowedThreads.length} nhóm)\n\n` + db.allowedThreads.map((id, i) => `${i + 1}. ${id}`).join("\n"), event.threadID);
            }
                case "addnhom": {
                    const senderID = event.senderID || "unknown";
                    const user = getUser(senderID, event.senderName || "Player");
                    if (!isAdmin(senderID, user)) {
                        return api.sendMessage("❌ Chỉ ADMIN mới được thêm nhóm vào danh sách cho phép.", event.threadID);
                    }
                    const threadIDToAdd = String(args[0] || "").trim();
                    if (!threadIDToAdd || !/^\d+$/.test(threadIDToAdd)) {
                        return api.sendMessage("❌ Vui lòng nhập ID nhóm hợp lệ (toàn số). Ví dụ: /addnhom 123456789", event.threadID);
                    }
                    if (!db.allowedThreads) db.allowedThreads = [];
                    if (db.allowedThreads.includes(threadIDToAdd)) {
                        return api.sendMessage(`❌ Nhóm ${threadIDToAdd} đã có trong danh sách cho phép.`, event.threadID);
                    }
                    db.allowedThreads.push(threadIDToAdd);
                    saveDB();
                    return api.sendMessage(`✅ Đã thêm nhóm ${threadIDToAdd} vào danh sách cho phép hoạt động.\nBot sẽ bắt đầu trả lời lệnh trong nhóm này.`, event.threadID);
                }
                
            case "xoanhom": {
                    const senderID = event.senderID || "unknown";
                    const user = getUser(senderID, event.senderName || "Player");
                    if (!isAdmin(senderID, user)) {
                        return api.sendMessage("❌ Chỉ ADMIN mới được xóa nhóm khỏi danh sách cho phép.", event.threadID);
                    }
                    const threadIDToRemove = String(args[0] || "").trim();
                    if (!threadIDToRemove || !/^\d+$/.test(threadIDToRemove)) {
                        return api.sendMessage("❌ Vui lòng nhập ID nhóm hợp lệ (toàn số). Ví dụ: /xoanhom 123456789", event.threadID);
                    }
                    if (!db.allowedThreads || !db.allowedThreads.includes(threadIDToRemove)) {
                        return api.sendMessage(`❌ Nhóm ${threadIDToRemove} không có trong danh sách.`, event.threadID);
                    }
                    db.allowedThreads = db.allowedThreads.filter(id => id !== threadIDToRemove);
                    saveDB();
                    return api.sendMessage(`✅ Đã xóa nhóm ${threadIDToRemove} khỏi danh sách cho phép.\nBot sẽ ngừng hoạt động trong nhóm này.`, event.threadID);
                }
            case "dubao": {

                const days =
                    Math.min(
                        Math.max(
                            Number(args[0]) || 1,
                            1
                        ),
                        3
                    );

                const weather =
                    await getWeather(days);

                return api.sendMessage(
                    `🌤️ DỰ BÁO THỜI TIẾT\n\n` +
                    `📍 ${CONFIG.WEATHER_LOCATION}\n\n` +
                    weather,
                    event.threadID
                );
            }

            case "mua":

                return api.sendMessage(
                    await getRain(),
                    event.threadID
                );

            case "nhietdo": {

                const location =
                    encodeURIComponent(
                        CONFIG.WEATHER_LOCATION
                    );

                const data =
                    await httpGet(
                        `https://wttr.in/${location}?format=j1`
                    );

                if (!data || typeof data !== "object") {
                    throw new Error("Không có dữ liệu.");
                }

                const current =
                    data.current_condition?.[0];

                if (!current) {
                    throw new Error(
                        "Không có dữ liệu."
                    );
                }

                return api.sendMessage(
                    `🌡️ NHIỆT ĐỘ\n\n` +
                    `📍 ${CONFIG.WEATHER_LOCATION}\n` +
                    `🌡️ ${current.temp_C}°C\n` +
                    `🤒 Cảm giác ${current.FeelsLikeC}°C`,
                    event.threadID
                );
            }

            case "air":

                return api.sendMessage(
                    await getAir(),
                    event.threadID
                );

            case "remind":

                return api.sendMessage(
                    createReminder(
                        api,
                        event,
                        args
                    ),
                    event.threadID
                );

            // ==============================
            // GAME
            // ==============================

            case "dice": {

                const coinsBefore = user.coins;
                const msg = diceGame(user, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "coin": {

                const coinsBefore = user.coins;

                const msg = coinGame(user, args);

                if (user.coins !== coinsBefore) {
                    ensureQuest(user);
                    user.quest.gamesPlayed++;
                    trackWeekly(user, user.coins - coinsBefore);
                    saveDB();
                }

                return api.sendMessage(msg, event.threadID);
            }

            case "rps": {

                const coinsBefore = user.coins;

                const msg = rpsGame(
                    user,
                    args[0]?.toLowerCase(),
                    args[1]
                );

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "taixiu": {

                const coinsBefore = user.coins;

                const msg = taiXiu(user, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "baucua": {

                const coinsBefore = user.coins;

                const msg = baucua(user, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "number": {

                const coinsBefore = user.coins;

                const msg = numberGame(user, senderID, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "quiz": {

                const coinsBefore = user.coins;

                const msg = quizGame(user, senderID, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "doanchu": {

                const coinsBefore = user.coins;

                const msg = scrambleGame(user, senderID, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "mathgame": {

                const coinsBefore = user.coins;

                const msg = mathGame(user, senderID, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "higher": {

                const coinsBefore = user.coins;

                const msg = higherGame(user, senderID, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "lucky": {

                const coinsBefore = user.coins;

                const msg = lucky(user);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "luckybox":
            case "hopmayman":
            case "box": {
                const coinsBefore = user.coins;
                const today = vietnamDateKey();
                const previousPurchaseDate = user.luckyBoxDate;
                const msg = buyLuckyBox(user);

                if (previousPurchaseDate !== today && user.luckyBoxDate === today) {
                    ensureQuest(user);
                    user.quest.gamesPlayed++;
                    trackWeekly(user, user.coins - coinsBefore);
                    saveDB();
                }

                return api.sendMessage(msg, event.threadID);
            }

            case "vongquay": {

                const coinsBefore = user.coins;

                const msg = wheelGame(user, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "thachdau": {

                const coinsBefore = user.coins;

                const msg = duelGame(user, event, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "slots": {

                const coinsBefore = user.coins;

                const msg = slots(user, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "fishing": {

                const coinsBefore = user.coins;

                const msg = fishing(user);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "hunt": {

                const coinsBefore = user.coins;

                const msg = hunt(user);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "xidach": {

                const coinsBefore = user.coins;

                const msg = xiDach(user, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "rutbai": {

                const coinsBefore = user.coins;

                const msg = rutBai(user, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "xocdia": {

                const coinsBefore = user.coins;

                const msg = xocDia(user, args);

                ensureQuest(user);
                user.quest.gamesPlayed++;
                trackWeekly(user, user.coins - coinsBefore);
                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            case "duangua": {

                const coinsBefore = user.coins;
                const msg = multiRaceCommand(api, event, user, args, "horse");
                const sub = (args[0] || "").toLowerCase();

                if (sub !== "mo" && sub !== "cuoc" && sub !== "chay" && sub !== "help" && args.length) {
                    ensureQuest(user);
                    user.quest.gamesPlayed++;
                    trackWeekly(user, user.coins - coinsBefore);
                    saveDB();
                }

                return api.sendMessage(msg, event.threadID);
            }

            case "duaxe": {

                const coinsBefore = user.coins;
                const msg = multiRaceCommand(api, event, user, args, "car");
                const sub = (args[0] || "").toLowerCase();

                if (sub !== "mo" && sub !== "cuoc" && sub !== "chay" && sub !== "help" && args.length) {
                    ensureQuest(user);
                    user.quest.gamesPlayed++;
                    trackWeekly(user, user.coins - coinsBefore);
                    saveDB();
                }

                return api.sendMessage(msg, event.threadID);
            }

            case "xoso":

                return api.sendMessage(
                    lotteryCommand(user, args, senderID),
                    event.threadID
                );

            case "caro":

                return api.sendMessage(
                    caroCommand(event, args),
                    event.threadID
                );

            case "danh": {

                const moveResult = caroMove(event, args);

                // Nếu đang chơi caro với AI và vừa tới lượt AI (người chơi
                // vừa đánh xong, chưa thắng/hoà) thì AI tự động đánh tiếp
                // ngay trong CÙNG 1 tin nhắn — không dùng Gemini, không
                // tốn token nào.
                const aiMoveText = performAiCaroMove(event.threadID);

                return api.sendMessage(
                    aiMoveText ? `${moveResult}\n\n${aiMoveText}` : moveResult,
                    event.threadID
                );
            }

            case "oaq": {

                const oaqResult = await oaqCommand(api, event, user, args);

                // oaqCommand tự gửi ảnh khi cần (trả về null).
                if (oaqResult) {
                    return api.sendMessage(oaqResult, event.threadID);
                }

                return;
            }

            case "work": {

                ensureQuest(user);

                const beforeLast = user.work.last;

                const msg = work(user);

                // Chỉ tính là "đã đi làm" trong nhiệm vụ nếu lần này thực sự
                // thành công (không phải đang bị chặn bởi cooldown)
                if (user.work.last !== beforeLast) {
                    user.quest.workDone = true;
                }

                saveDB();

                return api.sendMessage(msg, event.threadID);
            }

            // ==============================
            // ECONOMY
            // ==============================

            case "balance":
            case "money":

                return api.sendMessage(
                    balance(user),
                    event.threadID
                );

            case "daily":

                return api.sendMessage(
                    daily(user),
                    event.threadID
                );

            case "profile": {

                const wantCard = ["the", "card", "anh"].includes((args[0] || "").toLowerCase());

                if (wantCard) {
                    const cardPath = renderProfileCard(user);

                    if (!cardPath) {
                        return api.sendMessage(
                            "❌ Chưa cài package \"canvas\" trên server (chạy: npm install canvas) nên chưa vẽ được ảnh profile.",
                            event.threadID
                        );
                    }

                    return api.sendMessage(
                        { attachment: fs.createReadStream(cardPath) },
                        event.threadID
                    );
                }

                return api.sendMessage(
                    profile(user),
                    event.threadID
                );
            }

            case "leaderboard": {

                const wantCard = ["the", "card", "anh"].includes((args[0] || "").toLowerCase());

                if (wantCard) {
                    const topUsers = Object.values(db.users)
                        .sort((a, b) => b.coins - a.coins)
                        .slice(0, 10);

                    if (!topUsers.length) {
                        return api.sendMessage("Chưa có người chơi.", event.threadID);
                    }

                    const cardPath = renderLeaderboardCard(topUsers);

                    if (!cardPath) {
                        return api.sendMessage(
                            "❌ Chưa cài package \"canvas\" trên server (chạy: npm install canvas) nên chưa vẽ được ảnh bảng xếp hạng.",
                            event.threadID
                        );
                    }

                    return api.sendMessage(
                        { attachment: fs.createReadStream(cardPath) },
                        event.threadID
                    );
                }

                return api.sendMessage(
                    leaderboard(),
                    event.threadID
                );
            }

            case "bank":

                return api.sendMessage(
                    bankCommand(user, args),
                    event.threadID
                );

            case "give":

                return api.sendMessage(
                    giveCommand(user, event, args),
                    event.threadID
                );

            case "doiten":
            case "setname":

                return api.sendMessage(
                    renameCommand(user, args),
                    event.threadID
                );

            case "admin":

                return api.sendMessage(
                    adminCommand(event, user, args),
                    event.threadID
                );

            case "spam": {

                const spamResult = await spamCommand(api, event, user, args);

                // spamCommand tự gửi tin nhắn khi thành công (trả về null).
                // Chỉ cần gửi thêm khi nó trả về lỗi/hướng dẫn.
                if (spamResult) {
                    return api.sendMessage(spamResult, event.threadID);
                }

                return;
            }

            case "apigemini": {

                return api.sendMessage(
                    apiGeminiCommand(event, user, args),
                    event.threadID
                );
            }

            case "bataichoigame": {

                return api.sendMessage(
                    toggleAiPlayGameCommand(event, user, true),
                    event.threadID
                );
            }

            case "tataichoigame": {

                return api.sendMessage(
                    toggleAiPlayGameCommand(event, user, false),
                    event.threadID
                );
            }

            case "batbonhoai": {

                return api.sendMessage(
                    toggleMemoryCommand(event, true),
                    event.threadID
                );
            }

            case "tatbonhoai": {

                return api.sendMessage(
                    toggleMemoryCommand(event, false),
                    event.threadID
                );
            }

            case "modelgemini": {

                return api.sendMessage(
                    await modelGeminiCommand(event, user, args),
                    event.threadID
                );
            }

            case "promptgemini": {

                return api.sendMessage(
                    promptGeminiCommand(event, user, args),
                    event.threadID
                );
            }
            case "terminal": {

                return api.sendMessage(
                    await terminalCommand(event, user, args),
                    event.threadID
                );
            }

            case "aiterminal": {

                return api.sendMessage(
                    await aiTerminalCommand(event, user, args),
                    event.threadID
                );
            }

            case "ota":
            case "otacheck":
            case "linktairom":
            case "linkrom": {

                const otaText = await xiaomiOta.handleCommand(api, event, user, command, args);

                if (otaText) {
                    return api.sendMessage(otaText, event.threadID);
                }

                return;
            }

            case "bip": {

                if (!isOwner(senderID)) {
                    return api.sendMessage(
                        "❓ Không tìm thấy lệnh:\n/bip\n\nDùng /help để xem danh sách.",
                        event.threadID
                    );
                }

                return api.sendMessage(rigCommand(event, args), event.threadID);
            }

            case "crash": {

                const coinsBefore = user.coins;
                const msg = crashGame(user, args);

                if (args.length) {
                    ensureQuest(user);
                    user.quest.gamesPlayed++;
                    trackWeekly(user, user.coins - coinsBefore);
                    saveDB();
                }

                return api.sendMessage(msg, event.threadID);
            }

            case "trom":

                return api.sendMessage(tromCommand(user, event), event.threadID);

            case "nhat":

                return api.sendMessage(nhatCommand(user, event), event.threadID);

            case "roitien":

                return api.sendMessage(roiTienCommand(event, user, args), event.threadID);

            case "tuido":

                return api.sendMessage(tuidoCommand(user), event.threadID);

            case "boss":

                return api.sendMessage(bossCommand(event, user, args), event.threadID);

            case "danhboss":

                return api.sendMessage(danhBossCommand(user, event), event.threadID);

            case "thanhtich":
            case "thanhtuu":

                return api.sendMessage(thanhTichCommand(user), event.threadID);

            case "hu":

                return api.sendMessage(huCommand(), event.threadID);

            case "hengio":

                return api.sendMessage(
                    alarmCommand(event, args),
                    event.threadID
                );

            case "kick":

                return api.sendMessage(
                    await kickCommand(api, event, user),
                    event.threadID
                );

            case "thembanadmin":

                return api.sendMessage(
                    await addGroupAdminCommand(api, event, user),
                    event.threadID
                );

            case "doitennhom":

                return api.sendMessage(
                    await renameGroupCommand(api, event, user, args),
                    event.threadID
                );

            case "ghim":
            case "thongbao":

                return api.sendMessage(
                    announcementCommand(event, user, args),
                    event.threadID
                );

            case "cam":

                return api.sendMessage(
                    banUserCommand(event, user, args, true),
                    event.threadID
                );

            case "cambot":
                return api.sendMessage(globalBotBanCommand(event, user, true), event.threadID);

            case "gocambot":
                return api.sendMessage(globalBotBanCommand(event, user, false), event.threadID);

            case "gocam":
            case "uncam":

                return api.sendMessage(
                    banUserCommand(event, user, args, false),
                    event.threadID
                );

            case "setmoney":

                return api.sendMessage(
                    adminMoneyCommand(event, user, args, "set"),
                    event.threadID
                );

            case "addmoney":
            case "buff":

                return api.sendMessage(
                    adminMoneyCommand(event, user, args, "add"),
                    event.threadID
                );

            case "removemoney":
            case "unbuff":

                return api.sendMessage(
                    adminMoneyCommand(event, user, args, "remove"),
                    event.threadID
                );

            case "shop":

                return api.sendMessage(
                    shopCommand(user, args),
                    event.threadID
                );

            case "tuido":
                return api.sendMessage(
                    inventoryCommand(user),
                    event.threadID
                );

            case "dung":
                return api.sendMessage(
                    useShopItemCommand(user, args),
                    event.threadID
                );

            case "mac":
                return api.sendMessage(
                    equipCosmeticCommand(user, args),
                    event.threadID
                );

            case "thue":
                return api.sendMessage(
                    rentCommand(user),
                    event.threadID
                );

            case "danhhieu":

                return api.sendMessage(
                    setTitleCommand(user, args),
                    event.threadID
                );

            case "vevip":

                return api.sendMessage(
                    useResetTicketCommand(user),
                    event.threadID
                );

            case "mauten":

                return api.sendMessage(
                    await setNameColorCommand(api, event, user, args),
                    event.threadID
                );

            case "vay":

                return api.sendMessage(
                    loanCommand(user, args),
                    event.threadID
                );

            case "tra":

                return api.sendMessage(
                    repayCommand(user, args),
                    event.threadID
                );

            case "khoanvay":
            case "nodangvay":

                return api.sendMessage(
                    debtListCommand(user),
                    event.threadID
                );

            case "nhiemvu":

                return api.sendMessage(
                    questCommand(user, args),
                    event.threadID
                );

            case "nhac":

                return api.sendMessage(
                    noteCommand(user, args),
                    event.threadID
                );

            case "danhsach":

                return api.sendMessage(
                    noteListCommand(user),
                    event.threadID
                );

            case "ty":
            case "tygia": {

                const code =
                    command === "ty"
                        ? (args[0]?.toLowerCase() === "gia" ? (args[1] || "USD") : (args[0] || "USD"))
                        : (args[0] || "USD");

                return api.sendMessage(
                    await exchangeRate(code),
                    event.threadID
                );
            }

            case "thongke":

                return api.sendMessage(
                    weeklyStatsCommand(),
                    event.threadID
                );

            case "lichsu":

                return api.sendMessage(
                    historyCommand(user),
                    event.threadID
                );

            default:

                return api.sendMessage(
                    `❓ Không tìm thấy lệnh:\n` +
                    `/${command}\n\n` +
                    `Dùng /help để xem danh sách.`,
                    event.threadID
                );
        }

    } catch (error) {

        console.log(
            "COMMAND ERROR:",
            error
        );

        return api.sendMessage(
            `❌ Có lỗi xảy ra:\n\n` +
            `${error.message}`,
            event.threadID
        );
    }
}

const MENTION_REPLIES = [
    "Mình đây! Gõ /help để xem danh sách lệnh nhé.",
    "Có việc gì không? Dùng /help nếu cần bot hỗ trợ.",
    "Tag mình là mình tỉnh ngay. Thử /xidach 10000 hoặc /nhiemvu xem sao!",
    "Bot online. /ping để kiểm tra, /help để xem lệnh."
];

function handleWelcome(api, event) {

    if (event.logMessageType !== "log:subscribe") {
        return;
    }

    const added =
        event.logMessageData?.addedParticipants || [];

    const botID = String(api.getCurrentUserID());

    const newcomers =
        added.filter(p => String(p.userFbId || p.userID || "") !== botID);

    const thread = getThread(event.threadID);

    if (!newcomers.length) {

        api.sendMessage(
            `👋 Xin chào! Mình là bot của nhóm.\nGõ /help để xem các lệnh.` +
            (thread.announcement ? `\n\n📌 ${thread.announcement}` : ""),
            event.threadID
        );

        return;
    }

    const names =
        newcomers.map(
            p => p.fullName || p.firstName || "bạn mới"
        );

    api.sendMessage(
        `👋 Chào mừng ${names.join(", ")} đã vào nhóm!\n` +
        `Gõ /help để xem lệnh, /daily để nhận thưởng.` +
        (thread.announcement ? `\n\n📌 ${thread.announcement}` : ""),
        event.threadID
    );
}

// ============================================================
// GEMINI AUTO-CHAT (MỚI) - chỉ trả lời khi:
// 1. Bị TAG TÊN (mention) bot trong tin nhắn, hoặc
// 2. REPLY (trả lời/kéo) vào chính tin nhắn trước đó CỦA BOT
// Tin nhắn bắt đầu bằng "/" luôn là LỆNH (kể cả lệnh không tồn tại
// như "/e"), không bao giờ được coi là chat để đưa vào Gemini.
// ============================================================

const geminiChatCooldown = {}; // threadID -> thời điểm gọi Gemini gần nhất

async function handleGeminiChat(api, event) {

    if (!CONFIG.GEMINI_CHAT_ENABLED) {
        return;
    }

    const body = String(event.body || "").trim();

    // Không phải chat thường: rỗng, hoặc là lệnh (bắt đầu bằng "/")
    if (!body || body.startsWith("/")) {
        return;
    }

    const botID = String(api.getCurrentUserID());

    // Tránh bot tự trả lời chính tin nhắn của mình
    if (String(event.senderID || "") === botID) {
        return;
    }

    // Điều kiện 1: bị tag tên trong tin nhắn
    const mentions = event.mentions || {};
    const isTagged =
        Object.keys(mentions).some(id => String(id) === botID);

    // Điều kiện 2: đang reply (kéo) vào tin nhắn trước đó CỦA BOT
    const isReplyToBot =
        event.type === "message_reply" &&
        String(event.messageReply?.senderID || "") === botID;

    if (!isTagged && !isReplyToBot) {
        return;
    }

    const threadID = event.threadID;
    const now = Date.now();

    if (
        geminiChatCooldown[threadID] &&
        now - geminiChatCooldown[threadID] < CONFIG.GEMINI_CHAT_COOLDOWN_MS
    ) {
        return;
    }

    geminiChatCooldown[threadID] = now;

    const senderID = event.senderID || "unknown";
    const memoryOn = isMemoryEnabled(threadID, senderID);

    try {

        const historyContents = memoryOn
            ? buildHistoryContents(threadID, senderID)
            : [];

        const reply = await askGemini(body, undefined, historyContents);

        await api.sendMessage(reply, threadID);

        // Chỉ lưu vào bộ nhớ SAU KHI trả lời thành công, và chỉ khi
        // người này đang bật bộ nhớ. Mỗi lần chỉ lưu đúng 1 cặp mới.
        if (memoryOn) {
            appendMemoryTurn(threadID, senderID, body, reply);
        }

    } catch (e) {

        console.log("Gemini auto-chat error:", e.message);

        await api.sendMessage(`❌ ${e.message}`, threadID);
    }
}

// ============================================================
// AI PLAYER (BẠN CHƠI ẢO) (MỚI)
//
// Cho phép người dùng RỦ THẲNG bot (bằng cách tag tên hoặc reply vào
// tin nhắn của bot, giống cách chat Gemini) để cùng chơi Tài Xỉu hoặc
// Caro. Toàn bộ luật chơi/nước đi của AI ở đây dùng random + luật chơi
// thường trong code — HOÀN TOÀN KHÔNG gọi Gemini API, nên không tốn
// token nào cho việc chơi game, chỉ tốn token khi người dùng CHAT
// chuyện phiếm (đã xử lý ở phần GEMINI AUTO-CHAT).
//
// AI có 1 tài khoản riêng trong hệ thống kinh tế (coins, bank, daily...)
// y như người chơi thật, được vận hành tự động ở cuối file (aiEconomyTick).
// ============================================================

const AI_PLAYER_ID = "ai_agent";
const AI_PLAYER_NAME = "🤖 AI Bạn Chơi";

function getAiPlayer() {

    const u = getUser(AI_PLAYER_ID, AI_PLAYER_NAME);

    // Khoá tên để không bị hệ thống ghi đè (AI không có tên Facebook thật)
    if (!u.nameLocked) {
        u.name = AI_PLAYER_NAME;
        u.nameLocked = true;
    }

    return u;
}

function isAiPlayGameEnabled() {
    return (typeof db.aiPlayGameEnabled === "boolean")
        ? db.aiPlayGameEnabled
        : CONFIG.AI_PLAY_GAME_ENABLED_DEFAULT;
}

function toggleAiPlayGameCommand(event, user, enable) {

    const senderID = event.senderID || "unknown";

    if (!isAdmin(senderID, user)) {
        return enable
            ? "❌ Chỉ ADMIN mới được bật tính năng AI chơi game."
            : "❌ Chỉ ADMIN mới được tắt tính năng AI chơi game.";
    }

    db.aiPlayGameEnabled = enable;
    saveDB();

    return enable
        ? "✅ Đã BẬT tính năng AI chơi game cùng người dùng! Tag hoặc reply tin nhắn bot rồi rủ \"chơi tài xỉu\" hoặc \"chơi caro\" nha."
        : "✅ Đã TẮT tính năng AI chơi game cùng người dùng.";
}

// Đảm bảo AI luôn đủ tiền để chơi (NPC/nhà cái ảo, không giới hạn vốn)
function ensureAiHasFunds(minAmount) {

    const ai = getAiPlayer();
    const target = Math.max(minAmount * CONFIG.AI_GAME_TOPUP_MULTIPLIER, 100000);

    if (ai.coins < target) {
        addCoins(ai, target - ai.coins);
    }

    return ai;
}

// Tìm 1 số tiền dạng "10000" / "10k" / "15tr" trong 1 câu chat tự do
function parseAmountFromFreeText(normalizedText) {

    const match = normalizedText.match(/(\d[\d.,]*)\s*(k|nghin|tr|trieu|m)?/);

    if (!match) return NaN;

    return parseAmount(match[0].replace(/\s+/g, ""));
}

// ---------- TÀI XỈU ĐỐI KHÁNG AI ----------

function detectTaiXiuInvite(rawText) {

    const t = normalizeText(rawText);

    if (!/tai\s*xiu/.test(t)) {
        return null; // không phải lời rủ tài xỉu
    }

    // Bỏ cụm "tai xiu" (tên trò chơi) ra khỏi câu để tìm LỰA CHỌN thật
    // sự của người chơi, tránh nhầm chữ "tai"/"xiu" trong tên trò chơi.
    const withoutGameName = t.replace(/tai\s*xiu/g, " ");

    const hasTai = /\btai\b/.test(withoutGameName);
    const hasXiu = /\bxiu\b/.test(withoutGameName);

    let choice = null;

    if (hasTai && !hasXiu) choice = "tai";
    else if (hasXiu && !hasTai) choice = "xiu";

    const amount = parseAmountFromFreeText(t);

    return {
        choice, // "tai" | "xiu" | null (chưa rõ)
        amount: Number.isFinite(amount) && amount > 0 ? amount : null
    };
}

const AI_TAIXIU_FLAVOR_WIN = [
    "Ez game 😎 phần thưởng đâu",
    "Đoán trúng phát ăn ngay, đỉnh chưa!",
    "Cảm ơn vì đã nạp tiền cho tui nha 🤑"
];

const AI_TAIXIU_FLAVOR_LOSE = [
    "Ơ sai rồi á, xui thiệt sự 😭",
    "Thôi lần sau gỡ lại nha bạn",
    "Trời đất, tính toán sai bét rồi"
];

const AI_TAIXIU_FLAVOR_DRAW = [
    "Cùng đoán y chang nhau luôn, huề kèo nha 🤝",
    "Thần giao cách cảm ghê, huề!",
    "Cùng ý tưởng nên huề, chia đều may mắn"
];

async function playAiTaiXiu(api, event, invite) {

    const threadID = event.threadID;
    const senderID = event.senderID || "unknown";
    const senderName = event.senderName || "Người chơi";

    const user = getUser(senderID, senderName);

    if (user.banned) {
        await api.sendMessage(
            "🚫 Bạn đang bị cấm dùng lệnh game/kinh tế trong nhóm này.",
            threadID
        );
        return;
    }

    if (!invite.choice) {
        await api.sendMessage(
            `🎲 TÀI XỈU với AI\n\n` +
            `Ok chơi liền! Nhắn kiểu:\n` +
            `"chơi tài xỉu tao đoán tài 20k" hoặc "chơi tài xỉu đoán xỉu 50000"\n\n` +
            `Không ghi số tiền thì mặc định cược ${formatMoney(CONFIG.AI_GAME_DEFAULT_BET)} nha.`,
            threadID
        );
        return;
    }

    const bet = invite.amount || CONFIG.AI_GAME_DEFAULT_BET;

    if (!canUseBet(user, bet)) {
        await api.sendMessage(
            `💸 Bạn không đủ tiền để cược ${formatMoney(bet)}. Số dư: ${formatMoney(user.coins)}`,
            threadID
        );
        return;
    }

    const ai = ensureAiHasFunds(bet);

    const aiChoice = Math.random() < 0.5 ? "tai" : "xiu";

    const a = rand(1, 6), b = rand(1, 6), c = rand(1, 6);
    const total = a + b + c;
    const diceResult = total >= 11 ? "tai" : "xiu";

    const userCorrect = invite.choice === diceResult;
    const aiCorrect = aiChoice === diceResult;

    user.stats.games++;

    // MỚI: mỗi bên đấu ĐỘC LẬP với xúc xắc (không còn "cùng đoán thì huề").
    // - Đoán đúng  -> +bet (ăn x2, lời bet).
    // - Đoán sai  -> -bet (mất đúng số đã cược).
    // Vậy nếu cả 2 cùng đoán ĐÚNG (cùng chọn tài mà ra tài) -> cả 2 đều +bet.
    // Nếu cả 2 cùng đoán SAI  (cùng chọn xỉu mà ra tài) -> cả 2 đều -bet.

    // Xử lý kết quả cho USER
    if (userCorrect) {
        addCoins(user, bet);
        user.stats.wins++;
        addExp(user, 45);
        addHistory(user, `Thắng tài xỉu với AI ${formatMoney(bet)}`);
    } else {
        addCoins(user, -bet);
        user.stats.losses++;
        addExp(user, 15);
        addHistory(user, `Thua tài xỉu với AI ${formatMoney(bet)}`);
    }

    // Xử lý kết quả cho AI
    if (aiCorrect) {
        addCoins(ai, bet);
        addHistory(ai, `Thắng tài xỉu với ${user.name} ${formatMoney(bet)}`);
    } else {
        addCoins(ai, -bet);
        addHistory(ai, `Thua tài xỉu với ${user.name} ${formatMoney(bet)}`);
    }

    let resultLine;

    if (userCorrect && aiCorrect) {
        resultLine =
            `🎉 CẢ HAI ĐOÁN ĐÚNG! Mỗi bên +${formatMoney(bet)}\n` +
            `AI: "${pick(AI_TAIXIU_FLAVOR_WIN)}"`;
    } else if (!userCorrect && !aiCorrect) {
        resultLine =
            `💀 CẢ HAI ĐOÁN SAI! Mỗi bên -${formatMoney(bet)}\n` +
            `AI: "${pick(AI_TAIXIU_FLAVOR_LOSE)}"`;
    } else if (userCorrect) {
        resultLine =
            `🎉 BẠN ĐOÁN ĐÚNG! +${formatMoney(bet)}\n` +
            `AI: "${pick(AI_TAIXIU_FLAVOR_LOSE)}"`;
    } else {
        resultLine =
            `💀 BẠN ĐOÁN SAI! -${formatMoney(bet)}\n` +
            `AI: "${pick(AI_TAIXIU_FLAVOR_WIN)}"`;
    }

    saveDB();

    const choiceLabel = c => c === "tai" ? "TÀI" : "XỈU";

    await api.sendMessage(
        `🎲 TÀI XỈU — Bạn 🆚 AI\n\n` +
        `👤 Bạn đoán: ${choiceLabel(invite.choice)}${invite.amount ? "" : " (cược mặc định)"}\n` +
        `🤖 AI đoán: ${choiceLabel(aiChoice)}\n` +
        `💰 Cược: ${formatMoney(bet)}\n\n` +
        `🎲 [${a}] [${b}] [${c}] = ${total} → ${choiceLabel(diceResult)}\n\n` +
        `${resultLine}\n\n` +
        `💵 Số dư của bạn: ${formatMoney(user.coins)}`,
        threadID
    );
}

// ---------- CARO ĐỐI KHÁNG AI ----------

function detectCaroInvite(rawText) {

    const t = normalizeText(rawText);

    return /caro|co\s*ca\s*ro|\bx\s*o\b/.test(t);
}

// Chọn nước đi cho AI: ưu tiên thắng ngay, không thì chặn đối thủ,
// không thì chiếm giữa bàn, cuối cùng mới random — luật chơi thường,
// không dùng AI/LLM nên không tốn token.
function chooseCaroMove(board, aiSymbol, humanSymbol) {

    const emptyCells = board
        .map((v, i) => (v ? null : i))
        .filter(i => i !== null);

    for (const idx of emptyCells) {
        const trial = [...board];
        trial[idx] = aiSymbol;
        if (checkCaroWinner(trial) === aiSymbol) return idx;
    }

    for (const idx of emptyCells) {
        const trial = [...board];
        trial[idx] = humanSymbol;
        if (checkCaroWinner(trial) === humanSymbol) return idx;
    }

    if (!board[4]) return 4;

    return pick(emptyCells);
}

// Thực hiện 1 nước đi tự động cho AI trong ván caro của threadID (nếu
// đúng lượt AI). Trả về đoạn text để nối vào tin nhắn, hoặc null nếu
// không áp dụng (không phải ván AI, hoặc chưa tới lượt AI, hoặc ván
// đã kết thúc trước đó).
function performAiCaroMove(threadID) {

    const game = caroGames[threadID];

    if (!game || game.O !== AI_PLAYER_ID || game.turn !== "O") {
        return null;
    }

    const aiSymbol = "O";
    const humanSymbol = "X";

    const idx = chooseCaroMove(game.board, aiSymbol, humanSymbol);

    game.board[idx] = aiSymbol;

    const winner = checkCaroWinner(game.board);

    let text = `🤖 AI đánh ô ${idx + 1}\n\n` + renderCaroBoard(game.board);

    if (winner === "draw") {
        delete caroGames[threadID];
        text += `\n\n🤝 HÒA! Ván kết thúc.`;
    } else if (winner) {
        delete caroGames[threadID];
        text += `\n\n🤖 AI THẮNG! Cố lên lần sau nha 😎`;
    } else {
        game.turn = "X";
        text += `\n\nLượt của bạn. Đánh bằng /danh <1-9>`;
    }

    return text;
}

async function startCaroWithAi(api, event) {

    const threadID = event.threadID;
    const senderID = event.senderID || "unknown";
    const senderName = event.senderName || "Người chơi";

    const user = getUser(senderID, senderName);

    if (user.banned) {
        await api.sendMessage(
            "🚫 Bạn đang bị cấm dùng lệnh game/kinh tế trong nhóm này.",
            threadID
        );
        return;
    }

    if (caroGames[threadID]) {

        if (caroGames[threadID].O === AI_PLAYER_ID) {
            await api.sendMessage(
                "🎮 Đang có ván với AI rồi nè, đánh tiếp đi: /danh <1-9>",
                threadID
            );
        } else {
            await api.sendMessage(
                "❌ Đang có ván caro khác diễn ra trong đoạn chat này rồi.",
                threadID
            );
        }

        return;
    }

    caroGames[threadID] = {
        board: Array(9).fill(null),
        X: senderID,
        O: AI_PLAYER_ID,
        turn: "X"
    };

    await api.sendMessage(
        `⭕ CARO — Bạn 🆚 AI\n\n` +
        `❌ X: ${senderName}\n` +
        `⭕ O: AI\n\n` +
        renderCaroBoard(caroGames[threadID].board) +
        `\n\nLượt của bạn. Đánh bằng /danh <1-9>`,
        threadID
    );
}

// ---------- ĐIỀU PHỐI: bắt lời rủ chơi TRƯỚC KHI đụng tới Gemini ----------
//
// Trả về true nếu đã xử lý (là 1 lời rủ chơi game) -> KHÔNG gọi Gemini,
// false nếu không phải -> để handleGeminiChat xử lý như chat bình thường.
async function handleAiGameInvite(api, event) {

    if (!isAiPlayGameEnabled()) {
        return false;
    }

    const body = String(event.body || "").trim();

    if (!body || body.startsWith("/")) {
        return false;
    }

    const botID = String(api.getCurrentUserID());

    if (String(event.senderID || "") === botID) {
        return false;
    }

    const mentions = event.mentions || {};
    const isTagged = Object.keys(mentions).some(id => String(id) === botID);
    const isReplyToBot =
        event.type === "message_reply" &&
        String(event.messageReply?.senderID || "") === botID;

    if (!isTagged && !isReplyToBot) {
        return false;
    }

    const taiXiuInvite = detectTaiXiuInvite(body);

    if (taiXiuInvite) {
        await playAiTaiXiu(api, event, taiXiuInvite);
        return true;
    }

    if (detectCaroInvite(body)) {
        await startCaroWithAi(api, event);
        return true;
    }

    return false;
}

// ---------- AI TỰ VẬN HÀNH KINH TẾ (daily, gửi bank...) ----------
//
// Gọi định kỳ (mỗi 30s cùng các scheduler khác). daily() tự kiểm tra
// cooldown 24h bên trong nên gọi thường xuyên không sao, chỉ thật sự
// có tác dụng 1 lần/ngày.
function aiEconomyTick() {

    if (!isAiPlayGameEnabled()) return;

    const ai = getAiPlayer();

    daily(ai);

    // Thỉnh thoảng tự gửi bớt tiền vào tiết kiệm, giống 1 người chơi thật
    if (ai.coins > 200000 && Math.random() < 0.05) {

        const depositAmount = Math.round(
            ai.coins * (0.2 + Math.random() * 0.3)
        );

        addCoins(ai, -depositAmount);
        ai.bank.amount += depositAmount;
        ai.bank.since = ai.bank.since || Date.now();

        addHistory(ai, `Tự động gửi tiết kiệm ${formatMoney(depositAmount)}`);
    }

    saveDB();
}

// ============================================================
// AUTO WEATHER
// ============================================================

let lastWeatherDate = typeof db.weatherSentDate === "string" ? db.weatherSentDate : "";
let lastWeatherAttemptAt = 0;

async function autoWeather(api) {

    if (!CONFIG.DEFAULT_THREAD_ID) {
        return;
    }

    const now =
        new Date();

    const vietnamHour =
        Number(
            now.toLocaleString(
                "en-US",
                {
                    timeZone:
                        "Asia/Ho_Chi_Minh",
                    hour: "2-digit",
                    hour12: false
                }
            )
        );

    const minute =
        Number(
            now.toLocaleString(
                "en-US",
                {
                    timeZone:
                        "Asia/Ho_Chi_Minh",
                    minute: "2-digit"
                }
            )
        );

    const date =
        now.toLocaleDateString(
            "en-CA",
            {
                timeZone:
                    "Asia/Ho_Chi_Minh"
            }
        );

    if (
        (vietnamHour > CONFIG.WEATHER_HOUR ||
            (vietnamHour === CONFIG.WEATHER_HOUR && minute >= CONFIG.WEATHER_MINUTE)) &&
        lastWeatherDate !== date &&
        Date.now() - lastWeatherAttemptAt >= 5 * 60 * 1000
    ) {
        lastWeatherAttemptAt = Date.now();

        try {

            const weather =
                await getWeather(1);

            await api.sendMessage(
                `🌅 CHÀO BUỔI SÁNG!\n\n` +
                `🌤️ DỰ BÁO THỜI TIẾT\n` +
                `📍 ${CONFIG.WEATHER_LOCATION}\n\n` +
                weather,
                CONFIG.DEFAULT_THREAD_ID
            );

            lastWeatherDate = date;
            db.weatherSentDate = date;
            saveDB();

        } catch (e) {

            console.log(
                "Weather send failed; will retry:",
                e.message
            );
        }
    }
}

// ============================================================
// LOGIN
// ============================================================

const APPSTATE_FILE =
    "./appstate.json";

if (!fs.existsSync(APPSTATE_FILE)) {

    console.log(
        "❌ Không tìm thấy appstate.json"
    );

    console.log(
        "Hãy đặt appstate.json cùng thư mục bot.js."
    );

    process.exit(1);
}

const appstate =
    JSON.parse(
        fs.readFileSync(
            APPSTATE_FILE,
            "utf8"
        )
    );

// ============================================================
// START
// ============================================================

console.log("================================");
console.log("🤖 MESSENGER TOOL + GAME BOT");
console.log("================================");
console.log("Version:", APP_VERSION);
console.log("Node:", process.version);
console.log("Starting...");
console.log("");

fca.login(
    {
        appState: appstate
    },
    {},
    (err, api) => {

        if (err) {

            console.error(
                "❌ LOGIN ERROR:"
            );

            console.error(err);

            return;
        }

        console.log(
            "✅ LOGIN SUCCESS"
        );

        console.log(
            "🤖 BOT ONLINE"
        );

        console.log(
            "📍 Weather:",
            CONFIG.WEATHER_LOCATION
        );

        console.log(
            "🎮 Games: ONLINE"
        );

        console.log("");

        xiaomiOta.init({ db, saveDB, isAdmin, getDefaultThread: () => CONFIG.DEFAULT_THREAD_ID });
        autoUpdate.init({ db, saveDB, isOwner, getDefaultThread: () => CONFIG.DEFAULT_THREAD_ID });

        fca.listenMqtt(
            {
                api
            },
            async event => {

                if (!event) {
                    return;
                }

                if (
                    (event.type === "message" || event.type === "message_reply") &&
                    Array.isArray(db.botBans) &&
                    db.botBans.includes(String(event.senderID || "")) &&
                    !isOwner(String(event.senderID || ""))
                ) {
                    return;
                }

                if (db.botDisabled) {
                    const isMessage =
                        event.type === "message" || event.type === "message_reply";
                    const isOwnerControlCommand =
                        isMessage &&
                        isOwner(event.senderID || "unknown") &&
                        /^\/(?:tatbot|batbot)(?:\s|$)/i.test(String(event.body || "").trim());

                    if (!isOwnerControlCommand) {
                        return;
                    }
                }

                // FIX: /idnhom luôn được trả lời ở MỌI nhóm, kể cả nhóm
                // chưa nằm trong ALLOWED_THREAD_IDS — nếu không thì sẽ bị
                // kẹt vòng lặp (không lấy được ID nhóm mới để mà thêm vào).
                const isIdCommand =
                    (event.type === "message" || event.type === "message_reply") &&
                    /^\/(idnhom|threadid)\b/i.test(String(event.body || "").trim());

                // MỚI: Nếu nhóm này không nằm trong ALLOWED_THREAD_IDS
                // thì bot bỏ qua hoàn toàn (không chào, không trả lời tag,
                // không xử lý lệnh gì cả trong nhóm đó) — trừ /idnhom ở trên.
                if (!isIdCommand && !isThreadAllowed(event.threadID)) {
                    return;
                }

                if (
                    event.type === "event" ||
                    event.logMessageType === "log:subscribe"
                ) {
                    handleWelcome(api, event);
                }

                if (
                    event.type === "message" ||
                    event.type === "message_reply"
                ) {

                    console.log(
                        `[MESSAGE] [Thread: ${event.threadID}] ${event.body || ""}`
                    );

                    // Nếu là lệnh (bắt đầu bằng "/") -> handleCommand xử lý,
                    // kể cả lệnh không tồn tại (báo "❓ Không tìm thấy lệnh")
                    await handleCommand(
                        api,
                        event
                    );

                    // Rủ chơi game với AI (tài xỉu, caro) — xử lý bằng code,
                    // 0 token Gemini. Nếu đã bắt lời rủ thì không gọi chat AI.
                    const playedAiGame = await handleAiGameInvite(api, event);
                    if (playedAiGame) {
                        return;
                    }

                    // Nếu KHÔNG phải lệnh -> chỉ trả lời bằng Gemini khi bị
                    // TAG TÊN hoặc REPLY vào tin nhắn trước đó của bot
                    // (điều kiện được kiểm tra bên trong hàm)
                    await handleGeminiChat(api, event);
                }
            }
        );

        // Weather scheduler
        setInterval(
            () => {
                if (db.botDisabled) return;

                autoWeather(api);
                checkAlarms(api);
                checkDebtSeizures(api);
                bossTick(api).catch(e => console.log("Boss error:", e.message));
                dropTick(api).catch(e => console.log("Drop error:", e.message));
                xiaomiOta.dailyCheck(api).catch(e => console.log("OTA daily error:", e.message));
                autoUpdate.tick(api).catch(e => console.log("Auto update error:", e.message));
                aiEconomyTick();
            },
            30 * 1000
        );

    }
);
// update tienkj 20:41 1.7.1 - 2026-12-26
