"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const OWNER = "Tienkj";
const REPO = "bot-update";
const BRANCHES = {
    stable: "main",
    beta: "beta"
};
const FILES = ["botbeta.js", "auto_update.js", "xiaomi_ota.js"];

function fail(message) {
    console.error("ERROR:", message);
    process.exit(1);
}

function keygen() {
    if (fs.existsSync("update-private.pem")) {
        fail("update-private.pem da ton tai. Khong ghi de khoa cu.");
    }

    const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
        publicKeyEncoding: { type: "spki", format: "der" },
        privateKeyEncoding: { type: "pkcs8", format: "pem" }
    });

    fs.writeFileSync("update-private.pem", privateKey, { mode: 0o600, flag: "wx" });
    const pub = publicKey.toString("base64");
    fs.writeFileSync("update-public.txt", pub + "\n", { flag: "w" });

    console.log("Da tao khoa.");
    console.log("PUBLIC KEY (dan vao lenh /update set key):");
    console.log(pub);
    console.log("\nGiu update-private.pem rieng tren may. TUYET DOI KHONG UP LEN GITHUB.");
}

function build(version, notes, channel = "stable") {
    if (!/^\d+(?:\.\d+)*(?:-beta\.?\d+)?$/.test(version || "")) {
        fail("Version khong hop le. Vi du: 1.0.1 hoac 1.1.0-beta1");
    }
    if (!Object.prototype.hasOwnProperty.call(BRANCHES, channel)) {
        fail("Channel khong hop le. Dung stable hoac beta.");
    }
    if (channel === "beta" && !/-beta\.?\d+$/.test(version)) {
        fail("Ban beta nen co hau to -beta1, -beta.2...");
    }
    if (channel === "stable" && /-beta\.?\d+$/.test(version)) {
        fail("Khong dung hau to beta cho kenh stable.");
    }
    if (!fs.existsSync("update-private.pem")) {
        fail("Khong tim thay update-private.pem. Chay keygen truoc.");
    }

    const sourceBranch = BRANCHES[channel];
    const files = {};

    for (const name of FILES) {
        const filePath = path.resolve(name);
        if (!fs.existsSync(filePath)) fail("Thieu file " + name);

        const bytes = fs.readFileSync(filePath);
        files[name] = {
            url: "https://raw.githubusercontent.com/" + OWNER + "/" + REPO + "/" + sourceBranch + "/" + name,
            sha256: crypto.createHash("sha256").update(bytes).digest("hex")
        };
    }

    let channels = {};
    if (fs.existsSync("manifest.json")) {
        try {
            const existing = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
            const existingPayload = JSON.parse(existing.payload);
            if (existingPayload.channels && typeof existingPayload.channels === "object") {
                channels = existingPayload.channels;
            }
        } catch (e) {
            fail("manifest.json hien tai khong hop le: " + e.message);
        }
    }

    channels[channel] = { version, notes: notes || "", files };
    for (const [channelName, release] of Object.entries(channels)) {
        const branch = BRANCHES[channelName];
        if (!branch || !release.files || typeof release.files !== "object") continue;
        for (const fileName of Object.keys(release.files)) {
            release.files[fileName].url =
                "https://raw.githubusercontent.com/" + OWNER + "/" + REPO + "/" + branch + "/" + fileName;
        }
    }

    const payload = JSON.stringify({ channels });
    const privateKey = crypto.createPrivateKey(fs.readFileSync("update-private.pem", "utf8"));
    const sig = crypto.sign(null, Buffer.from(payload, "utf8"), privateKey).toString("base64");

    fs.writeFileSync("manifest.json", JSON.stringify({ payload, sig }, null, 2) + "\n");

    console.log("Da tao manifest.json cho " + channel + " " + version);
    console.log("Kenh " + channel + " se tai file tu nhanh: " + sourceBranch);
    console.log("SHA256:");
    for (const [name, info] of Object.entries(files)) {
        console.log(name + "  " + info.sha256);
    }

    console.log("\nQUAN TRONG:");
    console.log("1. Push " + FILES.join(", ") + " len nhanh " + sourceBranch + ".");
    console.log("2. Push manifest.json len nhanh main.");
    console.log("3. Chi build sau khi cac file tren may dung la dung ma nguon cua kenh " + channel + ".");
    console.log("4. Khong bao gio upload update-private.pem len GitHub.");
}

const [command, version, ...noteParts] = process.argv.slice(2);

if (command === "keygen") {
    keygen();
} else if (command === "build") {
    const channelArg = noteParts.at(-1);
    const channel = ["stable", "beta"].includes(channelArg) ? noteParts.pop() : "stable";
    build(version, noteParts.join(" "), channel);
} else {
    console.log("Dung lenh:");
    console.log("  node update_tool.js keygen");
    console.log('  node update_tool.js build 1.0.7 "Mo ta ban cap nhat" stable');
    console.log('  node update_tool.js build 1.4.3-beta1 "Mo ta ban beta" beta');
    process.exit(command ? 1 : 0);
}
