import {
  Store,
  PanelTop,
  PanelBottom,
  FileText,
  Settings2,
  Sparkles,
  Truck,
  ShieldCheck,
  Percent,
  Package,
  type LucideIcon,
} from 'lucide-react'

/**
 * Human-facing presentation for settings. The API returns raw keys like
 * `show_footer_links`; an admin should never have to read those, so each known
 * key gets a Persian label and a plain explanation of what toggling it
 * actually does on the storefront.
 */
export interface SettingMeta {
  label: string
  help: string
  /** Rendered as a single-line text box unless stated otherwise. */
  kind?: 'text' | 'textarea' | 'boolean' | 'image' | 'link-columns'
  placeholder?: string
}

/** Costs are whole Toman; the field is plain text so the admin can paste. */
const SHIPPING_HELP =
  'به تومان و بدون جداکننده وارد کنید. اگر خالی یا نامعتبر باشد، مقدار پیش‌فرض اعمال می‌شود.'

const FEE_HELP = 'به تومان و بدون جداکننده وارد کنید. مبلغ نامعتبر پذیرفته نمی‌شود.'

export const SETTING_META: Record<string, SettingMeta> = {
  site_name: {
    label: 'نام فروشگاه',
    help: 'در سربرگ، پاورقی و پنل مدیریت نمایش داده می‌شود.',
    kind: 'text',
  },
  site_title: {
    label: 'عنوان مرورگر',
    help: 'عنوانی که در تب مرورگر و نتایج جستجو دیده می‌شود. اگر خالی باشد، نام فروشگاه استفاده می‌شود.',
    kind: 'text',
  },
  site_logo_url: {
    label: 'لوگوی فروشگاه',
    help: 'در سربرگ، پاورقی و پنل مدیریت کنار نام فروشگاه نمایش داده می‌شود. تصویر افقی با پس‌زمینه شفاف (PNG یا WebP) بهترین نتیجه را می‌دهد.',
    kind: 'image',
  },
  site_favicon_url: {
    label: 'نماد (Favicon) سایت',
    help: 'آیکن کوچکی که در تب مرورگر نمایش داده می‌شود. تصویر مربعی حداقل ۶۴×۶۴ پیکسل توصیه می‌شود.',
    kind: 'image',
  },
  site_description: {
    label: 'معرفی کوتاه فروشگاه',
    help: 'در توضیحات موتور جستجو و زیر عنوان صفحه اصلی دیده می‌شود.',
    kind: 'text',
  },
  currency: {
    label: 'واحد پول',
    help: 'کنار همه قیمت‌ها نمایش داده می‌شود، مثلاً «تومان».',
    kind: 'text',
  },
  show_search: {
    label: 'جستجو در سربرگ',
    help: 'کادر جستجو در بالای سایت نمایش داده شود.',
    kind: 'boolean',
  },
  show_cart: {
    label: 'سبد خرید در سربرگ',
    help: 'آیکن سبد خرید در بالای سایت نمایش داده شود.',
    kind: 'boolean',
  },
  show_user_menu: {
    label: 'منوی کاربری در سربرگ',
    help: 'دکمه ورود و منوی حساب کاربری در بالای سایت نمایش داده شود.',
    kind: 'boolean',
  },
  show_trust_badges: {
    label: 'نوار نمادهای اعتماد',
    help: 'نوار «ضمانت اصالت، ارسال سریع…» بالای پاورقی نمایش داده شود.',
    kind: 'boolean',
  },
  show_footer_links: {
    label: 'ستون‌های لینک در پاورقی',
    help: 'ستون‌های لینک تعریف‌شده در پایین سایت نمایش داده شود.',
    kind: 'boolean',
  },
  show_footer_contact: {
    label: 'اطلاعات تماس در پاورقی',
    help: 'تلفن، ایمیل و آدرس در پاورقی نمایش داده شود. اگر هر سه خالی باشند، چیزی نمایش داده نمی‌شود.',
    kind: 'boolean',
  },
  show_footer_social: {
    label: 'شبکه‌های اجتماعی در پاورقی',
    help: 'آیکن شبکه‌های اجتماعی که نشانی آن‌ها را وارد کرده‌اید نمایش داده شود.',
    kind: 'boolean',
  },
  footer_about: {
    label: 'متن معرفی در پاورقی',
    help: 'متن کوتاهی که زیر لوگو در پاورقی دیده می‌شود.',
    kind: 'textarea',
  },
  footer_link_columns: {
    label: 'ستون‌های لینک پاورقی',
    help: 'هر ستون یک عنوان و چند لینک دارد. نشانی داخلی با «/» شروع می‌شود، مثلاً /products.',
    kind: 'link-columns',
  },
  footer_phone: {
    label: 'تلفن تماس',
    help: 'در بخش تماس پاورقی نمایش داده می‌شود. خالی بگذارید تا حذف شود.',
    kind: 'text',
    placeholder: '021-12345678',
  },
  footer_email: {
    label: 'ایمیل پشتیبانی',
    help: 'در بخش تماس پاورقی نمایش داده می‌شود. خالی بگذارید تا حذف شود.',
    kind: 'text',
    placeholder: 'support@example.com',
  },
  footer_address: {
    label: 'آدرس',
    help: 'نشانی فروشگاه در بخش تماس پاورقی. خالی بگذارید تا حذف شود.',
    kind: 'textarea',
  },
  footer_instagram: {
    label: 'نشانی اینستاگرام',
    help: 'نشانی کامل صفحه. خالی بگذارید تا آیکن نمایش داده نشود.',
    kind: 'text',
    placeholder: 'https://instagram.com/...',
  },
  footer_telegram: {
    label: 'نشانی تلگرام',
    help: 'نشانی کامل کانال. خالی بگذارید تا آیکن نمایش داده نشود.',
    kind: 'text',
    placeholder: 'https://t.me/...',
  },
  footer_whatsapp: {
    label: 'نشانی واتس‌اپ',
    help: 'نشانی کامل تماس. خالی بگذارید تا آیکن نمایش داده نشود.',
    kind: 'text',
    placeholder: 'https://wa.me/...',
  },
  footer_copyright: {
    label: 'متن کپی‌رایت',
    help: 'خط پایانی پاورقی. اگر خالی باشد، «© 2026 رایان تمدن جهان گستر. تمامی حقوق محفوظ است.» نمایش داده می‌شود.',
    kind: 'text',
  },
  enamad_trust_seal: {
    label: 'نماد اعتماد الکترونیکی (اینماد)',
    help: 'کد نمادی که پنل اینماد در اختیارتان می‌گذارد را کامل در اینجا بچسبانید (یا فقط لینک آن را). نماد در پایین پاورقی نمایش داده می‌شود. خالی بگذارید تا نمایش داده نشود.',
    kind: 'textarea',
    placeholder: "<a referrerpolicy='origin' target='_blank' href='https://trustseal.enamad.ir/?id=...&Code=...'>...</a>",
  },
  show_about: {
    label: 'صفحه «درباره ما»',
    help: 'با خاموش کردن، لینک آن حذف و صفحه غیرقابل دسترس می‌شود.',
    kind: 'boolean',
  },
  show_contact: {
    label: 'صفحه «تماس با ما»',
    help: 'با خاموش کردن، لینک آن حذف و صفحه غیرقابل دسترس می‌شود.',
    kind: 'boolean',
  },
  show_rules: {
    label: 'صفحه «قوانین»',
    help: 'با خاموش کردن، لینک آن حذف و صفحه غیرقابل دسترس می‌شود.',
    kind: 'boolean',
  },

  shipping_cost_post: {
    label: 'هزینه ارسال با پست',
    help: SHIPPING_HELP,
    kind: 'text',
    placeholder: '۸۰۰۰۰',
  },
  shipping_cost_courier: {
    label: 'هزینه ارسال با پیک',
    help: SHIPPING_HELP,
    kind: 'text',
    placeholder: '۱۵۰۰۰۰',
  },

  packaging_fee_enabled: {
    label: 'دریافت هزینه بسته‌بندی',
    help: 'با روشن کردن، این مبلغ به هر سفارش اضافه و در صفحه پرداخت و صورتحساب نمایش داده می‌شود.',
    kind: 'boolean',
  },
  packaging_fee_label: {
    label: 'عنوان هزینه بسته‌بندی',
    help: 'همین عنوان به مشتری نمایش داده می‌شود. اگر خالی باشد، «هزینه بسته‌بندی» استفاده می‌شود.',
    kind: 'text',
  },
  packaging_fee_amount: {
    label: 'مبلغ هزینه بسته‌بندی',
    help: FEE_HELP,
    kind: 'text',
    placeholder: '۲۰۰۰۰',
  },
  collect_freight_fee_enabled: {
    label: 'دریافت هزینه پس‌کرایه',
    help: 'با روشن کردن، این مبلغ به هر سفارش اضافه و در صفحه پرداخت و صورتحساب نمایش داده می‌شود.',
    kind: 'boolean',
  },
  collect_freight_fee_label: {
    label: 'عنوان هزینه پس‌کرایه',
    help: 'همین عنوان به مشتری نمایش داده می‌شود. اگر خالی باشد، «هزینه پس‌کرایه» استفاده می‌شود.',
    kind: 'text',
  },
  collect_freight_fee_amount: {
    label: 'مبلغ هزینه پس‌کرایه',
    help: FEE_HELP,
    kind: 'text',
    placeholder: '۳۰۰۰۰',
  },

  vat_enabled: {
    label: 'افزودن مالیات به مبلغ پرداخت',
    help: 'با روشن کردن، مالیات فقط روی مبلغ کالاها محاسبه و به مبلغ قابل پرداخت مشتری اضافه می‌شود. به هزینه ارسال مالیات تعلق نمی‌گیرد.',
    kind: 'boolean',
  },
  vat_label: {
    label: 'نام مالیات',
    help: 'همین نام در صفحه پرداخت و صورتحساب سفارش به مشتری نمایش داده می‌شود. اگر خالی باشد، «مالیات بر ارزش افزوده» استفاده می‌شود.',
    kind: 'text',
  },
  vat_percent: {
    label: 'درصد مالیات',
    help: 'عددی بین ۰ تا ۱۰۰ با حداکثر دو رقم اعشار، مثلاً ۹٫۵. مشتری فقط نام و مبلغ مالیات را می‌بیند، نه درصد آن را.',
    kind: 'text',
  },

  default_guarantee: {
    label: 'گارانتی پیش‌فرض محصولات',
    help: 'برای هر محصولی که گارانتی خودش را ندارد، در صفحه محصول و ترب نمایش داده می‌شود. اگر خالی باشد، گارانتی نمایش داده نمی‌شود.',
    kind: 'text',
    placeholder: 'مثلاً: ضمانت اصالت و سلامت فیزیکی کالا',
  },
}

