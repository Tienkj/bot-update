# bot-update

# Bot updater

## Stable 1.5.0

- Thêm Lucky Box mua bằng tiền ảo, tối đa một hộp mỗi người mỗi ngày theo giờ Việt Nam.
- Dự báo thời tiết tự thử gửi lại sau lỗi kết nối tạm thời và lưu ngày đã gửi để tránh gửi lặp sau khi bot khởi động lại.
- Bổ sung lệnh `/version` để xem phiên bản bot.
- Gõ `/help kinhte` để xem hướng dẫn Lucky Box.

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

Sau khi sua code va cap nhat file trong thu muc repo:

```bash
node update_tool.js build 1.0.1 "Mo ta thay doi"
```

Lenh tao `manifest.json` ky bang khoa rieng. Sau do:

```bash
git add botbeta.js auto_update.js manifest.json
git commit -m "Release 1.0.1"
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
