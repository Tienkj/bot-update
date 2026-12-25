Bot Update

Hệ thống bot updater hỗ trợ cập nhật bot từ xa bằng manifest được xác thực chữ ký số Ed25519.

Phiên bản Stable

Stable 1.5.4

- Tối ưu lệnh "/thaydoi": chỉ hiển thị phiên bản hiện tại và bản cập nhật lớn gần nhất.

Stable 1.5.3

- Bổ sung lệnh "/thaydoi" và "/help thaydoi" để xem lịch sử cập nhật gần đây.

Stable 1.5.2

- Bổ sung lệnh "/system" dành cho quản trị viên, hiển thị CPU, RAM, dung lượng ổ đĩa gốc và lưu lượng mạng.
- Bổ sung "/cambot" và "/gocambot" để chặn hoặc bỏ chặn người dùng trên toàn hệ thống.
- Giữ nguyên chức năng "/cam" chỉ áp dụng trong nhóm.

Stable 1.5.0

- Bổ sung Lucky Box sử dụng tiền ảo, giới hạn một lần mua mỗi người dùng trong ngày theo múi giờ Việt Nam.
- Tự động thử gửi lại thông báo thời tiết khi gặp lỗi kết nối tạm thời.
- Lưu ngày đã gửi để tránh gửi trùng sau khi bot khởi động lại.
- Bổ sung "/version". Sử dụng "/help kinhte" để xem chi phí và tỷ lệ Lucky Box.

---

Cấu trúc dự án

Tệp| Chức năng
"botbeta.js"| Mã nguồn bot
"auto_update.js"| Bộ cập nhật tự động
"update_tool.js"| Công cụ tạo khóa và manifest có chữ ký
"manifest.json"| Manifest cập nhật được tạo trong quá trình build

1. Tạo khóa Ed25519

Chỉ cần thực hiện một lần. Yêu cầu Node.js 16 trở lên.

node update_tool.js keygen

Công cụ sẽ tạo:

- "update-private.pem": khóa riêng, chỉ lưu trên máy cá nhân.
- "update-public.txt": khóa công khai, có thể đưa vào cấu hình bot.

Cảnh báo: Tuyệt đối không tải "update-private.pem" lên GitHub, kể cả repository riêng tư.

2. Tạo manifest cập nhật

Khi các tệp nguồn được push lên nhánh "main", GitHub Actions sẽ:

1. Đọc phiên bản từ footer cuối "botbeta.js", theo định dạng:
   
   // update tienkj <version> - YYYY-MM-DD

2. So sánh phiên bản với manifest Stable hiện tại.

3. Kiểm tra phiên bản mới có lớn hơn phiên bản hiện tại hay không.

4. Ký và cập nhật manifest bằng GitHub Actions Secret "UPDATE_PRIVATE_KEY".

Build thủ công

Tạo bản Stable:

node update_tool.js build 1.5.5 "Mo ta thay doi" stable

Tạo bản Beta:

node update_tool.js build 1.5.5-beta1 "Mo ta ban beta" beta

Lưu ý:

- Stable sử dụng mã nguồn từ nhánh "main".
- Beta sử dụng mã nguồn từ nhánh "beta".
- Build một kênh sẽ giữ nguyên kênh còn lại.
- Phải push mã nguồn lên đúng nhánh trước khi build.
- Sau khi build, push "manifest.json" lên nhánh "main".
- Không chỉnh sửa thủ công nội dung payload trong manifest sau khi ký.
- Nếu thay đổi bất kỳ tệp nào sau khi build, cần build lại manifest.

Commit và push

git add botbeta.js auto_update.js xiaomi_ota.js update_tool.js manifest.json
git commit -m "Release 1.5.5"
git push

3. Cấu hình bot

Sau khi "manifest.json" đã có trên nhánh "main", gửi các lệnh sau cho bot:

/update set url https://raw.githubusercontent.com/Tienkj/bot-update/main/manifest.json
/update set key <noi-dung-trong-update-public.txt>
/update mode notify
/update check

Trong đó:

- "url": địa chỉ manifest.
- "key": nội dung khóa công khai.
- "notify": chế độ thông báo khi có bản cập nhật.
- "check": kiểm tra cập nhật mới.

Chỉ chuyển sang chế độ "auto" sau khi đã kiểm tra xác thực chữ ký và có supervisor quản lý khởi động lại cũng như rollback.

4. Bảo mật

- Không công khai khóa riêng "update-private.pem".
- Không đưa khóa riêng vào mã nguồn hoặc GitHub.
- Chỉ sử dụng manifest đã được ký bằng khóa riêng tương ứng.
- Không sửa nội dung manifest sau khi ký.
- Luôn kiểm tra chữ ký trước khi chấp nhận bản cập nhật.
