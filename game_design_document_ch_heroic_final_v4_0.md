# Game Design Document: Chế độ "Heroic" (Final Master Plan v4.0)

Bản thiết kế hoàn chỉnh cho chế độ **Heroic** (12 người chơi, 1v1 Arena kết hợp Roguelike thẻ bài) theo định hướng **Gunplay-First**: giữ nguyên thông số súng gốc đã cân bằng, tắt hoàn toàn hồi máu tự nhiên, kiểm soát chặt trần sát thương từ thẻ bài để kỹ năng bắn súng luôn là yếu tố quyết định.

---

## 1. Tổng quan & Vòng lặp Trận đấu (Core Loop)

* **Thể loại:** FPS Đấu trường 1v1 kết hợp Roguelike thẻ bài.
* **Quy mô & Mạng:** **12 người chơi**, **5 mạng** xuyên suốt giải (thua 1 round mất 1 mạng, về 0 mạng bị loại).
* **Thời lượng dự kiến:** Trung bình **14–18 round** (có thể bật tùy chọn *Heroic Fever* từ Round 10 trở đi thua mất 2 mạng hoặc giảm xuống 4 mạng nếu muốn rút gọn thời lượng).
* **Luật Hồi máu Cốt lõi:** Tắt hoàn toàn khả năng tự hồi máu. Máu chỉ có thể hồi thông qua các thẻ kỹ năng có hiệu ứng hồi máu (trần hồi tối đa **60 HP/round**).

### Nhịp độ 1 Round
| Pha | Thời gian | Nội dung & Cơ chế |
| :--- | :--- | :--- |
| **Soi bài & Loadout** | **10 giây** | Công bố cặp đấu, hiển thị vũ khí và toàn bộ thẻ bài của đối thủ. Người chơi đứng tại spawn (khóa di chuyển) và chọn súng trong hạng mục được random cho cặp đấu. |
| **Đấu súng (Combat)** | **75 giây** | Khóa kỹ năng Active trong 5s đầu. Từ giây thứ 25, kích hoạt **Radar Ping** mỗi 15s (hiện vùng ~6m quanh đối thủ trong 2s) để chống câu giờ. |
| **Overtime** | **30 giây** | Vòng bo năng lượng thu hẹp dần về tâm đấu trường, đồng thời mở điểm chiếm đóng ở giữa (đứng một mình 3s thắng ngay). |
| **Bo Tử Thần (Final Collapse)** | **15 giây** | Nếu hết 30s Overtime mà cả 2 vẫn còn sống, vòng bo tiếp tục thu hẹp đến khi đóng kín hoàn toàn (không còn không gian di chuyển), ép buộc phải có người bị hạ gục. *(Bỏ hoàn toàn cơ chế phân định hòa theo % HP hoặc tung đồng xu).* |
| **Ngoại lệ (Chết cùng lúc)** | — | Chỉ áp dụng khi cả hai chết cùng khung hình (Trade Kill hoặc chết bo cùng tick): bên gây tổng sát thương cao hơn trong round thắng. |
| **Tổng kết** | **3 giây** | Người thua mất 1 mạng. Người hết mạng chuyển sang Khán giả hoặc rời phòng tìm trận mới. |
| **Card Draft** | **15 giây** | Mọi người còn sống (kể cả người nhận Bye) chọn 1 trong 3 thẻ. Nếu hết giờ chưa chọn, hệ thống **tự động pick ngẫu nhiên 1 trong 3 thẻ đang hiển thị**. |

### Cơ chế Cận Tử (Last Life Bonus)
* Ngay khi một người chơi bị trừ xuống còn **đúng 1 mạng cuối cùng**, ở pha Draft kế tiếp họ được kích hoạt **Bốc Bài Cận Tử**: nhận thêm **1 lượt chọn thẻ thưởng** (chọn 1 trong 3 thẻ thuộc bậc tương ứng của round đó, tối đa kích hoạt 1 lần/trận).

---

## 2. Gunplay Nền tảng & Luật Vũ khí

