# BW MOTOR — ระบบจัดการหลังบ้านโชว์รูมและศูนย์บริการ (Internal Back-Office DMS & ERP)

ระบบเว็บแอปพลิเคชันจัดการโชว์รูมรถจักรยานยนต์ **Honda** และ **Yamaha** ครบวงจรสำหรับ **BW MOTOR** ครอบคลุมตั้งแต่รับซื้อรถมือ 2/สั่งซื้อรถใหม่ (ใบที่ 1), ตรวจรับเตรียมรถ/PDI/QC (ใบที่ 2), ขายสด-ผ่อนไฟแนนซ์ภายนอกพร้อมบวกชุดแต่งพ่วงยอดจัด-ยืนยันรับเงินและต้นทุนรายคัน (ใบที่ 3), ส่งมอบรถพร้อม 3 เงื่อนไขล็อก (ใบที่ 4), ขายหน้าร้าน POS, ศูนย์บริการซ่อม/แต่ง/เคลม, ระบบบัญชีภาษี VAT 7% / AR / AP / ใบสำคัญจ่าย และระบบพิมพ์เอกสาร A4 ทั้ง 7 แบบ (ไม่มีลายเซ็นบนจอ — ใช้ลายเซ็นจริงบนกระดาษ A4)

---

## 1. สถาปัตยกรรมระบบ (Tech Stack)
- **Backend:** Node.js + Express.js (Modular MVC: `models/`, `controllers/`, `routes/`, `middlewares/`, `services/`, `utils/`)
- **Database:** MongoDB Atlas + Mongoose (19 Collections พร้อม Atomic Counter รันเลขเอกสาร `PREFIX-YYMM-XXXX`)
- **Frontend:** HTML5 + Tailwind CSS + Vanilla JavaScript (ES Modules) + Lucide Icons + ฟอนต์ `Prompt` / `Sarabun` เสิร์ฟผ่าน Express Static ใน Repo เดียว รองรับค้นหา/กรองข้อมูลแบบเรียลไทม์ทันที (ไม่ต้องกดปุ่มค้นหา) และรองรับเครื่องอ่านบัตรประชาชนไทย (`smartcard-agent`)
- **Auth & RBAC:** JWT เก็บใน `HttpOnly Cookie` + `bcryptjs` + บังคับสิทธิ์ทั้งระดับ API Backend, ปรับสิทธิ์การเข้าถึงเมนูของแต่ละตำแหน่งได้ตลอดเวลาผ่านหน้า **จัดการสิทธิ์เมนู (`role_permissions`)** และซ่อนข้อมูลต้นทุน/กำไรอัตโนมัติสำหรับฝ่ายตรวจสอบรถ, ฝ่ายสต็อก และฝ่ายขาย
- **Image Storage:** `multer` (`memoryStorage` เท่านั้น ไม่เขียนไฟล์ลง Disk) + `googleapis` (OAuth2 Refresh Token) พร้อม Backend Proxy `GET /api/files/:fileId` และ **Graceful Fallback** เก็บใน MongoDB ชั่วคราวเมื่อยังไม่ได้ตั้งค่า Google Drive

---

## 2. บัญชีทดสอบทั้ง 6 ฝ่าย (หลังรัน `npm run seed`)
รหัสผ่านเริ่มต้นทุกบัญชีคือ **`123456`**

| Username | ฝ่าย (Role) | ขอบเขตสิทธิ์การใช้งาน |
|---|---|---|
| `admin_mgmt` | **ฝ่ายบริหาร (`MANAGEMENT`)** | เข้าถึงทุกโมดูล, ศูนย์อนุมัติ (Approval Center), Dashboard กำไร/ต้นทุน, ตั้งค่า Master Data และ Audit Log |
| `purchasing1` | **ฝ่ายจัดซื้อ (`PURCHASING`)** | จัดการคู่ค้า, สร้าง PO รถใหม่/อะไหล่, เปิดและเสนอราคาซื้อเข้าในใบที่ 1, เห็นต้นทุนซื้อ |
| `qc1` | **ฝ่ายตรวจสอบรถ (`INSPECTION`)** | ตรวจสภาพมือ 2 (ใบที่ 1), จัดการใบที่ 2 (PDI/เก็บงาน/QC ชุดแต่ง), QC งานศูนย์บริการ (**ไม่เห็นต้นทุนและกำไร**) |
| `stock1` | **ฝ่ายสต็อก (`INVENTORY`)** | จัดการคลังรถ VIN/เล่มเขียว, คลังอะไหล่ 3 คลัง (พร้อมขาย/เคลม/ชำรุด), รับ PO เข้า, เบิกอะไหล่เข้าใบที่ 2 และใบงาน, ขอปรับสต็อก (**ไม่เห็นต้นทุนและกำไร**) |
| `sales1` | **ฝ่ายขาย (`SALES`)** | จองรถ, คำนวณผ่อนไฟแนนซ์ภายนอกพร้อมบวกชุดแต่งพ่วงยอดจัด, ขายหน้าร้าน POS, เปิดใบงานซ่อม/แต่ง/เคลม, ออกใบส่งมอบใบที่ 4 (**ไม่เห็นต้นทุนและกำไร**) |
| `acc1` | **ฝ่ายบัญชี (`ACCOUNTING`)** | ตรวจยืนยันรับเงินใบที่ 3 (`PAYMENT_VERIFIED`), ออกใบกำกับภาษี VAT 7% / รถมือ 2, ออกใบสำคัญจ่าย PV, ติดตามลูกหนี้ไฟแนนซ์/เคลม/เจ้าหนี้, กระทบยอดรายวัน, ดูต้นทุนและกำไรรายคัน |

