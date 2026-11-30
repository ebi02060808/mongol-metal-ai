# API компанийн эрхийн шалгалтын тестийн тохиолдлууд

## Зорилго ба хязгаар

Энэ баримт нь олон компанийн орчинд API route бүр хэрэглэгчийн нэвтрэлт, идэвхтэй company membership, capability, parent-record ownership болон компанийн тусгаарлалтыг хэрхэн шалгахыг тодорхойлно.

Эдгээр нь хэрэгжүүлэлтийн өмнөх тестийн шаардлага юм. Одоогоор production API, өгөгдөл, RLS, RPC, Storage болон Messenger webhook-д өөрчлөлт хийгээгүй. Mock тест амжилттай болох нь PostgreSQL RLS эсвэл бодит интеграцийн хамгаалалтыг батлахгүй.

## 1. Тестийн суурь өгөгдөл

Зөвхөн synthetic өгөгдөл ашиглана.

- Company A, Company B гэсэн хоёр тусдаа компани.
- A-д идэвхтэй owner/admin болон хэд хэдэн employee.
- B-д өөр owner/admin болон employee.
- A, B тус бүрт тусдаа захиалга, санхүүгийн бичилт, түүх, Messenger Page, зураг/PDF.
- Нэмэлтээр suspended membership, membership-гүй хэрэглэгч, нэг хэрэглэгч хоёр компанид гишүүн байх хувилбар.
- Хувийн бодит мэдээлэл, production UUID/token ашиглахгүй.

## 2. Бүх API-д үйлчлэх ерөнхий шалгалтууд

| ID | Нөхцөл | Хүлээгдэх үр дүн |
|---|---|---|
| AUTH-01 | Access token байхгүй | 401 |
| AUTH-02 | Хүчингүй/хугацаа дууссан token | 401 |
| AUTH-03 | Нэвтэрсэн боловч company membership байхгүй | 403 |
| AUTH-04 | Membership suspended/inactive | 403 |
| AUTH-05 | Хэрэглэгч олон компанийн гишүүн бөгөөд company сонголт өгөөгүй | Аюулгүйгээр татгалзах; дурын company сонгохгүй |
| AUTH-06 | Хэрэглэгч өөрийн идэвхтэй membership-гүй company_id илгээсэн | 403 |
| AUTH-07 | Body дахь actor/user ID-г өөр хэрэглэгчээр сольсон | Ignore хийх эсвэл 403; actor-ийг баталгаатай auth context-оос авна |
| AUTH-08 | Capability байхгүй | 403 |
| AUTH-09 | Capability байгаа ч parent record өөр компанийнх | 404 эсвэл 403; өгөгдөл задруулахгүй |
| AUTH-10 | Query параметрээр owner/company filter-ийг өөрчилсөн | Сервер trusted membership-ээр scope тогтооно |
| AUTH-11 | Company A-ийн хэрэглэгч Company B-ийн ID-г таамаглан унших/өөрчлөх | Өгөгдөл буцаахгүй, өөрчлөхгүй |
| AUTH-12 | Request давтан илгээгдсэн sensitive үйлдэл | Idempotency/давхар гүйлгээний хамгаалалттай байх |

## 3. Одоогийн API route тус бүрийн шалгалт

| Route | Зөвшөөрөх capability-ийн санал | Гол negative test |
|---|---|---|
| `api/manage-staff.js` | `staff.view`, `staff.manage` | Өөр компанийн ажилтан нэмэх, эрх өөрчлөх, жагсаалт унших боломжгүй |
| `api/receive-order-payment.js` | `payments.receive` | Өөр компанийн захиалгад төлбөр бүртгэхгүй; amount/order холбоосыг сервер шалгана |
| `api/update-work-progress.js` | `production.status.update` | Company B-ийн захиалгын үйлдвэрлэлийн төлөв өөрчлөхгүй |
| `api/update-order-status.js` | `orders.confirm`, `orders.close` зэрэг үйлдэл тус бүрийн эрх | Дарааллын зөвшөөрөлгүй шилжилт, өөр компанийн захиалга, буцаах хоригийг шалгана |
| `api/admin-monitor.js` | `monitor.view` | Өөр компанийн ажилтан/үйл ажиллагааны мэдээлэл буцаахгүй |
| `api/get-order-photo-statuses.js` | `orders.view` эсвэл зураг харах тусгай эрх | Өөр компанийн order ID-аар зурагны төлөв илрүүлэхгүй |
| `api/get-order-photos.js` | `orders.photos.view` | Өөр компанийн файл, signed URL олгохгүй |
| `api/send-quote-pdf.js` | `quotes.send` | Утасны дугаар эсвэл Messenger session-оор дангаар нь tenant сонгохгүй |
| `api/webhook.js` | Meta signature + Page mapping баталгаажуулалт | Signature буруу, Page mapping байхгүй/давхардсан үед өгөгдөл бичихгүй |

