Bot Updater

Hệ thống cập nhật bot từ xa bằng manifest được xác thực chữ ký số Ed25519.

Lịch sử phiên bản Stable

1.5.4

• Tối ưu lệnh /thaydoi: chỉ hiển thị phiên bản hiện tại và bản cập nhật lớn gần nhất.

1.5.3

• Bổ sung lệnh /thaydoi và /help thaydoi để xem lịch sử cập nhật gần đây.

1.5.2

• Bổ sung lệnh /system cho quản trị viên: hiển thị CPU, RAM, dung lượng ổ đĩa gốc và lưu lượng mạng.
• Bổ sung /cambot và /gocambot để chặn hoặc bỏ chặn người dùng trên toàn hệ thống.
• Lệnh /cam vẫn chỉ áp dụng trong nhóm.

1.5.0

• Bổ sung Lucky Box dùng tiền ảo, mỗi người được mua một lần mỗi ngày (theo múi giờ Việt Nam). Xem chi phí và tỷ lệ bằng /help kinhte.
• Tự động thử gửi lại thông báo thời tiết khi gặp lỗi kết nối tạm thời.
• Lưu ngày đã gửi để tránh gửi trùng sau khi bot khởi động lại.
• Bổ sung lệnh /version.

Cấu trúc dự án

Tệp 	Chức năng
botbeta.js 	Mã nguồn bot
auto_update.js 	Bộ cập nhật tự động
xiaomi_ota.js 	Mô-đun Xiaomi OTA
update_tool.js 	Công cụ tạo khóa và manifest có chữ ký
manifest.json 	Manifest cập nhật, được tạo khi build

1. Tạo khóa Ed25519

Chỉ cần thực hiện một lần. Yêu cầu Node.js 16 trở lên.

node update_tool.js keygen
Tệp được tạo 	Mô tả
update-private.pem 	Khóa riêng, dùng để ký manifest
update-public.txt 	Khóa công khai, dùng để cấu hình bot

⚠️ Tuyệt đối không commit update-private.pem vào repository, kể cả repository riêng tư.

Nên thêm vào .gitignore:

update-private.pem

2. Tạo manifest

Tự động bằng GitHub Actions

Khi mã nguồn được push lên nhánh main, GitHub Actions sẽ:

1. Đọc phiên bản từ dòng cuối của botbeta.js, theo định dạng:
// update tienkj <version> - YYYY-MM-DD
2. So sánh với phiên bản trong manifest Stable hiện tại.
3. Kiểm tra phiên bản mới có lớn hơn hay không.
4. Ký và cập nhật manifest bằng Actions Secret UPDATE_PRIVATE_KEY.

Để phát hành Beta bằng GitHub Actions, cập nhật footer phiên bản trong `botbeta.js` trên nhánh `beta`, push mã nguồn lên nhánh đó, rồi chạy workflow **Build and Sign Beta OTA** trên nhánh `main`. Workflow kiểm tra phiên bản Beta mới hơn manifest hiện tại và tự commit manifest đã ký lên `main`.

Build thủ công

# Stable
node update_tool.js build 1.5.5 "Mo ta thay doi" stable

# Beta
node update_tool.js build 1.5.5-beta1 "Mo ta ban beta" beta

Lưu ý:

• Stable dùng mã nguồn từ nhánh main, Beta dùng mã nguồn từ nhánh beta.
• Build một kênh sẽ giữ nguyên kênh còn lại.
• Phải push mã nguồn lên đúng nhánh trước khi build.
• Sau khi build, push manifest.json lên nhánh main.
• Không sửa nội dung payload trong manifest sau khi ký.
• Nếu thay đổi bất kỳ tệp nguồn nào sau khi build, cần build lại manifest.

3. Phát hành

Push mã nguồn (ví dụ cho bản Stable):

git add botbeta.js auto_update.js xiaomi_ota.js update_tool.js
git commit -m "Release 1.5.5"
git push origin main

Nếu build thủ công, push tiếp manifest sau khi build (từ nhánh main):

git add manifest.json
git commit -m "Update manifest 1.5.5"
git push origin main

4. Cấu hình bot

Sau khi manifest.json đã có trên nhánh main, gửi lần lượt cho bot:

/update set url https://raw.githubusercontent.com/Tienkj/bot-update/main/manifest.json
/update set key <nội-dung-trong-update-public.txt>
/update mode notify
/update check
Lệnh 	Ý nghĩa
set url 	Đặt địa chỉ manifest
set key 	Đặt khóa công khai
mode notify 	Chỉ thông báo khi có bản cập nhật
check 	Kiểm tra bản cập nhật mới

Chỉ chuyển sang chế độ auto sau khi đã kiểm tra xác thực chữ ký và có supervisor quản lý việc khởi động lại cũng như rollback.

Bảo mật

• Không công khai khóa riêng hoặc đưa khóa vào mã nguồn.
• Nơi duy nhất trên GitHub được lưu khóa riêng là Actions Secret UPDATE_PRIVATE_KEY.
• Chỉ dùng manifest được ký bằng khóa riêng tương ứng.
• Không sửa manifest sau khi ký.
• Luôn kiểm tra chữ ký trước khi chấp nhận bản cập nhật.