Toàn bộ thông số sát thương, độ rơi đạn, độ giật và hệ số vùng (đầu/thân/tay chân) sử dụng **trực tiếp hệ thống gunplay gốc của game**. Thẻ bài chỉ đóng vai trò modifier chiến thuật, tuyệt đối không có lock-on, aim-assist hay kỹ năng biến súng thường thành sát thương diện rộng (AoE).

### Chống Meta 1 Súng
1. **Random Hạng mục theo từng cặp đấu:** Không cố định lịch súng theo số round. Ở pha Soi bài (10s) mỗi round, từng cặp 1v1 được hệ thống **random độc lập 1 hạng mục vũ khí** (Sidearm, SMG/PDW, AR/Carbine, Shotgun, Sniper/DMR, LMG...). Hai người chơi trong cặp tự do chọn khẩu súng và phụ kiện (Attachment) quen tay trong hạng mục đó.
2. **Luật Cấm Dùng Lại (Weapon Lockout):** Khẩu súng chính vừa dùng để **thắng** round trước sẽ bị khóa ở round kế tiếp. Nếu round sau cặp đấu random trúng lại hạng mục cũ, người thắng bắt buộc phải đổi sang một khẩu súng khác.

---

## 3. Ghép cặp, Draft, Slot & Trần Chỉ số

### Thuật toán Ghép cặp & Free Round (Bye)
1. **Chọn người nhận Bye (khi số người sống là số lẻ):** Lọc danh sách `eligible` gồm những người chưa từng nhận Bye (`hasReceivedBye == false`); nếu rỗng thì reset cờ cho toàn bộ người còn sống. Nếu còn $\ge 3$ người, tạm loại người vừa nhận Bye ở round trước. Chọn **ngẫu nhiên** 1 người trong `eligible`. Người nhận Bye vào **Spectator Mode** hoặc **Warm-up Range** trong lúc chờ, vẫn được Draft nhưng không nhận thưởng Comeback của người thua.
2. **Ghép cặp Swiss mềm:** Ưu tiên ghép những người có số mạng gần nhau và tránh gặp lại 2 đối thủ gần nhất (bỏ ràng buộc rematch khi còn $\le 3$ người).
3. **Mất kết nối:** Quá 20s xử thua round và trừ mạng; thoát hẳn hoặc AFK 2 round liên tiếp sẽ bị loại.

### Đồng bộ Bậc Thẻ (Synced Tier Draft) & Comeback
Cả phòng dùng chung một mẫu độ hiếm mỗi lượt (nội dung thẻ rút riêng, không trùng thẻ đã sở hữu; từ Draft 3 đảm bảo ít nhất 1 thẻ cùng Tag với build hiện tại):

| Lượt Draft | Mẫu 3 thẻ cả phòng |
| :--- | :--- |
| **Draft 0 (Khởi đầu)** | Common ×3 |
| **Sau Round 1** | Common ×2, Rare |
| **Sau Round 2** | Common, Rare ×2 |
| **Sau Round 3–4, 7, 9** | Rare ×2, Epic |
| **Sau Round 5, 8, 10** | Rare, Epic ×2 |
| **Sau Round 6, 11** | **Heroic Draft:** Heroic ×3 |
| **Sau Round 12+** | Rare, Epic ×2 (lặp lại Heroic Draft mỗi 5 round) |

* **Giới hạn 8 Slot:** **2 Active** (`Q` / `E`, hồi chiêu reset mỗi round), **1 Heroic**, và **5 Passive** *(có thể mở lên 6 Passive bằng thẻ Huyết Thệ)*. Khi đầy slot mà chọn thẻ mới, người chơi chọn ghi đè 1 thẻ cũ hoặc bỏ qua.
* **Reroll & Comeback:** Khởi đầu có 1 Reroll (tối đa 3). **Thua round:** nhận +1 Reroll và được **nhìn thấy 4 thẻ** thay vì 3. Bỏ qua (Skip) lượt Draft: nhận +1 Reroll.