---

## 3. การติดตั้งและรันทดสอบบนเครื่อง (Local Setup)

### ขั้นตอนที่ 1: ติดตั้ง Dependencies
```bash
npm install
```

### ขั้นตอนที่ 2: ตั้งค่าไฟล์ `.env`
คัดลอกไฟล์ `.env.example` เป็น `.env` แล้วใส่ค่า `MONGODB_URI` และ `JWT_SECRET`:
```bash
cp .env.example .env
```

### ขั้นตอนที่ 3: ตั้งค่า MongoDB Atlas
1. เข้า [MongoDB Atlas](https://www.mongodb.com/atlas) สร้าง Free Cluster (M0)
2. ไปที่ **Database Access** → สร้างผู้ใช้ Database พร้อมรหัสผ่าน
3. ไปที่ **Network Access** → เพิ่ม IP ปัจจุบัน (หรือ `0.0.0.0/0` สำหรับ Deploy บน Render.com)
4. ไปที่ **Database → Connect → Drivers** → คัดลอก Connection String มาใส่ใน `MONGODB_URI` ในไฟล์ `.env` (ระบุชื่อ DB เช่น `/bw_motor_dms`)

### ขั้นตอนที่ 4: สร้างข้อมูลเริ่มต้น (Seed Data)
- **สำหรับใช้งานจริง (แนะนำ — ข้อมูลหลักและตั้งค่าตามจริงในประเทศไทย ไม่มีธุรกรรมจำลอง):**
```bash
npm run seed:master
```
- **สำหรับทดสอบระบบด้วยข้อมูลจำลองครบทุกโมดูล:**
```bash
npm run seed
```
*(ทั้งสองสคริปต์เป็นแบบ Idempotent รันซ้ำได้อย่างปลอดภัย ไม่สร้างข้อมูลซ้ำ)*

### ขั้นตอนที่ 5: เริ่มต้นเซิร์ฟเวอร์
```bash
npm run dev
# หรือโหมดปกติ
npm start
```
เปิดเบราว์เซอร์ไปที่ `http://localhost:3000`

---

## 4. การตั้งค่า Google Drive OAuth2 (สำหรับเก็บรูปภาพจริงบนคลาวด์)
> **หมายเหตุ:** หากยังไม่ได้ตั้งค่าส่วนนี้ ระบบจะทำงานในโหมดสำรอง (**MongoDB Fallback**) โดยอัตโนมัติ ไม่เกิด Server Crash และยังสามารถทดสอบอัปโหลด/ดูรูปได้ตามปกติ

1. เข้า [Google Cloud Console](https://console.cloud.google.com/) สร้างโปรเจกต์ใหม่และเปิดใช้งาน **Google Drive API**
2. ไปที่ **APIs & Services → OAuth consent screen** (เลือก External แล้วเพิ่มอีเมลบัญชี Google ที่ใช้เก็บไฟล์ใน Test Users)
3. ไปที่ **Credentials → Create Credentials → OAuth client ID** เลือกประเภท **Web application**
   - เพิ่ม Authorized redirect URI: `https://developers.google.com/oauthplayground`
   - จดค่า `Client ID` และ `Client Secret`
4. เข้า [OAuth 2.0 Playground](https://developers.google.com/oauthplayground):
   - กดรูปเฟืองมุมขวาบน → ติ๊ก **Use your own OAuth credentials** → ใส่ `Client ID` และ `Client Secret`
   - ช่องซ้ายมือเลือก Scope: `https://www.googleapis.com/auth/drive.file` แล้วกด **Authorize APIs**
   - ล็อกอินบัญชี Google ที่ต้องการเก็บไฟล์ → กด **Exchange authorization code for tokens** → คัดลอก `Refresh token`
5. นำค่าทั้ง 3 ใส่ใน `.env` หรือ Environment Variables บน Render (รองรับทั้งชื่อ `GOOGLE_CLIENT_*` และ `GOOGLE_DRIVE_CLIENT_*`):
   - `GOOGLE_CLIENT_ID`
   - `GOOGLE_CLIENT_SECRET`
   - `GOOGLE_REFRESH_TOKEN`
   - `GOOGLE_DRIVE_ROOT_FOLDER_NAME=BW_MOTOR`

ระบบจะสร้างโครงสร้างโฟลเดอร์ภาษาไทยตรงตามช่องอัปโหลดให้อัตโนมัติ เช่น:
- `BW_MOTOR/คลังรถ/{VIN}/รูปถ่ายรถ`
- `BW_MOTOR/ใบที่ 1 ประเมินรับซื้อมือ 2/{DocNo}/รูปถ่ายสภาพรถรอบคัน-จุดตำหนิ`
- `BW_MOTOR/ใบที่ 2 เตรียมรถและQC/{DocNo}/รูปก่อนเตรียมรถ` และ `รูปหลังเตรียมรถ-QC`
- `BW_MOTOR/ใบที่ 4 ส่งมอบรถ/{DocNo}/รูปถ่ายส่งมอบรถกับลูกค้า`
- `BW_MOTOR/ใบงานศูนย์บริการ/{JobNo}/รูปก่อนซ่อม-แต่ง` และ `รูปหลังซ่อม-QC`
- `BW_MOTOR/การเงินและบัญชี/{DocNo}/สลิปรับเงิน` และ `สลิปหลักฐานชำระเงิน`

---

## 5. การ Deploy ขึ้น Render.com (Single Repo)
1. Push โค้ดขึ้น GitHub Repository
2. เข้า [Render.com](https://render.com/) → กด **New + → Web Service** → เชื่อมต่อ Repository
3. ตั้งค่าการ Build & Run:
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
4. เพิ่ม **Environment Variables** ในแท็บ Environment:
   - `NODE_ENV` = `production`
   - `MONGODB_URI` = *(Connection String จาก MongoDB Atlas)*
   - `JWT_SECRET` = *(คีย์สุ่มความยาวอย่างน้อย 64 ตัวอักษร)*
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` *(ถ้าใช้งาน Google Drive)*
5. กด **Deploy Web Service** — หลัง Deploy สำเร็จ สามารถรัน `npm run seed:master` (สำหรับข้อมูลจริง) หรือ `npm run seed` (สำหรับข้อมูลทดสอบ) ผ่าน Render Shell หรือรันจากเครื่อง Local ที่ชี้ `MONGODB_URI` เดียวกันได้ทันที

---

## 6. Hard Workflow Locks ที่ระบบบังคับใช้จริงที่ Backend
1. **Auto Unit Costing:** ทุกครั้งที่ฝ่ายสต็อกเบิกอะไหล่/ชุดแต่งเข้าใบที่ 2 หรือฝ่ายบัญชี/บริหารบันทึกค่าแรงซ่อม ระบบจะคำนวณต้นทุนรวมรายคัน (`vehicles.costSummary`) และอัปเดตกำไรในใบที่ 3 อัตโนมัติทันที
2. **ห้ามขายรถที่ยังไม่ผ่าน QC:** เปลี่ยนรถเป็น `READY_FOR_SALE` ได้เฉพาะเมื่อใบที่ 1 อนุมัติแล้วและใบที่ 2 ผ่าน `QC_PASSED` เท่านั้น
3. **ห้ามปล่อยรถ/ออกใบส่งมอบ (ใบที่ 4) ข้ามขั้นตอน:** API `POST /api/deliveries` จะปฏิเสธทันที (HTTP 400 พร้อมระบุเงื่อนไขที่ขาด) หากไม่ครบทั้ง 3 ข้อ:
   - ไฟแนนซ์อนุมัติ (`APPROVED`) หรือเป็นเคสเงินสด (และส่วนลดพิเศษได้รับอนุมัติแล้ว)
   - รถผ่าน `QC_PASSED` ในใบที่ 2 (รวมใบติดตั้งชุดแต่ง `ACCESSORY_INSTALL` หากมีชุดแต่งพ่วง)
   - ใบที่ 3 ได้รับการยืนยันรับเงินครบ (`PAYMENT_VERIFIED`) จากฝ่ายบัญชีแล้ว
4. **หลังยืนยันใบส่งมอบ (ใบที่ 4):** เปลี่ยนสถานะรถเป็น `DELIVERED`, ตัดสต็อกชุดแต่งพ่วงถาวร (`SALES_BUNDLE_OUT`) และสร้างลูกหนี้ไฟแนนซ์ (`AR_FINANCE`) ในระบบบัญชีอัตโนมัติ
5. **ห้ามลบเอกสารทางการเงิน:** บล็อกการลบเอกสารใน `accounting_docs` (HTTP 405) ทำได้เฉพาะการ `VOID` พร้อมระบุเหตุผลและบันทึก `audit_logs` เท่านั้น
