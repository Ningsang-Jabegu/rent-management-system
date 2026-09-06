# Changelog

All notable changes to the Jabegu Rent Portal project are documented in this file.

## [2.8.0] - 2026-09-05

### Lighthouse Optimization & Delivery-Layer Hardening

#### SEO Architecture
- Added `/robots.txt` endpoint configured with `User-agent: *\nDisallow: /` to prevent public search indexing of private tenancy accounts.
- Added `/llms.txt` following LLM discovery standards with H1 heading, summary blockquote, and markdown portal links.
- Added bilingual `<meta name="description">` to `index.html` in Nepali and English, paired with OpenGraph tags and `robots` `noindex, nofollow` directives.

#### Image Optimization & Core Web Vitals
- Converted `img/house-front.png` (2,020 KB) to WebP (`house-front.webp`, 101 KB; `house-front-mobile.webp`, 29 KB).
- Updated `.body-background` in `css/index.css` to use responsive CSS `image-set()` with media queries, delivering an 800px 29 KB asset to mobile viewports.
- Resized `img/logo.png` from 506x512 down to 237x240 (92 KB) and generated `img/logo.webp` (34 KB).
- Wrapped logos in `<picture>` elements with explicit `width` and `height` dimensions to prevent Cumulative Layout Shift (CLS).

#### Script & Style Delivery
- Code-split login engine into `js/login.js` and minified to `js/login.min.js` (18.2 KB), removing over 85% of unused JavaScript from `index.html`.
- Minified full portal dashboard bundle to `js/index.min.js` (113 KB) and retained official minified jQuery at `js/jquery/jquery.min.js` (85 KB).
- Configured automated build pipeline via `scripts/build.js` linked to `npm run build`.
- Converted Google Fonts loading to asynchronous non-render-blocking preload with print-media swap pattern on `index.html` and `rent-portal.html`.
- Added `defer` attributes to external Lucide and Chart.js scripts.

#### Security Headers & Best Practices
- Configured Content-Security-Policy (CSP), HSTS (`max-age=31536000; includeSubDomains; preload`), COOP (`same-origin`), and clickjacking mitigation (`X-Frame-Options: SAMEORIGIN` and CSP `frame-ancestors`).
- Configured MIME sniffing prevention (`X-Content-Type-Options: nosniff`) and `Referrer-Policy`.
- Configured headers across both Express (`server.js`) for containerized execution and `vercel.json` for CDN edge delivery.
- Added HTTP caching rules (`Cache-Control`) for static assets, scripts, and stylesheets.
