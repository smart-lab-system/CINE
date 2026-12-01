/**
 * Sinh đề Word (.docx) + rubric Word «Theo tiêu chí chấm» từ 4 sample project.
 * Chạy: node -r ts-node/register -r tsconfig-paths/register scripts/generate-sample-project-exams.ts
 */
import * as fs from 'fs';
import * as path from 'path';
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { buildCourseExamDocx } from '../src/exam-bank/docx/build-course-exam-docx';
import { parseCourseExamDocx } from '../src/exam-bank/docx/parse-course-exam-docx';
import type { CourseExamLanguage, CourseExamType } from '../src/exam-bank/exam-bank.constants';

const OUT_DIR = path.resolve(__dirname, '../../../docs/exam-bank/sample-project-exams');

interface Criterion {
  description: string;
  maxPoints: number;
  /** Dòng chi tiết phụ (bullet) dưới tiêu chí - giống rubric.txt DSA. */
  details?: string[];
}

interface SampleExamBundle {
  fileStem: string;
  examType: CourseExamType;
  courseName: string;
  language: CourseExamLanguage;
  description: string;
  questionStatement: string;
  rubricTitle: string;
  criteria: Criterion[];
}

const bundles: SampleExamBundle[] = [
  {
    fileStem: 'HTCNW-static',
    examType: 'TK',
    courseName: 'Hệ Thống và Công nghệ Web',
    language: 'static',
    description: [
      'Thời gian làm bài: 90 phút.',
      'Hình thức: thực hành trên máy - nộp thư mục project web tĩnh.',
      'Cấu trúc nộp bắt buộc: html/, css/, js/, img/ (có thể thêm vendor Bootstrap/jQuery trong css/js).',
      'Được dùng Bootstrap 5 và jQuery. Không dùng React/Vue/Angular hay backend.',
      'Tham khảo hành vi mẫu: sample project/HTCNW (không copy nguyên văn nếu đề yêu cầu biến thể).',
    ].join('\n'),
    questionStatement: [
      'Xây dựng trang web bán hàng thời trang tĩnh «Shien.com» theo các phần sau.',
      '',
      'A. Bố cục trang chính (index)',
      '- Container rộng khoảng 75% màn hình, có border, căn giữa.',
      '- Header: ảnh banner (img-fluid) lấy từ thư mục img/.',
      '- Menu ngang: liên kết Trang chủ, Giới thiệu, Trang phục công sở, Phụ kiện, Bộ sưu tập; nút màu đỏ mở modal đặt hàng (data-bs-toggle/data-bs-target).',
      '- Khối «Danh sách đơn hàng»: hàng tiêu đề cột STT | Họ tên khách hàng | Điện thoại | Địa chỉ | Tên sản phẩm | Đơn giá | Số lượng | Thành tiền | Phương thức thanh toán; bên dưới sẵn một hàng khung trống để JS append.',
      '- Footer nền đỏ, chữ trắng, căn giữa: họ tên SV, MSSV, mã lớp (điền thông tin thí sinh).',
      '',
      'B. Modal «Thông tin đặt hàng»',
      '- Các ô: Họ và tên (#hoten), Điện thoại (#dt), Địa chỉ (#dc), Chọn sản phẩm (#sp), Đơn giá (#dg, disabled), Số lượng (#sl), Phương thức thanh toán (radio nhận hàng / online), Thành tiền (#tien, disabled).',
      '- Mỗi nhóm validate có span báo lỗi (errhoten, errdt, errdc, errsl).',
      '- Sản phẩm tối thiểu 3 mục với đơn giá khác nhau, ví dụ: Áo thun cây thông Noel = 5000; Đầm công sở A01 = 35000; Chân váy Coton = 45000. Mở modal mặc định đơn giá sản phẩm đầu.',
      '- Nút Close đóng modal; nút/link «Đặt mua» (#mua) xử lý bằng jQuery.',
      '',
      'C. Xử lý jQuery (file js riêng, $(document).ready)',
      '1) Khi modal shown: focus vào ô họ tên.',
      '2) blur #hoten: regex mỗi từ viết hoa chữ cái đầu (hỗ trợ tiếng Việt có dấu); hợp lệ → is-valid, xóa lỗi; sai → is-invalid + thông báo.',
      '3) blur #dt: số điện thoại 10 chữ số, đầu số 09 hoặc 03 hoặc 08.',
      '4) blur #dc: địa chỉ không rỗng, mỗi từ viết hoa chữ cái đầu (latin).',
      '5) change #sp: gán đúng đơn giá theo sản phẩm; tính lại thành tiền nếu số lượng hợp lệ.',
      '6) blur #sl: số lượng phải > 0; thành tiền = đơn giá × số lượng; sai thì hiện «Lỗi!!!» ở thành tiền.',
      '7) click #mua: nếu mọi ô lỗi đang trống (hợp lệ) thì append một row Bootstrap vào #table với đủ 9 cột (STT tăng dần) rồi ẩn modal; ngược lại alert «Nhập lỗi !!!».',
      '',
      'D. Yêu cầu kỹ thuật',
      '- Tách HTML / CSS / JS; không nhúng toàn bộ logic vào một file duy nhất (script khởi tạo modal Bootstrap ngắn trên HTML vẫn chấp nhận).',
      '- Trang mở được trực tiếp (file:// hoặc static server) không cần build.',
    ].join('\n'),
    rubricTitle: 'Rubric TK - Hệ Thống và Công nghệ Web (HTCNW)',
    criteria: [
      {
        maxPoints: 1,
        description: 'Cấu trúc thư mục html/css/js/img và trang index mở được; có Bootstrap + jQuery liên kết đúng',
        details: [
          'Đường dẫn tương đối giữa html ↔ css/js/img không gãy.',
          'Không phụ thuộc backend / bundler.',
        ],
      },
      {
        maxPoints: 1,
        description: 'Header banner + menu ngang + nút mở modal Bootstrap đúng data-bs-*',
        details: [
          'Banner img-fluid.',
          'Nút Launch/Đặt hàng gắn modalId.',
        ],
      },
      {
        maxPoints: 1,
        description: 'Bảng/danh sách đơn hàng đủ 9 cột tiêu đề và vùng #table để append',
      },
      {
        maxPoints: 1,
        description: 'Footer đủ họ tên, MSSV, mã lớp; trình bày rõ (nền/ chữ tương phản)',
      },
      {
        maxPoints: 1,
        description: 'Modal đủ trường: họ tên, ĐT, địa chỉ, select SP, đơn giá disabled, SL, radio thanh toán, thành tiền disabled + span lỗi',
      },
      {
        maxPoints: 1,
        description: 'Bảng giá ≥ 3 sản phẩm; đổi #sp cập nhật #dg đúng; mặc định giá SP đầu khi load',
      },
      {
        maxPoints: 1.5,
        description: 'Validate blur họ tên / điện thoại / địa chỉ / số lượng đúng quy tắc đề; bật tắt is-valid / is-invalid',
        details: [
          'Họ tên: mỗi từ viết hoa đầu, hỗ trợ Unicode tiếng Việt.',
          'Điện thoại: 10 số, đầu 09|03|08.',
          'Số lượng > 0.',
        ],
      },
      {
        maxPoints: 1,
        description: 'Thành tiền = đơn giá × số lượng khi SL hợp lệ; SL sai thì báo lỗi trên #tien / #errsl',
      },
      {
        maxPoints: 1.5,
        description: 'Nút Đặt mua: hợp lệ thì append đủ 9 cột + STT tăng + đóng modal; sai thì alert và không thêm dòng',
        details: [
          'Focus #hoten khi modal shown.',
          'Phương thức thanh toán lấy từ radio đang chọn.',
        ],
      },
    ],
  },
  {
    fileStem: 'PTGDUD-vite-react',
    examType: 'TK',
    courseName: 'Phát triển giao diện ứng dụng',
    language: 'vite-react',
    description: [
      'Thời gian làm bài: 90 phút.',
      'Hình thức: thực hành - nộp nguyên project Vite + React.',
      'Bắt buộc có: package.json, vite.config.*, index.html, src/ (App, main, components, pages, contexts, data).',
      'Stack: React 18+, React Router, Context API. Được dùng Bootstrap / React-Bootstrap.',
      'Lệnh kiểm tra: npm install && npm run build (build phải thành công).',
      'Tham khảo: sample project/PTGDUD.',
    ].join('\n'),
    questionStatement: [
      'Xây dựng SPA «Thư viện sách» với Vite + React theo các phần sau.',
      '',
      'A. Khung ứng dụng',
      '- BrowserRouter; layout d-flex column min-vh-100: Navbar trên, main container py-4 flex-grow-1, Footer dưới.',
      '- Routes: / (Home), /item/:id (chi tiết), /cart (giỏ), * và /not-found → NotFoundPage.',
      '- Bọc CartProvider ngoài Router để mọi trang dùng chung giỏ.',
      '',
      'B. Dữ liệu & trang chủ',
      '- src/data/items.js (hoặc tương đương): ≥ 6 sách, mỗi phần tử có id, title, author, price (number), image (path public/), description (đoạn văn).',
      '- HomePage: tiêu đề «Thư viện sách» + mô tả ngắn; lưới Card (Bootstrap row/col).',
      '- ItemCard: ảnh, title, author, giá format vi-VN + « đ»; nút «Xem chi tiết» (Link /item/:id); nút «Thêm vào giỏ» gọi addToCart và thông báo (alert hoặc toast đơn giản).',
      '',
      'C. Chi tiết & Not Found',
      '- ItemDetailPage: đọc id từ useParams; tìm item; nếu không có → điều hướng/hiện Not Found.',
      '- Hiển thị ảnh lớn, title, author, giá, description đầy đủ; nút thêm giỏ; link quay lại trang chủ.',
      '- NotFoundPage: thông báo rõ + link về Home.',
      '',
      'D. CartContext + localStorage',
      '- State cart khởi tạo từ localStorage key «cart» (JSON); mỗi lần cart đổi thì ghi lại localStorage.',
      '- addToCart(item): nếu đã có id thì quantity += 1, không thì thêm { ...item, quantity: 1 }.',
      '- updateQuantity(id, n): bỏ qua nếu n < 1; cập nhật quantity.',
      '- removeFromCart(id), clearCart().',
      '- getTotalItems() = tổng quantity; getTotalPrice() = tổng price × quantity.',
      '- Export hook useCart().',
      '',
      'E. Navbar & trang giỏ',
      '- Navbar: tên app, Link Trang chủ, Link Giỏ hàng kèm badge số lượng (getTotalItems).',
      '- CartPage khi giỏ rỗng: thông báo + nút về Home.',
      '- CartPage khi có hàng: bảng (ảnh nhỏ, title link về chi tiết, author, giá, input số lượng min=1, thành tiền dòng, nút Xóa có confirm); footer bảng hiện tổng getTotalPrice format vi-VN.',
      '- Nút «Tiếp tục mua sắm»; nút «Thanh toán»: confirm → clearCart → màn hình cảm ơn + link về Home.',
    ].join('\n'),
    rubricTitle: 'Rubric TK - Phát triển giao diện ứng dụng (PTGDUD)',
    criteria: [
      {
        maxPoints: 1,
        description: 'Project Vite + React build được; có Router và layout Navbar/main/Footer',
        details: ['npm run build thành công.', 'min-vh-100 / flex-grow hợp lý.'],
      },
      {
        maxPoints: 1,
        description: 'Khai báo đủ route /, /item/:id, /cart, Not Found (*)',
      },
      {
        maxPoints: 1,
        description: 'Data ≥ 6 sách đủ field; HomePage lưới Card hiển thị đúng',
        details: ['Giá format vi-VN.', 'Ảnh lấy từ public/images hoặc tương đương.'],
      },
      {
        maxPoints: 1,
        description: 'ItemCard: Link chi tiết + Thêm giỏ (addToCart + thông báo)',
      },
      {
        maxPoints: 1,
        description: 'ItemDetailPage đủ thông tin; id sai → Not Found; có thêm giỏ / về Home',
      },
      {
        maxPoints: 1.5,
        description: 'CartContext: add/update/remove/clear + totals đúng; đồng bộ localStorage',
        details: [
          'Trùng id thì tăng quantity.',
          'updateQuantity bỏ qua n < 1.',
          'Reload trang vẫn giữ giỏ.',
        ],
      },
      {
        maxPoints: 1,
        description: 'Navbar badge số lượng giỏ cập nhật theo Context',
      },
      {
        maxPoints: 1.5,
        description: 'CartPage: empty state, bảng chỉnh SL/xóa có confirm, tổng tiền, checkout confirm → cảm ơn + clearCart',
        details: [
          'Thành tiền từng dòng = price × quantity.',
          'Link title về /item/:id.',
        ],
      },
      {
        maxPoints: 1,
        description: 'Tổ chức thư mục components/pages/contexts/data rõ; không hardcode toàn bộ UI trong một file App',
      },
    ],
  },
  {
    fileStem: 'CNM-express',
    examType: 'TK',
    courseName: 'Công nghệ mới trong phát triển ứng dụng CNTT',
    language: 'express',
    description: [
      'Thời gian làm bài: 90 phút.',
      'Hình thức: thực hành - nộp project Express + EJS.',
      'Bắt buộc: app.js (hoặc index tương đương), package.json, views/, controller/, service/, config/.',
      'Lưu trữ: Amazon DynamoDB (bảng vé) + S3 (ảnh). Multer memoryStorage cho upload.',
      'Chạy: npm install && npm start (port 3000 hoặc cấu hình trong README ngắn).',
      'Cần AWS credentials trên máy chấm / playground. Tham khảo sample project/CNM.',
    ].join('\n'),
    questionStatement: [
      'Xây dựng hệ thống quản lý vé sự kiện (Ticket) trên Express + EJS + DynamoDB + S3.',
      '',
      'A. Mô hình dữ liệu (item / ticket)',
      '- ticketId (string, PK), eventName, holderName, category ∈ {Standard, VIP, VVIP}, quantity (1..10), pricePerTicket (> 0), eventDate (yyyy-mm-dd, không được trước hôm nay), status ∈ {Upcoming, Sold, Cancelled}, imageUrlNote (URL S3 hoặc rỗng), createdAt (ISO), totalPrice = quantity × pricePerTicket.',
      '- config: mảng ITEM_TYPES, ITEM_STATUSES, STATUS_QUERY_OPTIONS (All + status), STATUS_ROW_STYLES (màu theo status), formatCreatedAt hiển thị vi-VN.',
      '',
      'B. Trang chủ GET /',
      '- Form GET: nameQuery (ô text), statusQuery (select All/Upcoming/Sold/Cancelled), nút Find; nút Create → /form.',
      '- Bảng: ticketId, eventName, holderName, category, quantity, pricePerTicket, eventDate, status, imageUrlNote (ảnh hoặc link), createdAt, totalPrice, actions (Info / Edit / Delete).',
      '- Hàng tô style theo status (Upcoming / Sold / Cancelled khác nhau).',
      '- Delete: POST /items/delete/:ticketId rồi redirect /.',
      '',
      'C. Form tạo/sửa',
      '- GET /form (tạo), GET /form/:ticketId (sửa - load item; không thấy → 404 hoặc redirect).',
      '- POST multipart /items/upsert và /items/upsert/:ticketId; field file name=imageUrlNote, chỉ chấp nhận MIME image/* (sai → render lại form kèm error).',
      '- Validate server: eventName & holderName bắt buộc; pricePerTicket > 0; quantity ∈ (0, 10]; eventDate hợp lệ và ≥ hôm nay; lỗi → render form kèm message, giữ giá trị đã nhập.',
      '',
      'D. Service DynamoDB / S3',
      '- getAllItems(nameQuery, statusQuery): Scan + FilterExpression - nameQuery match contains eventName hoặc holderName; status ≠ All thì lọc status.',
      '- getItemById(ticketId), deleteItemById (xóa record + xóa object S3 nếu có ảnh).',
      '- upsertItem: tạo ticketId = Date.now() khi tạo mới; giữ createdAt khi sửa; nếu có file thì PutObject S3 rồi lưu URL; khi đổi ảnh thì xóa ảnh cũ trên S3.',
      '',
      'E. Chi tiết & cấu hình app',
      '- GET /info/:ticketId: trang info đủ field; không có → 404.',
      '- app: express.urlencoded, view engine ejs, multer memoryStorage + fileFilter ảnh, locals gắn ITEM_* và formatCreatedAt.',
      '- Tách controller / service / config; không để toàn bộ logic AWS trong app.js.',
    ].join('\n'),
    rubricTitle: 'Rubric TK - Công nghệ mới trong phát triển ứng dụng CNTT (CNM)',
    criteria: [
      {
        maxPoints: 1,
        description: 'Cấu trúc Express + EJS (app, views, controller, service, config); listen và render được',
      },
      {
        maxPoints: 1,
        description: 'Config đủ types/status/query options/row styles/formatCreatedAt; model field đúng đề',
      },
      {
        maxPoints: 1,
        description: 'Trang chủ: form tìm nameQuery + statusQuery, nút Create/Find, bảng đủ cột + actions',
      },
      {
        maxPoints: 1,
        description: 'Tô màu hàng theo status; Delete POST rồi redirect; Info/Edit điều hướng đúng',
      },
      {
        maxPoints: 1,
        description: 'Form create/edit multipart; load dữ liệu khi sửa; fileFilter chỉ image/*',
      },
      {
        maxPoints: 1.5,
        description: 'Validate server: tên bắt buộc, giá > 0, SL 1..10, ngày ≥ hôm nay; lỗi render lại form kèm message',
      },
      {
        maxPoints: 1.5,
        description: 'Service DynamoDB: scan lọc tên/status, get, upsert (giữ createdAt), delete',
        details: ['Tạo mới sinh ticketId.', 'Update merge field đúng.'],
      },
      {
        maxPoints: 1,
        description: 'S3: upload ảnh khi upsert; xóa ảnh cũ khi đổi/xóa item; lưu URL vào imageUrlNote',
      },
      {
        maxPoints: 1,
        description: 'Trang info/:ticketId; routes đầy đủ; tách lớp controller/service rõ',
      },
    ],
  },
  {
    fileStem: 'WWW-spring-boot',
    examType: 'TK',
    courseName: 'Lập trình WWW (Java)',
    language: 'spring-boot',
    description: [
      'Thời gian làm bài: 90 phút.',
      'Hình thức: thực hành - nộp project Spring Boot Maven.',
      'Bắt buộc: pom.xml, src/main/java, src/main/resources (application.properties, templates/, sql/).',
      'Stack: Spring Web, Spring Data JPA, Thymeleaf, MariaDB/MySQL.',
      'Chạy: ./mvnw spring-boot:run (hoặc IDE). DB theo application.properties của đề/mẫu.',
      'Tham khảo: sample project/WWW (package có thể theo MSSV_HoTen).',
    ].join('\n'),
    questionStatement: [
      'Xây dựng website mua sắm Spring Boot + Thymeleaf + JPA theo các phần sau.',
      '',
      'A. Thực thể JPA',
      '- Category: id, name; OneToMany Product.',
      '- Product: id, name, price (BigDecimal), inStock (boolean); ManyToOne Category; OneToMany Comment; OneToMany OrderLine.',
      '- Customer: id, name, customerSince (LocalDate).',
      '- Comment: id, text; ManyToOne Product.',
      '- Order: id, date (LocalDateTime hoặc LocalDate), ManyToOne Customer; OneToMany OrderLine.',
      '- OrderLine + OrderLineId (khóa phức hợp order_id + product_id): quantity, price; ManyToOne Order; ManyToOne Product.',
      '',
      'B. Tầng truy cập & dịch vụ',
      '- Repository Spring Data cho Category, Product, Comment, Customer, Order.',
      '- (Tuỳ chọn DAO/DAOImpl nếu theo mẫu lớp) nhưng Service ProductService / OrderService / CommentService phải có findAll, findById, save, delete/exists.',
      '',
      'C. ProductController (@RequestMapping("/product"))',
      '- GET /product: danh sách → product/list.',
      '- GET /product/{id}: chi tiết → product/productdetail (kèm comment nếu có).',
      '- GET /product/add + POST /product/add: thêm (trim name), flash success, redirect chi tiết.',
      '- GET /product/edit/{id} + POST /product/edit/{id}: sửa name/price/inStock; không thấy → redirect list.',
      '- POST /product/delete/{id}: xóa nếu tồn tại, flash success/error, redirect list.',
      '',
      'D. Order & Comment',
      '- OrderController /order: GET list toàn bộ đơn; GET /order/{id} chi tiết đơn kèm các dòng OrderLine (tên SP, SL, giá).',
      '- CommentController: form/sửa comment gắn product (GET edit + POST cập nhật text), redirect về chi tiết sản phẩm.',
      '',
      'E. Giao diện Thymeleaf & dữ liệu mẫu',
      '- layout.html dùng chung (nav: Home, Products, Orders); các trang list/detail/add/edit product; order/list, order/orderdetail; comment/edit.',
      '- Flash message success/error hiển thị trên trang.',
      '- data.sql (hoặc import): ≥ 3 category, ≥ 8 product (một số inStock=false), ≥ 3 customer, vài comment, ≥ 2 order kèm order_line.',
      '- Trang home đơn giản liên kết sang product/order.',
    ].join('\n'),
    rubricTitle: 'Rubric TK - Lập trình WWW (Java) (WWW)',
    criteria: [
      {
        maxPoints: 1,
        description: 'Project Spring Boot Maven chạy được; cấu hình JPA + Thymeleaf + DB đúng',
      },
      {
        maxPoints: 1.5,
        description: 'Entity Category, Product, Customer, Comment đúng quan hệ JPA và kiểu dữ liệu đề',
        details: ['Product.price BigDecimal.', 'inStock boolean.', 'ManyToOne/OneToMany map đúng.'],
      },
      {
        maxPoints: 1.5,
        description: 'Entity Order, OrderLine, OrderLineId (khóa phức hợp) đúng; cascade/quan hệ với Product/Customer',
      },
      {
        maxPoints: 1,
        description: 'Repository/Service đủ thao tác findAll, findById, save, delete/exists cho Product (và Order/Comment dùng trong controller)',
      },
      {
        maxPoints: 1.5,
        description: 'ProductController CRUD đủ list/detail/add/edit/delete + flash; view Thymeleaf tương ứng',
        details: ['POST delete.', 'edit kiểm tra null.', 'trim name khi save.'],
      },
      {
        maxPoints: 1,
        description: 'OrderController: danh sách đơn + chi tiết đơn hiển thị OrderLine đầy đủ',
      },
      {
        maxPoints: 1,
        description: 'CommentController: sửa/cập nhật comment gắn product và quay về chi tiết SP',
      },
      {
        maxPoints: 1,
        description: 'layout/nav chung; data.sql seed đủ category/product/customer/comment/order để demo',
        details: ['Có sản phẩm hết hàng (inStock=false).', 'Có ít nhất 2 đơn kèm dòng hàng.'],
      },
      {
        maxPoints: 0.5,
        description: 'Home/controller điều hướng cơ bản; code tách package controller/service/model/repository rõ',
      },
    ],
  },
];