### Trần Chỉ số (Hard Caps — Gunplay-First)
Công thức tính: $\text{FinalStat} = \text{Clamp}\big((\text{Base} + \text{Flat}) \times (1 + \sum \text{Percent}),\; \text{Cap}\big)$.
* **Sát thương gây ra tối đa:** `+18%`
* **Tốc độ bắn (RPM) tối đa:** `+12%`
* **Sát thương hiệu ứng (DoT / Proc):** Tối đa `15 dmg / 5 giây`
* **HP tối đa:** `+35%` (Giáp tính riêng, tối đa `+30`)
* **Tốc độ di chuyển:** `+20%`
* **Giảm độ giật (Recoil):** `-45%`
* **Tốc độ nạp đạn / ADS / Rút súng:** `+40%`
* **Hồi máu từ thẻ:** Tối đa `60 HP / round`

---

## 4. Bộ Thẻ Bài Hoàn chỉnh (58 Thẻ)

Ký hiệu: **C** (Common), **R** (Rare), **E** (Epic), **H** (Heroic) | **P** (Passive), **A** (Active).

### Hệ 1: Hỏa lực (12 Thẻ — Tag: `Súng`)
| Tên thẻ | Bậc | Loại | Hiệu ứng | Tag |
| :--- | :--- | :--- | :--- | :--- |
| **Tay Thần Tốc** | C | P | +25% tốc độ nạp đạn và rút súng. | Súng |
| **Băng Đạn Mở Rộng** | C | P | +30% dung lượng băng đạn. | Súng |
| **Nòng Ổn Định** | C | P | -20% recoil dọc, -25% độ lệch tâm khi di chuyển. | Súng |
| **Mắt Diều Hâu** | C | P | +20% tốc độ ADS, hiện thanh máu địch khi lia tâm qua. | Súng |
| **Đạn Siêu Tốc** | R | P | +30% vận tốc đạn, -25% độ rơi đạn. | Súng |
| **Nòng Dài** | R | P | Mốc bắt đầu giảm sát thương theo tầm lùi xa thêm 20%. | Súng |
| **Đầu Đạn Rỗng** | R | P | Headshot +10% sát thương, bắn trúng tay/chân -10%. | Súng, Liều lĩnh |
| **Viên Đạn Cuối** | R | P | 3 viên cuối băng +20% sát thương, tiếng nổ lớn lộ vị trí. | Súng, Liều lĩnh |
| **Giảm Thanh** | R | P | Tiếng bắn nhỏ, không lộ khi Radar Ping lúc đang bắn, -8% sát thương tầm xa. | Súng |
| **Ép Xung Nòng** | E | P | +10% tốc độ bắn (RPM), +20% recoil dọc. | Súng, Liều lĩnh |
| **Phát Bắn Hủy Diệt** | H | P | Viên đầu tiên sau mỗi lần nạp +35% sát thương (cộng thêm tối đa 15 dmg, không 1-shot từ 100 HP). | Súng |
| **Viên Đạn Lớn** | H | P | **10% lượng đạn đầu tiên** của băng đạn đầu tiên trong round **xuyên mọi loại tường** với **70% sát thương** (tối thiểu 1 viên, 5% với lmg). Hết 10% hoặc thay đạn sẽ mất hiệu ứng. | Súng |

