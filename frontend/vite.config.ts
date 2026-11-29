import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { resolveBrandDefaults, resolveDocumentTitle, toEditable, type PlatformSettings } from './src/features/platform/settings.ts'

const root = fileURLToPath(new URL('.', import.meta.url))

/**
 * حزمة هوية وقت البناء (اختيارية): BRAND_PACK=<اسم> بيستخدم frontend/branding/<اسم>/:
 *  - ملفاتها بتتدمج فوق public/ (أيقونات PWA، manifest.json، الشعارات).
 *  - brand.json (اختياري) بيخلّي هوية الحزمة هي «الافتراضي» في البناء ده: قبل وصول الإعدادات
 *    من الخادم، وفي زر «رجّع الافتراضي»، وفي عنوان ووصف index.html الثابت (معاينات الروابط).
 * من غيرها البناء بيستخدم الهوية المحايدة. الهوية الفعلية دايماً بتتضبط من «إعدادات المنصة».
 */
const brandPack = (() => {
  const pack = process.env.BRAND_PACK?.trim()
  if (!pack) return null
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(pack)) throw new Error(`BRAND_PACK غير صالح: "${pack}" (حروف إنجليزية صغيرة وأرقام و- بس)`)
  if (!existsSync(`${root}branding/${pack}`)) throw new Error(`حزمة الهوية مش موجودة: frontend/branding/${pack}`)
  return pack
})()

/** ملفات الحزمة الداخلية (README / seed.sql / brand.json) — مش أصول عامة، ما تتنشرش مع الموقع */
const isPackInternalFile = (path: string) => /\.(md|sql)$/i.test(path) || basename(path) === 'brand.json'

function resolvePublicDir(): string {
  if (!brandPack) return 'public'
  const merged = `${root}node_modules/.brand-public/${brandPack}`
  rmSync(merged, { recursive: true, force: true })
  mkdirSync(merged, { recursive: true })
  cpSync(`${root}public`, merged, { recursive: true })
  cpSync(`${root}branding/${brandPack}`, merged, { recursive: true, filter: (path) => !isPackInternalFile(path) })
  return merged
}

interface BrandDefaults {
  settings: PlatformSettings
  themeColorDark: string | null
}

function loadBrandDefaults(): BrandDefaults | null {
  if (!brandPack) return null
  const file = `${root}branding/${brandPack}/brand.json`
  if (!existsSync(file)) return null
  const where = `frontend/branding/${brandPack}/brand.json`
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new Error(`${where}: JSON غير صالح — ${(error as Error).message}`)
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${where}: لازم يكون object`)
  const { settings: brandSettings, theme_color_dark: themeColorDark, ...rest } = raw as Record<string, unknown>
  const unknownKeys = Object.keys(rest)
  if (unknownKeys.length) throw new Error(`${where}: مفاتيح مش معروفة: ${unknownKeys.join(', ')}`)
  const { settings, invalid } = resolveBrandDefaults(brandSettings ?? {})
  if (invalid.length) throw new Error(`${where}: قيم مش صالحة في settings: ${invalid.join(', ')}`)
  if (themeColorDark !== undefined && (typeof themeColorDark !== 'string' || !/^#[0-9a-f]{6}$/i.test(themeColorDark))) {
    throw new Error(`${where}: theme_color_dark لازم يكون لون Hex زي #01031b`)
  }
  return { settings, themeColorDark: typeof themeColorDark === 'string' ? themeColorDark.toLowerCase() : null }
}

const brandDefaults = loadBrandDefaults()

const escapeHtml = (value: string) =>
  value.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c] ?? c)

/** يكتب عنوان ووصف ولون شريط الحزمة في index.html الثابت (اللي بتشوفه معاينات الروابط قبل تشغيل JS) */
function brandHtmlPlugin(brand: BrandDefaults): Plugin {
  return {
    name: 'brand-pack-html',
    transformIndexHtml(html) {
      const { settings } = brand
      const titleTag = /<title>[^<]*<\/title>/
      if (!titleTag.test(html)) throw new Error('brand-pack-html: مش لاقي <title> في index.html')
      const description = settings.tagline ? `${settings.platform_name} — ${settings.tagline}` : settings.platform_name
      let out = html.replace(
        titleTag,
        `<title>${escapeHtml(resolveDocumentTitle(settings))}</title>\n    <meta name="description" content="${escapeHtml(description)}" />`,
      )
      if (brand.themeColorDark) {
        out = out.replace(
          /(<meta name="theme-color" content=")[^"]*(" media="\(prefers-color-scheme: dark\)")/,
          `$1${brand.themeColorDark}$2`,
        )
      }
      // اسم الأيقونة على iOS بياخد هوية الحزمة بدل الاسم المحايد
      out = out.replace(
        /(<meta name="apple-mobile-web-app-title" content=")[^"]*(")/,
        `$1${escapeHtml(settings.platform_name)}$2`,
      )
      return out
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  publicDir: resolvePublicDir(),
  define: {
    // الحقول القابلة للتعديل بس (بعد التحقق) — settings.ts بيعيد دمجها فوق المحايدة بنفس القواعد
    __BRAND_DEFAULTS__: JSON.stringify(brandDefaults ? toEditable(brandDefaults.settings) : null),
  },
  plugins: [react(), tailwindcss(), ...(brandDefaults ? [brandHtmlPlugin(brandDefaults)] : []), VitePWA({
    strategies: 'injectManifest',
    srcDir: 'src',
    filename: 'sw.ts',
    registerType: 'autoUpdate',
    includeAssets: ['icons/*.png', '*.{png,svg,webp}', 'fonts/*.woff2'],
    manifest: false,
    injectManifest: {
      maximumFileSizeToCacheInBytes: 3000000,
      // مكتبات ثقيلة بتتحمّل عند الطلب بس (تصدير Excel/PDF ورسوم بيانية وقاموس الإنجليزي)
      // مش محتاجة تتخزّن مقدماً؛ استبعادها بيخلّي تثبيت الـ SW أسرع وأخف على الموبايل.
      globIgnores: ['**/assets/es-*.js', '**/assets/xlsx-*.js', '**/assets/BarChart-*.js', '**/assets/en-*.js', '**/assets/Chart-*.js'],
    },
    devOptions: {
      enabled: true,
      type: 'module',
    }
  })],
})