function assertCriteriaSum10(bundle: SampleExamBundle) {
  const sum = bundle.criteria.reduce((s, c) => s + c.maxPoints, 0);
  const rounded = Math.round(sum * 100) / 100;
  if (Math.abs(rounded - 10) > 1e-6) {
    throw new Error(`${bundle.fileStem}: tổng tiêu chí = ${rounded}, cần 10`);
  }
}

async function buildQsSingleRubricDocx(input: {
  title: string;
  courseName: string;
  language: CourseExamLanguage;
  criteria: Criterion[];
}): Promise<Buffer> {
  const total = input.criteria.reduce((s, c) => s + c.maxPoints, 0);
  const children: Paragraph[] = [
    new Paragraph({ text: input.title, heading: HeadingLevel.HEADING_1 }),
    new Paragraph({
      children: [new TextRun({ text: `Môn: ${input.courseName}` })],
    }),
    new Paragraph({
      children: [new TextRun({ text: `Ngôn ngữ / project: ${input.language}` })],
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: 'Loại: Theo tiêu chí chấm (QS - một cách giải)',
        }),
      ],
    }),
    new Paragraph({
      children: [new TextRun({ text: `Tổng điểm: ${formatPoints(total)}` })],
    }),
    new Paragraph({ text: '' }),
    new Paragraph({
      children: [
        new TextRun({
          text: 'Hướng dẫn chấm: đạt tiêu chí thì cộng đủ điểm mục; đạt một phần thì cho điểm tỷ lệ; không đạt = 0. Không vượt trần từng mục. Tổng bài = tổng điểm các mục.',
        }),
      ],
    }),
    new Paragraph({ text: '' }),
    new Paragraph({
      children: [new TextRun({ text: 'Solution 1: Tiêu chí chấm', bold: true })],
    }),
  ];

  input.criteria.forEach((c, i) => {
    const marks = formatPoints(c.maxPoints);
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: `${i + 1}. ${c.description} [${marks} mark${c.maxPoints === 1 ? '' : 's'}]`,
            bold: true,
          }),
        ],
      }),
    );
    for (const d of c.details ?? []) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `   * ${d}` })],
        }),
      );
    }
  });

  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}