### Hệ 2: Cơ động (9 Thẻ — Tag: `Cơ động`)
| Tên thẻ | Bậc | Loại | Hiệu ứng | Tag |
| :--- | :--- | :--- | :--- | :--- |
| **Giày Gió** | C | P | +8% tốc độ chạy và đi bộ. | Cơ động |
| **Ra Tay Chớp Nhoáng** | C | P | Giảm 40% độ trễ từ chạy nước rút sang bắn (sprint-to-fire). | Cơ động |
| **Mở Màn** | C | A | 2s sau khi kích hoạt +35% tốc độ chạy. | Cơ động |
| **Bước Nhẹ** | R | P | tốc độ di chuyển như nhau với mọi loại súng và bằng tốc độ di chuyển khi cầm dao, +10% tốc độ đi khi ngắm. | Cơ động |
| **Xạ Thủ Không Trung** | R | P | Giảm 50% độ lệch tâm khi nhảy, rơi, trượt. | Cơ động |
| **Lướt Ảnh** | R | A | Lướt 5m theo hướng di chuyển, CD 9s, không miễn sát thương. | Cơ động |
| **Nhảy Kép** | E | P | Nhảy thêm 1 lần trên không (cao 70%), bắn lúc nhảy lần hai lệch tâm +30%. | Cơ động |
| **Móc Kéo** | E | A | Bắn móc tới tường/bục trong 15m để kéo mình lên, CD 14s, không dùng khi ADS. | Cơ động |
| **Trọng Lực Mặt Trăng** | H | P | Nhảy cao ×1.8, bỏ cooldown cho nhảy, có thể dolphin dive midair, nhận +10% sát thương khi đang trên không. | Cơ động, Liều lĩnh |

### Hệ 3: Chiến thuật & Utility (11 Thẻ — Tag: `Chiến thuật`)
| Tên thẻ | Bậc | Loại | Hiệu ứng | Tag |
| :--- | :--- | :--- | :--- | :--- |
| **Khói Chiến Thuật** | C | A | Nhận 2 trái lựu đạn khói đầu round | Chiến thuật |
| **Đèn Chớp** | C | A | Nhận 2 trái flash đầu round | Chiến thuật |
| **Đạn Đánh Dấu** | R | P | Bắn trúng hiện viền đỏ xuyên tường quanh đối thủ 1s. | Chiến thuật |
| **Sonar** | R | A | Lộ đối thủ xuyên tường 2.5s (0.5s/tick), CD 20s (địch nghe tiếng "ping" cảnh báo). | Chiến thuật |
| **Mìn Cảm Ứng** | R | A | Đặt 1 mìn (có tiếng bíp, gần như tàng hình): 30 sát thương + làm chậm 25% trong 2s, CD 15s. | Chiến thuật |
| **Lựu Đạn Phá Góc** | R | A | Nhận 1 trái lựu đạn, CD 30s, sát thương lựu đạn cap tại 50 dmg. | Chiến thuật |
| **Bóng Ma** | E | P | Loại bỏ tiếng chân, +5% tốc độ di chuyển, không còn khả năng bị quét | Chiến thuật |
| **Ảo Ảnh Phân Thân** | E | A | Bản sao hologram chạy 5s về hướng ngắm; địch bắn trúng bị lộ vị trí và lóa nhẹ 1s, CD 35s. | Chiến thuật |
| **Áo Choàng Tàng Hình** | E | A | Mờ 75% trong 4s, +10% tốc chạy, bắn hoặc bị bắn là hiện hình, CD 22s. | Chiến thuật |
| **Lựu Đạn Nhiễu Sóng** | E | A | Nhận 1 lựu đạn nhiễu: Khi chạm bề mặt, tạo vùng nhiễu 3m trong 2s làm đảo phím di chuyển địch nếu trúng, CD 40s. | Chiến thuật |
| **Tua Ngược Thời Gian** | H | A | Quay về vị trí và mức máu của 3s trước (1 lần/round); địch thấy bóng ma điểm quay về. | Chiến thuật |

### Hệ 4: Sinh tồn & Hồi máu (7 Thẻ — Tag: `Phòng thủ` / `Hồi máu`)
| Tên thẻ | Bậc | Loại | Hiệu ứng | Tag |
| :--- | :--- | :--- | :--- | :--- |
| **Giáp Phản Ứng** | C | P | +25 Giáp (hấp thụ trước HP), nạp lại mỗi round. | Phòng thủ |
| **Tái Sinh** | R | P | Mở khóa khả năng tự hồi **4 HP/giây** sau 5s không nhận sát thương (tối đa 35 HP/round). | Hồi máu |
| **Hấp Huyết** | R | P | Hồi 15% sát thương gây ra lên đối thủ (tối đa 30 HP/round). | Hồi máu |
| **Giáp Vĩnh Cửu** | C | P | +10 Giáp (hấp thụ trước HP), hồi lại 1 giáp/giây sau 7 giây không nhận bất kỳ nguồn sát thương nào. | Phòng thủ |
| **Bình Tiêm Khẩn Cấp** | R | A | Hồi 35 HP trong 2.5s, bị ngắt nếu trúng đạn, CD 25s. | Hồi máu |
| **Khiên Năng Lượng** | E | A | Khiên 120 HP chặn đạn địch trong 3.5s; bạn bắn xuyên qua bị -25% sát thương, CD 28s. | Phòng thủ |
| **Hơi Thở Thứ Hai** | H | P | Lần đầu nhận sát thương chí tử mỗi round: giữ 1 HP, bất tử 1.5s, +35% tốc chạy trong 2s, không thể cầm súng khi trong trạng thái này. | Phòng thủ |