export interface GroupMeta {
  label: string
  description: string
  icon: LucideIcon
}

export const GROUP_META: Record<string, GroupMeta> = {
  branding: {
    label: 'هویت فروشگاه',
    description: 'نام، عنوان و لوگوی فروشگاه که در سراسر سایت و پنل مدیریت دیده می‌شود.',
    icon: Sparkles,
  },
  general: {
    label: 'اطلاعات فروشگاه',
    description: 'تنظیمات عمومی مانند واحد پول که در سراسر سایت استفاده می‌شود.',
    icon: Store,
  },
  header: {
    label: 'سربرگ سایت',
    description: 'چه چیزهایی در نوار بالای سایت به مشتری نمایش داده شود.',
    icon: PanelTop,
  },
  footer: {
    label: 'پاورقی سایت',
    description: 'بخش‌های پایین صفحه که برای همه صفحات نمایش داده می‌شود.',
    icon: PanelBottom,
  },
  static_pages: {
    label: 'صفحات اطلاع‌رسانی',
    description: 'صفحات ثابت مانند درباره ما و قوانین را روشن یا خاموش کنید.',
    icon: FileText,
  },
  shipping: {
    label: 'هزینه ارسال',
    description:
      'هزینه هر روش ارسال. تغییر این مبالغ بلافاصله در صفحه پرداخت دیده می‌شود و روی سفارش‌های جدید اعمال می‌گردد؛ سفارش‌های ثبت‌شده دست‌نخورده می‌مانند.',
    icon: Truck,
  },
  fees: {
    label: 'هزینه‌های جانبی سفارش',
    description:
      'هزینه بسته‌بندی و پس‌کرایه؛ هر کدام با عنوان و مبلغ دلخواه و قابل روشن و خاموش شدن. مبلغ ثابت به هر سفارش اضافه می‌شود و مشمول مالیات نیست. تغییرات فقط روی سفارش‌های جدید اعمال می‌شود.',
    icon: Package,
  },
  tax: {
    label: 'مالیات',
    description:
      'مالیاتی که به مبلغ پرداخت مشتری اضافه می‌شود. تغییرات روی سفارش‌های جدید اعمال می‌شود؛ سفارش‌های ثبت‌شده با همان مبلغ قبلی باقی می‌مانند.',
    icon: Percent,
  },
  products: {
    label: 'محصولات',
    description: 'تنظیماتی که برای همه محصولات اعمال می‌شود، مگر محصولی مقدار خودش را داشته باشد.',
    icon: ShieldCheck,
  },
}

export const FALLBACK_GROUP: GroupMeta = {
  label: 'سایر تنظیمات',
  description: 'تنظیماتی که هنوز دسته‌بندی نشده‌اند.',
  icon: Settings2,
}

/** Order groups deliberately rather than alphabetically by raw key. */
export const GROUP_ORDER = [
  'branding',
  'general',
  'shipping',
  'fees',
  'tax',
  'products',
  'header',
  'footer',
  'static_pages',
]

export function describeSetting(key: string, fallbackDescription?: string | null): SettingMeta {
  return (
    SETTING_META[key] ?? {
      label: key,
      help: fallbackDescription ?? 'این تنظیم توضیحی ندارد.',
    }
  )
}