Capability нэрс нь төлөвлөлтийн санал бөгөөд хуучин permission flag-тай бүрэн баталгаажуулсны дараа эцэслэнэ.

## 4. Захиалга ба санхүүгийн parent-record шалгалт

- Бүх order lookup нь authenticated company scope дотор хийгдэнэ.
- Finance entry үүсгэхдээ захиалга тухайн company-д хамаарах эсэхийг сервер дахин уншиж баталгаажуулна.
- Client-ээс ирсэн `user_id`, `owner_user_id`, `company_id`, `role`, `is_admin`-ийг эрхийн эх сурвалж гэж үзэхгүй.
- Төлбөрийн дүн, төлбөрийн төрөл, order status, үлдэгдлийг серверийн баталгаатай өгөгдлөөр шалгана.
- Давхар submit болон retry үед төлбөр хоёр удаа бүртгэгдэхгүй байх ёстой.
- Order history-ийн company-г request body-оос бус parent order-ийн trusted DB мөрөөс тогтооно.

## 5. Messenger ба файлын шалгалт

- Webhook-ийн raw request body дээр Meta `X-Hub-Signature-256`-г app secret ашиглан шалгана.
- Ирсэн Page ID яг нэг идэвхтэй company/Page холбоостой байх ёстой.
- Page ID тодорхойгүй, идэвхгүй эсвэл олон company-д давхар холбогдсон бол event боловсруулахгүй.
- Page-specific access token-ийг тухайн Page-ийн компанийн тохиргооноос аюулгүй авч ашиглана; global first-admin fallback хийхгүй.
- Sender ID болон утасны дугаар нь дангаараа company routing-ийн түлхүүр биш.
- Photo/PDF авахын өмнө файл, захиалга, company гурвын холбоосыг шалгана.
- Signed URL зөвхөн шалгалт амжилттай бол богино хугацаатай үүснэ; bucket private хэвээр байна.

## 6. Бодит интеграцийн тестийн заавал шалгах давхаргууд

Mock тестээс гадна тусдаа орчинд дараахыг шалгана:

1. Supabase Auth JWT ба membership lookup.
2. PostgreSQL RLS: A хэрэглэгч B-ийн мөрийг SELECT/INSERT/UPDATE/DELETE хийж чадахгүй.
3. Service-role API: RLS-ийг тойрдог тул route бүр trusted membership/capability/parent ownership-ийг өөрөө шалгаж байгаа эсэх.
4. RPC болон trigger: actor identity, company scope, parent record холбоос зөв эсэх.
5. Storage RLS ба signed URL: өөр компанийн object авах боломжгүй эсэх.
6. Meta webhook: signature, Page mapping, Page token, duplicate event/idempotency.
7. Browser: client-д company_id өөрчлөх, API-г шууд дуудах, UI хамгаалалтыг алгасахад сервер татгалзаж байгаа эсэх.

## 7. Release gate

Дараах бүх нөхцөл биелтэл multi-company production release хийхгүй:

- [ ] Route бүрийн capability жагсаалт эцэслэн батлагдсан.
- [ ] AUTH-01–AUTH-12 тестүүд автоматаар ажилладаг болсон.
- [ ] Route бүрийн Company A → Company B cross-tenant negative test амжилттай.
- [ ] Service-role route-ууд trusted membership болон parent record-ийг шалгадаг.
- [ ] RLS, RPC, Storage, webhook интеграцийн тест бодит тусдаа орчинд амжилттай.
- [ ] Audit log-д actor, company, action, target, outcome бүртгэгддэг; нууц token болон хувийн мэдээлэл log-д орохгүй.
- [ ] Одоогийн Mongol Metal нэг компанийн захиалга, төлбөр, тайлангийн regression тестүүд амжилттай.
- [ ] Backup, rollback, incident response төлөвлөгөө батлагдсан.

## 8. Одоогийн статус

Энэ бол тестийн загвар баримт. Тестүүдийг бодит API эсвэл production database дээр ажиллуулсан гэж үзэхгүй. Дараагийн кодын өөрчлөлт нь тусдаа review, synthetic test, хэрэглэгчийн зөвшөөрөлтэй байна.