### Hệ 5: Đạn Nguyên Tố (6 Thẻ — Tag: `Nguyên tố`)
*(Hiệu ứng chỉ kích hoạt khi đạn gây sát thương trực tiếp lên người chơi; không gây choáng cứng, không có AoE).*

| Tên thẻ | Bậc | Loại | Hiệu ứng | Tag |
| :--- | :--- | :--- | :--- | :--- |
| **Đạn Bỏng** | R | P | Gây bỏng **2 dmg/s trong 3s** (tổng 6 dmg, không cộng dồn) và **giảm 50% lượng máu hồi** từ thẻ của mục tiêu trong lúc bỏng và 5s sau khi bỏng. | Nguyên tố |
| **Đạn Băng** | R | P | Bắn trúng làm chậm **12% tốc chạy** và giảm **15% tốc độ nạp đạn** trong 1.5s *(ICD 3s)*. | Nguyên tố |
| **Đạn Độc** | R | P | Gây **2 dmg/s trong 3s**, cộng dồn tối đa **2 tầng** (4 dmg/s). Sát thương độc **xuyên qua Giáp** (trừ thẳng vào HP). | Nguyên tố |
| **Đạn Sét** | E | P | Viên thứ **5 trúng liên tiếp** lên mục tiêu gây thêm **6 sát thương** *(ICD 4s)* và làm nhiễu nhẹ HUD/tâm ngắm trong 0.8s. | Nguyên tố |
| **Đạn Trọng Lực** | E | A | Trong 2s, bắn trúng làm giảm **30% độ cao nhảy** và **15% tốc độ di chuyển** và khóa tạm thời *Lướt Ảnh / Nhảy Kép / Móc Kéo* trong 1.5s *(ICD 5s)*. | Nguyên tố |
| **Lăng Kính Nguyên Tố** | H | P | Trong băng đạn sẽ có ngẫu nhiên 5% băng đạn mà viên đạn trúng trực tiếp kích hoạt ngẫu nhiên 1 hiệu ứng cường hóa đơn mục tiêu: **Bỏng 8 dmg**, **Băng chậm 20%**, **Sét 8 dmg**, hoặc **Độc xuyên giáp 8 dmg**. | Nguyên tố |