function formatPoints(n: number): string {
  const r = Math.round(n * 100) / 100;
  return Number.isInteger(r) ? String(r) : String(r);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  for (const bundle of bundles) {
    assertCriteriaSum10(bundle);

    const examBuf = await buildCourseExamDocx({
      examType: bundle.examType,
      courseName: bundle.courseName,
      language: bundle.language,
      description: bundle.description,
      questions: [{ points: 10, statement: bundle.questionStatement }],
    });
    const examPath = path.join(OUT_DIR, `de-thi-TK-${bundle.fileStem}.docx`);
    fs.writeFileSync(examPath, examBuf);

    const parsed = await parseCourseExamDocx(examBuf, bundle.courseName);
    if (parsed.questions.length !== 1 || parsed.totalPoints !== 10) {
      throw new Error(`${bundle.fileStem}: đề phải 1 câu 10 điểm`);
    }
    if (parsed.language !== bundle.language) {
      throw new Error(`${bundle.fileStem}: language mismatch`);
    }

    const rubricBuf = await buildQsSingleRubricDocx({
      title: bundle.rubricTitle,
      courseName: bundle.courseName,
      language: bundle.language,
      criteria: bundle.criteria,
    });
    const rubricPath = path.join(OUT_DIR, `rubric-TK-${bundle.fileStem}.docx`);
    fs.writeFileSync(rubricPath, rubricBuf);

    console.log(
      `OK  ${path.basename(examPath)} (${bundle.questionStatement.length} chars) + ${path.basename(rubricPath)} (${bundle.criteria.length} tiêu chí)`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
