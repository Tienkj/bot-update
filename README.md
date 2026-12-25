# bot-update

# Bot updater

## Stable 1.5.4

- Keeps `/thaydoi` concise: current release plus the latest major update.

## Stable 1.5.3

- Adds `/thaydoi` and `/help thaydoi` with recent release notes.

## Stable 1.5.2

- Adds admin-only `/system` status for CPU, RAM, root disk, and 1-second network throughput.
- Adds `/cambot` and `/gocambot` to globally block or restore a user (reply to their message).
- Keeps the existing group-only `/cam` behavior.

## Stable 1.5.0

- Adds a virtual-currency Lucky Box, limited to one purchase per user per Vietnam calendar day.
- Retries the daily weather send after transient messaging connection errors and stores the sent date to avoid duplicate sends after restarts.
- Adds `/version`; run `/help kinhte` for Lucky Box cost and odds.

Repo nay chua ma bot va bo cap nhat co ky so Ed25519.

## File

- `botbeta.js`: ma bot.
- `auto_update.js`: bo cap nhat.
- `update_tool.js`: tao khoa va manifest da ky.
- `manifest.json`: duoc tao tren may chay lenh build, sau do commit/push len GitHub.

## Tao khoa (chi lam mot lan)

Can Node.js 16+:

```bash
node update_tool.js keygen
```

Lenh tao:
- `update-private.pem`: khoa rieng, chi giu tren may cua ban, KHONG upload GitHub.
- `update-public.txt`: khoa cong khai, co the sao chep vao bot.

## Tao manifest moi

Ban stable duoc phat hanh tu dong khi cac file nguon duoc push len `main`.
Workflow doc version tu footer cuoi `botbeta.js` theo dang
`// update tienkj <version> - YYYY-MM-DD`, kiem tra version lon hon manifest
stable hien tai, sau do ky va cap nhat manifest bang secret
`UPDATE_PRIVATE_KEY` cua GitHub Actions.

Sau khi sua code va cap nhat file trong thu muc repo:

```bash
node update_tool.js build 1.4.3 "Mo ta thay doi" stable
# Beta releases require a beta version suffix and read files from branch beta:
node update_tool.js build 1.4.3-beta1 "Mo ta ban beta" beta
```

Lenh chi cap nhat kenh duoc chon va giu nguyen kenh con lai. File stable duoc tai
tu nhanh `main`, file beta tu nhanh `beta`. Hay push cac file nguon len dung nhanh
truoc khi build, sau do push `manifest.json` len `main`. Manifest duoc ky bang khoa rieng.
Sau do:

```bash
git add botbeta.js auto_update.js xiaomi_ota.js update_tool.js manifest.json
git commit -m "Release 1.4.3"
git push
```

Khong sua tay noi dung payload trong manifest sau khi ky. Neu sua bat ky file nao sau khi build, phai build lai manifest.

## Cau hinh bot

Sau khi repo co `manifest.json` tren nhanh `main`, gui lenh cho bot:

```
/update set url https://raw.githubusercontent.com/Tienkj/bot-update/main/manifest.json
/update set key <noi-dung-trong-update-public.txt>
/update mode notify
/update check
```

Chi chuyen sang `auto` sau khi da kiem tra ky va co supervisor quan ly restart/rollback. Khong dua `update-private.pem` len GitHub, ke ca repo private.