### Hệ 6: Đánh đổi & Dị biệt (9 Thẻ — Tag: `Liều lĩnh` / `Phòng thủ`)
| Tên thẻ | Bậc | Loại | Hiệu ứng | Tag |
| :--- | :--- | :--- | :--- | :--- |
| **Dao Hai Lưỡi** | C | P | **+7% sát thương gây ra**, **+10% sát thương nhận vào**. | Liều lĩnh |
| **Liều Mạng** | R | P | Khi HP dưới 35%: **+12% tốc độ bắn (RPM)**, **+5% tốc độ di chuyển**. | Liều lĩnh |
| **Thủy Tinh** | E | P | HP tối đa **-25%**, sát thương gây ra **+15%**, không xuất hiện các chiêu giáp trong các lượt chọn bài sau. | Liều lĩnh |
| **Cuồng Huyết** | E | A | Sau khi kích hoạt, tụt dần **2 HP/giây** xuyên suốt round (dừng lại ở mốc **10 HP**, không tự gây chết). Đổi lại nhận **+3% sát thương,+5% tốc độ bắn, -5% độ giật súng, +8% tốc độ chạy và +10% tốc độ nạp đạn**. | Liều lĩnh |
| **Người Tí Hon** | H | P | Thu nhỏ kích thước nhân vật và hitbox **-20%** (hitbox khớp mô hình), +10% tốc chạy, HP tối đa -20%. | Liều lĩnh |
| **Người Khổng Lồ** | H | P | HP tối đa +35%, phóng to kích thước và hitbox **+15%** (hitbox khớp mô hình), -15% tốc chạy. | Phòng thủ |
| **Hoán Đổi Không Gian** | H | A | Ngắm đối thủ trong tầm nhìn, sau 0.8s đổi vị trí (1 lần/round, cả hai thấy cảnh báo). | Chiến thuật |
| **Cao Bồi** | H | P | Chỉ dùng súng lục: **+15% sát thương, +35% tốc độ ADS, +20% tốc độ di chuyển**, băng đạn vô hạn (không cần nạp). | Súng, Liều lĩnh |

### Hệ 7: Meta-Heroic (4 Thẻ — Tag: `Meta`)
| Tên thẻ | Bậc | Loại | Hiệu ứng | Tag |
| :--- | :--- | :--- | :--- | :--- |
| **Tráo Bài** | C | P | +1 Reroll (tối đa 3). | Meta |
| **Kẻ Báo Thù** | R | P | **+8% sát thương** khi gặp lại người từng hạ gục bạn. | Liều lĩnh |
| **Trấn Áp** | E | P | Lúc soi bài, khóa 1 thẻ Active của đối thủ trong 15s đầu round. | Chiến thuật |
| **Huyết Thệ** | H | P | Chỉ xuất hiện khi còn **$\ge 2$ mạng**. **Trừ ngay lập tức 1 mạng** để nhận buff vĩnh viễn suốt phần còn lại của trận: **mở và chọn thêm 1 lập tức 1 slot Passive, +5% HP** (từ 5 lên 6). | Meta, Liều lĩnh |
| **Kẻ lập dị** | H | P | -10% HP, Được chọn bất kì súng gì để đấu, chỉ có hiệu lực trong 1 round, có thể kích hoạt luôn hoặc kích hoạt ở 1 round tùy ý người chơi
---

## 5. Tag Synergy (Set Bonus)

Sở hữu từ **3 thẻ cùng Tag** sẽ tự động kích hoạt Set Bonus:

| Tag | Bonus khi có ≥3 thẻ |
| :--- | :--- |
| **Súng** | +6% tốc độ bắn. |
| **Cơ động** | Cooldown kỹ năng Active -10%. |
| **Chiến thuật** | Nhìn thấy thời gian hồi chiêu Active của đối thủ trong round. |
| **Phòng thủ** | Các hiệu ứng nguyên tố không còn tác dụng với bản thân |
| **Nguyên tố** | +0.8s thời gian hiệu ứng và giảm 20% ICD các thẻ nguyên tố. |
| **Liều lĩnh** | Khi HP dưới 50%: +6% sát thương, +8% tốc độ chạy, +10% tốc độ ngắm. |

| Tag | Bonus khi có tất cả các loại tag khác nhau được trang bị (6 loại tags) |
| **Well-prepared**| +2% cho tất cả các chỉ số có lợi (tốc độ chạy, tốc độ bắn, sát thương, tốc độ bật ngắm, tốc độ nạp đạn, dung lượng băng đạn, máu tối đa, giáp), -2% độ giật súng, hitbox, thời gian hồi chiêu
---

## 6. Thiết kế Đấu trường & Trải nghiệm Khán giả

