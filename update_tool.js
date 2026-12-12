"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const OWNER = "Tienkj";
const REPO = "bot-update";
const BRANCH = "main";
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

function build(version, notes) {
    if (!/^\d+(?:\.\d+)*(?:-beta\.?\d+)?$/.test(version || "")) {
        fail("Version khong hop le. Vi du: 1.0.1 hoac 1.1.0-beta1");
    }
    if (!fs.existsSync("update-private.pem")) {
        fail("Khong tim thay update-private.pem. Chay keygen truoc.");
    }

    const files = {};
    for (const name of FILES) {
        const filePath = path.resolve(name);
        if (!fs.existsSync(filePath)) fail("Thieu file " + name);
        const bytes = fs.readFileSync(filePath);
        files[name] = {
            url: "https://raw.githubusercontent.com/" + OWNER + "/" + REPO + "/" + BRANCH + "/" + name,
            sha256: crypto.createHash("sha256").update(bytes).digest("hex")
        };
    }

    const payload = JSON.stringify({
        channels: {
            stable: { version, notes: notes || "", files }
        }
    });

    const privateKey = crypto.createPrivateKey(fs.readFileSync("update-private.pem", "utf8"));
    const sig = crypto.sign(null, Buffer.from(payload, "utf8"), privateKey).toString("base64");
    const envelope = { payload, sig };

    fs.writeFileSync("manifest.json", JSON.stringify(envelope, null, 2) + "\n");
    console.log("Da tao manifest.json cho stable " + version);
    console.log("SHA256:");
    for (const [name, info] of Object.entries(files)) console.log(name + "  " + info.sha256);
    console.log("\nHay commit/push botbeta.js, auto_update.js, xiaomi_ota.js va manifest.json len nhanh main.");
}

const [command, version, ...noteParts] = process.argv.slice(2);
if (command === "keygen") keygen();
else if (command === "build") build(version, noteParts.join(" "));
else {
    console.log("Dung lenh:");
    console.log("  node update_tool.js keygen");
    console.log('  node update_tool.js build 1.0.1 "Mo ta ban cap nhat"');
    process.exit(command ? 1 : 0);
}