* **6 Mini-Arena trên cùng 1 Map (Zero Loading):** Kích thước **40–50m mỗi cạnh** để phù hợp với đạn rơi và DMR/Sniper. Teleport các cặp đấu vào tọa độ spawn mỗi round.
* **Cấu trúc chuẩn:** Đối xứng gương, khoảng cách spawn tối thiểu 30m không có tầm nhìn thẳng lúc bắt đầu, tối thiểu 2 tầng độ cao và có điểm bám cho *Móc Kéo*.
* **3 phong cách luân phiên (2 sân/phong cách):** Cận chiến (phòng hẹp), Cân bằng (2 tầng, nhiều cover), và Thoáng (tầm nhìn xa). Không lặp lại cùng một sân 2 round liên tiếp.
* **Khán giả & Sự kiện Môi trường:** Người bị loại có thể rời tìm trận mới ngay hoặc ở lại xem và **vote 1 trong 3 sự kiện môi trường** cho round kế (sương mù nhẹ, trọng lực 70%, ánh sáng tối, Overtime sớm khiến bo bắt đầu thu ở giây 40).

---

## 7. Kiến trúc Kỹ thuật & Lộ trình Triển khai

### State Machine
`LOBBY -> LOADOUT -> DRAFT_0 -> [PREVIEW (10s, Random Class/cặp) -> COMBAT (75s) -> OVERTIME (30s) -> FINAL_COLLAPSE (15s) -> ROUND_END (3s) -> DRAFT (15s, Auto-random)] -> GAME_OVER`

### Kiến trúc Data-Driven & Event Hooks
* Toàn bộ 58 thẻ được định nghĩa bằng JSON/ScriptableObject (`id`, `tier`, `type`, `tags`, `modifiers`, `icd`, `hooks`).
* **Server-Authoritative:** Server kiểm soát rút thẻ, random hạng mục súng cho từng cặp, khóa súng (Weapon Lockout), tính cooldown/ICD, xử lý *Huyết Thệ / Cận Tử*, và thực thi các kỹ năng dịch chuyển.
* **Event Hooks:** `OnRoundStart`, `OnTick` *(Cuồng Huyết, Tái Sinh, Bỏng, Độc, Bo Tử Thần)*, `OnShoot`, `OnBulletPenetrate` *(Viên Đạn Lớn)*, `OnBulletHit` *(Nguyên tố, Đánh dấu)*, `OnTakeDamage`, `OnLethalDamage` *(Hơi Thở Thứ Hai)*, `OnReload`, `OnJump`, `OnActiveQ`, `OnActiveE`, `OnRoundWin`, `OnRoundLose`, `OnLastLife` *(Bốc Bài Cận Tử)*.

### Ngưỡng cảnh báo Telemetry khi Playtest
* Win rate của một thẻ nằm ngoài **45–55%** hoặc Pick rate **>60% / <10%**.
* Tỉ lệ round kéo đến Overtime ngoài khoảng **15–25%**.
* Tỉ lệ chết trong 5 giây đầu giao tranh **>20%**.
* Tỉ lệ thắng của người nhận Bye ở round kế **>58%**.

### Lộ trình 4 Bước
1. **Bước 1 (Vòng lặp lõi):** State machine (10s/75s/30s/15s Bo Tử Thần), tắt hồi máu tự nhiên, ghép cặp Swiss + Bye, hệ thống 5 mạng + Cận Tử, luật Random Class/cặp + Weapon Lockout và test bằng 12 bot.
2. **Bước 2 (Card Engine MVP):** Stat Pipeline có trần chỉ số Gunplay-First, hệ thống 8 slot, giao diện Soi bài/Draft (auto-random khi hết giờ) và 18 thẻ Passive cơ bản.
3. **Bước 3 (Kỹ năng đặc thù):** Tích hợp 2 ô Active (`Q`/`E`), nhóm Đạn Nguyên Tố (kèm ICD), các thẻ đặc biệt (*Viên Đạn Lớn*, *Cuồng Huyết*, *Huyết Thệ*, *Người Tí Hon/Khổng Lồ*), Set Bonus Tag ×3 và 6 mini-arena.
4. **Bước 4 (Playtest & Cân bằng):** Gắn bộ log Telemetry, tinh chỉnh chỉ số theo ngưỡng cảnh báo và mở khóa tính năng Khán giả vote Sự kiện Môi trường.