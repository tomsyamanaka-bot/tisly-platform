/* TiSLY Multi PWA — Phase28 現場PWA爆速化
 * 図面エディタ / 音声ナビ含む
 * フィールドオペ用アセットを優先キャッシュ */
/* AI解析1500px送信ルール強制適用 */
/* オフライン完全対応 + 音声入力 v1 */
/* ネオン・ダークUI v1 */
// v2606 は段階ビームのキャッシュ。画面統一は v2607。
// PDF共有から blob: の本文を外すのは v2608。
// 板橋 GPIO44 ミリ波カードは v2609。
// 滞留秒の保存と反応表示は v2610。
// GPIO44 の生値と模擬発報は v2611。
// 請求の振込先は画面の中だけ。v2612。
// 振込先の枠を白地と紺で残す。v2613。
// 社内の顧客ログイン再発行は v2615。
// 一覧をモーダルへ畳んだのは v2616。
// 見積の社内原価モニター。帳票には出さない。v2632。
// 画面の死活は11分未満を正常にする。v2631。
// OTA は選択中の1物件だけ。一括スイッチは外した。v2623。
// 社内の Shelly カードは全物件で1枚開く。v2622。
// 社内の Shelly 再起動判定は v2621。
// チャタリング段階の画面は v2639。
const SW_VERSION = "tisly-pwa-v2641-hub-login";
/* tisly-pwa-v2640-nvr-ftp */
/* tisly-pwa-v2639-chatter-stage */
/* tisly-pwa-v2637-line-quote-labor */
/* tisly-pwa-v2636-survey-abbr */
/* tisly-pwa-v2633-home-itabashi */
/* tisly-pwa-v2632-cost-margin */
/* tisly-pwa-v2623-ota-single-site */
/* tisly-pwa-v2622-shelly-every-site */
/* tisly-pwa-v2620-chatter-protect */
/* tisly-pwa-v2617-shelly-site-split */
/* tisly-pwa-v2616-customer-login-modal */
/* tisly-pwa-v2615-customer-handover */
/* tisly-pwa-v2614-lan-flap */
/* tisly-pwa-v2613-invoice-bank */
/* tisly-pwa-v2605-site-lifecycle */
/* tisly-pwa-v2604-site-signals */
/* tisly-pwa-v2603-astro-recovery */
/* tisly-pwa-v2602-staff-notify-shadow */
/* tisly-pwa-v2597-keeprising-day-relay */
/* tisly-pwa-v2596-keeprising-duration */
/* tisly-pwa-v2595-keeprising-customer-status */
/* tisly-pwa-v2594-customer-single-site */
/* tisly-pwa-v2593-keeprising */
/* tisly-pwa-v2592-lidar-heatmap */
/* tisly-pwa-v2590-matrix-lidar */
/* tisly-pwa-v2588-customer-site-fixed */
/* tisly-pwa-v2587-staff-security-ui */
/* tisly-pwa-v2586-staff-security-ui */
/* tisly-pwa-v2585-hub-push-staff-only */
/* tisly-pwa-v2584-hub-push-bar */
/* tisly-pwa-v2583-ryugasaki-failsafe */
/* tisly-pwa-v2576-staff-notify-mute */
/* tisly-pwa-v2575-staff-notify-sync */
/* tisly-pwa-v2573-operator-summary */
/* tisly-pwa-v2567-toyoshima-blink-mode */
/* tisly-pwa-v2566-review-sandbox */
/* tisly-pwa-v2565-customer-login-guard */
/* tisly-pwa-v2564-customer-alert-tab */
/* 旧世代名は activate で破棄する
 * tisly-pwa-v2563-board-temp-toms
 * tisly-pwa-v2556-security-ui-icons
 * tisly-pwa-v2555-toyoshima-do-bind
 * tisly-pwa-v2554-toyoshima-maint-std
 * tisly-pwa-v2552-toyoshima-instant-relay
 * tisly-pwa-v2550-toyoshima-relay-kick
 * tisly-pwa-v2549-customer-auth-detail
 * tisly-pwa-v2548-toyoshima-2step-flash
 * tisly-pwa-v2547-tester-login-force-restart
 * tisly-pwa-v2546-itabashi-site-online
 * tisly-pwa-v2545-security-no-3d-map
 * tisly-pwa-v2544-itabashi-di-trigger-lights
 * tisly-pwa-v2543-itabashi-light-bypass
 * tisly-pwa-v2542-security-history-modal
 * tisly-pwa-v2541-tester-login-hardpass
 * tisly-pwa-v2540-tester-login-passthrough
 * tisly-pwa-v2539-tester-login-fix
 * tisly-pwa-v2538-tester-demo-webview
 * tisly-pwa-v2537-gv-scheme-direct
 * tisly-pwa-v2531-customer-tabs
 * tisly-pwa-v2530-customer-fw-ssot
 * tisly-pwa-v2529-ota-site-bind
 * tisly-pwa-v2527-leakage-current-1ma
 * tisly-pwa-v2526-hw-kitting-surge
 * tisly-pwa-v2525-rp-rgb-kitting
 * tisly-pwa-v2522-status-ssot
 * tisly-pwa-v2520-tenant-skeleton-hb
 * tisly-pwa-v2516-comm-health-ssot
 * tisly-pwa-v2515-customer-daily-mount
 * tisly-pwa-v2512-multi-angle-sketch
 * tisly-pwa-v2511-text-to-3d-prompt
 * tisly-pwa-v2510-home-intercom-link
 * tisly-pwa-v2509-smart-intercom
 * tisly-pwa-v2507-pmv-header-fix
 * tisly-pwa-v2506-pmv-back-nav
 * tisly-pwa-v2505-dim-number-badges
 * tisly-pwa-v2504-print-sketch-lib-cam
 * tisly-pwa-v2503-print-generator-card
 * tisly-pwa-v2502-field-hub-cards-restore
 * tisly-pwa-v2501-field-hub-clean
 * tisly-pwa-v2500-dashboard-compact-3d
 * tisly-pwa-v2498-iso3d-pinch-zoom
 * tisly-pwa-v2493-home-security-split
 * tisly-pwa-shell-v2489-outer-100v-light-label
 * tisly-pwa-priority-v2489-outer-100v-light-label
 * tisly-pwa-fieldops-v2489-outer-100v-light-label */
const OFFLINE_CACHE = "tisly-pwa-shell-v2588-customer-site-fixed";
const PRIORITY_CACHE = "tisly-pwa-priority-v2588-customer-site-fixed";
const FIELD_OPS_CACHE = "tisly-pwa-fieldops-v2635-cost-unset-match";
const STAFF_FOCUS_CACHE = "tisly-staff-notify-focus";
/* お客様ゾーンの互換トークン
 * customer-cache-v1.js / route-health.js が
 * SW 側に存在するか診断するため保持 */
const CUSTOMER_SW_TOKEN = "v2407-phase28";
const ICON_V = "?v=2004";

/** 図面エディタ v1 — ES module 群 */
const DRAWING_EDITOR_URLS = [
  "/js/features/drawing/drawing-editor-v1.js",
  "/js/features/drawing/drawing-editor-canvas-v1.js",
  "/js/features/drawing/drawing-symbol-palette-v1.js",
  "/js/features/drawing/drawing-field-innovations-v1.js",
  "/js/features/drawing/survey-sketch-auto-draw-v1.js",
  "/js/features/drawing/survey-ai-wall-svg-v1.js",
  "/js/features/drawing/survey-eraser-hit-v1.js",
  "/css/features/drawing/drawing-editor-v1.css",
];

/** 音声ナビ v1 — 静的アセット */
const VOICE_NAV_URLS = [
  "/voice-nav-v1.html",
  "/js/features/voice-nav/voice-nav-v1.js",
  "/js/features/voice-nav/voice-nav-ui-v1.js",
  "/js/features/voice-nav/voice-nav-state-v1.js",
  "/js/features/voice-nav/voice-nav-sequence-v1.js",
  "/js/features/voice-nav/voice-nav-speech-v1.js",
  "/js/features/voice-nav/voice-nav-offline-v1.js",
  "/css/features/voice-nav/voice-nav-v1.css",
];

/** 現場ナビ・オフライン連携 */
const FIELD_OPS_SUPPORT_URLS = [
  "/js/offline-resilience-v1.js",
  "/js/tisly-offline-core-v1.js",
  "/js/tisly-online-indicator-v1.js",
  "/js/tisly-voice-input-v1.js",
  "/js/tisly-neon-dark-v1.js",
  "/css/tisly-online-indicator-v1.css",
  "/css/tisly-voice-input-v1.css",
  "/css/tisly-neon-dark-v1.css",
  "/js/tisly-navigation-stack-v1.js",
  "/js/tisly-navigation-stack-shared-v1.js",
  "/js/tisly-return-nav-v1.js",
  "/js/survey-pdf-actions-v1.js",
  "/js/pdf-share-v1.js",
  "/master-v1.html",
  "/js/master-v1.js",
  "/knowledge-quick-v1.html",
  "/js/knowledge-quick-v1.js",
  "/knowledge-register-v1.html",
  "/js/knowledge-register-v1.js",
  "/price-cost-master-v1.html",
  "/js/features/price-cost-master/price-cost-master-v1.js",
  "/css/features/price-cost-master/price-cost-master-v1.css",
];

const SHELL_URLS = [
  "/customer-portal.html",
  "/js/customer-portal.js",
  "/css/customer-portal.css",
  "/customer/new",
  "/customer-new.html",
  "/onboarding/new",
  "/onboarding-new.html",
  "/js/onboarding-wizard.js",
  "/site/new",
  "/site-new.html",
  "/device/provision",
  "/device-provision.html",
  "/deployment/checklist",
  "/deployment-checklist.html",
  "/customer-deploy.html",
  "/js/customer-wizard.js",
  "/js/site-wizard.js",
  "/js/device-provision.js",
  "/js/deployment-checklist.js",
  "/js/customer-deploy.js",
  "/sales",
  "/sales.html",
  "/sales/checklist",
  "/sales-checklist.html",
  "/sales/floor-preview",
  "/sales-floor-preview.html",
  "/devices",
  "/devices.html",
  "/tv/TOMS001",
  "/tv-dashboard.html",
  "/tv-preview.html",
  "/js/sales-demo.js",
  "/js/sales-checklist.js",
  "/js/sales-realtime.js",
  "/js/sales-i18n.js",
  "/js/sales-floor-preview.js",
  "/js/devices.js",
  "/js/tv-dashboard.js",
  "/js/i18n/sales-en.json",
  "/css/tv-dashboard.css",
  "/app-hub.html",
  "/project-dashboard.html",
  "/business-kpi.html",
  "/customer-master.html",
  "/installer-mode.html",
  "/installer-home.html",
  "/install-guide.html",
  "/offline-fallback.html",
  "/survey.html",
  "/maintenance.html",
  "/pro-remote.html",
  "/customer-overview.html",
  "/css/installer-mode.css",
  "/css/installer-home.css",
  "/css/install-guide.css",
  "/css/survey.css",
  "/css/maintenance.css",
  "/css/app-hub.css",
  "/css/tisly-friendly-ui.css",
  "/css/tisly-practical-nav.css",
  "/css/tisly-pwa-shell.css",
  "/css/tisly-neon-dark-v1.css",
  "/survey-v1.html",
  "/estimate-v1.html",
  "/survey-drawing-v1.html",
  "/document-viewer-v1.html",
  "/documents-v1.html",
  "/project-mgmt-detail-v1.html",
  "/project-dashboard-v1.html",
  "/js/document-viewer-v1.js",
  "/css/document-viewer-v1.css",
  "/js/tisly-sw-refresh-v1.js",
  "/js/survey-v1.js",
  "/js/survey-abbreviation-client-v1.js",
  "/js/survey-pdf-actions-v1.js",
  "/js/survey-drawing-v1.js",
  "/js/estimate-v1.js",
  "/css/survey-drawing-v1.css",
  "/route-health.html",
  "/js/route-health.js",
  "/customer-v1.html",
  "/customer-home-v1.html",
  "/customer-project-v1.html",
  "/customer-document-v1.html",
  "/customer-monitoring-v1.html",
  "/js/customer-v1.js",
  "/js/tisly-release-version-v1.js",
  "/js/customer-push-subscribe-v1.js",
  "/js/customer-tester-push-v1.js",
  "/js/customer-tenant-session-v1.js",
  "/js/customer-home-v1.js",
  "/js/customer-project-v1.js",
  "/js/customer-document-v1.js",
  "/js/customer-monitoring-v1.js",
  "/js/customer-nav-v1.js",
  "/js/customer-shared-v1.js",
  "/js/customer-cache-v1.js",
  "/css/customer-v1.css",
  "/manifest-customer-v1.webmanifest",
  "/js/tisly-practical-nav.js?v=practical-nav-v2",
  "/js/customer-auth.js",
  "/js/tisly-fetch-v1.js",
  "/schedule-v1.html",
  "/projects-v1.html",
  "/field-check-v1.html",
  "/field-checklist-v1.html",
  "/purchase-v1.html",
  "/js/schedule-v1.js",
  "/js/projects-v1.js",
  "/js/field-check-v1.js",
  "/js/field-checklist-v1.js",
  "/js/purchase-v1.js",
  "/js/field-checklist-ui.js?v=fc-ui-v3",
  "/js/field-checklist-defaults-v1.js",
  "/js/survey-drawing-local-v1.js",
  "/css/field-ops-mobile.css",
  "/manifest-survey-v1.webmanifest",
  "/manifest-estimate-v1.webmanifest",
  "/css/pro-remote-pwa.css",
  "/js/installer-mode.js",
  "/js/installer-home.js",
  "/js/installer-pwa.js",
  "/js/installer-i18n.js",
  "/js/tisly-pwa-shell.js",
  "/js/app-hub.js",
  "/app-push.html",
  "/app-notifications.html",
  "/js/app-push.js",
  "/js/app-notifications.js",
  "/js/push.js",
  "/remote-test",
  "/remote-test/app.js",
  "/remote-test/manifest.webmanifest",
  "/remote-test/service-worker.js",
  "/remote-v1",
  "/js/remote-v1.js",
  "/css/remote-v1.css",
  // TiSLY Eco-Water（追記）
  "/eco-water-v1",
  "/eco-water-v1.html",
  "/app/eco-water",
  "/customer/eco-water",
  "/js/features/eco-water/eco-water-v1.js",
  "/js/features/eco-water/eco-water-sim-v1.js",
  "/js/features/eco-water/eco-water-chart-v1.js",
  "/js/features/eco-water/eco-water-sites-v1.js",
  "/js/features/eco-water/eco-water-history-v1.js",
  "/js/features/eco-water/eco-water-live-v1.js",
  "/css/features/eco-water/eco-water-v1.css",
  "/gas-monitor-v1",
  "/gas-monitor-v1.html",
  "/gas-monitor-customer-v1.html",
  "/app/gas-monitor",
  "/customer/gas-monitor",
  "/js/features/gas-monitor/gas-monitor-customer-v1.js",
  "/js/features/gas-monitor/gas-monitor-operator-v1.js",
  "/js/features/gas-monitor/gas-monitor-accordion-state-v1.js",
  "/css/features/gas-monitor/gas-monitor-v1.css",
  // RP2350 QR登録・16ポート現場設定（追記）
  "/device-binding-v1",
  "/device-binding-v1.html",
  "/app/device-binding",
  "/js/device-binding-v1.js",
  "/css/device-binding-v1.css",
  // 電気デマンド＆セキュリティ（追記）
  "/demand-security-v1",
  "/demand-security-v1.html",
  "/demand-security-customer-v1.html",
  "/app/demand-security",
  "/customer/demand-security",
  "/js/features/demand-security/demand-security-customer-v1.js",
  "/js/features/demand-security/demand-security-operator-v1.js",
  "/css/features/demand-security/demand-security-v1.css",
  // TiSLY HOME 住設・ホームIoT統合（追記）
  "/home-v1",
  "/home-v1.html",
  "/home-customer-v1.html",
  "/app/home",
  "/customer/home",
  "/js/features/home/home-shared-v1.js",
  "/js/features/home/home-operator-v1.js",
  "/js/features/home/home-intercom-link-v1.js",
  "/js/features/home/home-customer-v1.js",
  "/js/features/home/home-quick-switch-v1.js",
  "/js/features/home/home-tiles-v1.js",
  "/css/features/home/home-v1.css",
  "/css/features/home/home-quick-switch-v1.css",
  "/css/features/home/home-tiles-v1.css",
  // ホームセキュリティ フロア俯瞰（追記）
  "/security-v1",
  "/security-v1.html",
  "/security-customer-v1.html",
  "/app/security",
  "/app/security-v1",
  "/customer/security",
  "/js/features/security/security-floor-light-v1.js",
  "/js/features/security/security-floor-map-v1.js",
  "/js/features/security/security-floor-orbit-v1.js",
  "/js/features/security/security-floor-fallback-v1.js",
  "/js/features/security/security-floor-iso3d-v1.js",
  "/js/features/security/security-floor-remote-config-v1.js",
  "/js/features/security/astro-schedule-ui-v1.js",
  "/js/features/security/site-signal-board-v1.js",
  "/js/features/security/security-floor-push-v1.js",
  "/js/features/security/nvr-snapshot-card-v1.js",
  "/css/features/security/nvr-snapshot-card-v1.css",
  "/js/features/security/security-floor-manual-light-v1.js",
  "/js/features/security/security-floor-intercom-v1.js",
  "/js/features/security/security-floor-operator-v1.js",
  "/js/features/security/tenant-setting-summary-v1.js",
  "/css/features/security/tenant-setting-summary-v1.css",
  "/js/features/security/security-floor-customer-v1.js",
  "/js/features/security/toyoshima-security-dashboard-v1.js",
  "/js/features/security/open-guard-viewer-v1.js",
  "/js/features/security/use-toyoshima-status-v1.js",
  "/css/features/security/security-floor-v1.css",
  "/css/features/security/toyoshima-security-v1.css",
  "/css/features/security/washmate-customer-settings-v1.css",
  "/js/features/security/washmate-customer-settings-v1.js",
  "/css/features/security/keeprising-customer-settings-v1.css",
  "/js/features/security/keeprising-customer-settings-v1.js",
  // 3D Floorplan Builder（追記）
  "/builder",
  "/floorplan-builder",
  "/floorplan-builder-v1",
  "/app/builder",
  "/app/floorplan-builder",
  "/tisly_3d_floorplan_builder.html",
  "/js/features/floorplan-builder/floorplan-builder-v1.js",
  "/js/features/floorplan-builder/floorplan-security-bridge-v1.js",
  "/css/features/floorplan-builder/floorplan-builder-v1.css",
  "/images/floorplan/handplan-demo.png",
  // 3Dプリンター作成ジェネレーター（追記）
  "/3d-generator",
  "/3d-generator-v1",
  "/print-generator",
  "/app/3d-generator",
  "/js/features/print-generator/print-generator-v1.js",
  "/css/features/print-generator/print-generator-v1.css",
  // 3Dプリント ビューワー（戻るナビ追記）
  "/print-model-viewer",
  "/print-model-viewer-v1",
  "/print-model-viewer-v1/index.html",
  "/print-model-viewer-v1/js/print-model-viewer-v1.js",
  "/print-model-viewer-v1/css/print-model-viewer-v1.css",
  "/customer-view-v1",
  "/customer-view-v1.html",
  "/app/customer-view",
  "/js/features/home/customer-view-v1.js",
  "/css/features/home/customer-view-v1.css",
  "/knowledge-v1",
  "/js/knowledge-v1.js",
  "/css/knowledge-v1.css",
  "/knowledge-register-v1",
  "/js/knowledge-register-v1.js",
  "/js/project-dashboard.js",
  "/js/business-kpi.js",
  "/js/customer-master.js",
  "/js/survey.js",
  "/js/maintenance.js",
  "/js/pro-remote-pwa.js",
  "/js/pro-remote-floor-map.js",
  "/css/pro-remote-floor-map.css",
  "/js/api.js",
  `/icons/icon-64.png${ICON_V}`,
  `/icons/icon-128.png${ICON_V}`,
  `/icons/icon-180.png${ICON_V}`,
  `/icons/icon-192.png${ICON_V}`,
  `/icons/icon-256.png${ICON_V}`,
  `/icons/icon-384.png${ICON_V}`,
  `/icons/icon-512.png${ICON_V}`,
  `/apple-touch-icon.png`,
  "/manifest-installer.webmanifest",
  "/manifest-survey.webmanifest",
  "/manifest-maintenance.webmanifest",
  "/manifest-pro-remote.webmanifest",
  "/manifest-customer.webmanifest",
  ...DRAWING_EDITOR_URLS,
  ...VOICE_NAV_URLS,
  ...FIELD_OPS_SUPPORT_URLS,
];

const PRIORITY_URLS = ["/app-hub.html", "/offline-fallback.html"];

/** install — 3系統キャッシュを同時プリロード */
self.addEventListener("install", (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(PRIORITY_CACHE).then((c) => c.addAll(PRIORITY_URLS).catch(() => {})),
      caches.open(FIELD_OPS_CACHE).then((c) =>
        c.addAll([...DRAWING_EDITOR_URLS, ...VOICE_NAV_URLS, ...FIELD_OPS_SUPPORT_URLS]).catch(() => {})
      ),
      caches.open(OFFLINE_CACHE).then((cache) => cache.addAll(SHELL_URLS).catch(() => {})),
    ])
  );
  self.skipWaiting();
});

/** activate — 旧世代キャッシュを一括削除 */
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter(
            (k) =>
              k !== OFFLINE_CACHE &&
              k !== PRIORITY_CACHE &&
              k !== FIELD_OPS_CACHE &&
              k !== STAFF_FOCUS_CACHE
          )
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

/** クライアントからの即時有効化要求 */
self.addEventListener("message", (event) => {
  if (event?.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function isShellPath(pathname) {
  return SHELL_URLS.some(
    (p) => pathname === p || pathname.endsWith(p.replace(/^\//, ""))
  );
}

/** お客様ゾーン — 常にネットワーク優先 */
function isCustomerFreshAsset(pathname) {
  return (
    pathname === "/customer" ||
    pathname.startsWith("/customer/") ||
    pathname === "/gas-monitor-v1" ||
    pathname === "/gas-monitor-v1.html" ||
    pathname === "/app/gas-monitor" ||
    pathname.startsWith("/js/features/gas-monitor/") ||
    pathname === "/css/features/gas-monitor/gas-monitor-v1.css" ||
    pathname === "/home-v1" ||
    pathname === "/home-v1.html" ||
    pathname === "/app/home" ||
    pathname.startsWith("/js/features/home/") ||
    pathname.startsWith("/css/features/home/") ||
    pathname === "/security-v1" ||
    pathname === "/security-v1.html" ||
    pathname === "/security-customer-v1.html" ||
    pathname === "/app/security" ||
    pathname === "/app/security-v1" ||
    pathname.startsWith("/js/features/security/") ||
    pathname === "/js/tisly-auth-realm-v1.js" ||
    pathname === "/app" ||
    pathname === "/app/" ||
    pathname === "/app-hub.html" ||
    pathname === "/js/app-hub.js" ||
    pathname === "/css/app-hub.css" ||
    pathname.startsWith("/css/features/security/") ||
    pathname.startsWith("/js/customer-") ||
    pathname === "/css/customer-v1.css" ||
    pathname === "/manifest-customer-v1.webmanifest" ||
    pathname === "/js/pdf-share-v1.js" ||
    pathname === "/js/document-viewer-v1.js" ||
    pathname === "/document-viewer-v1.html"
  );
}

/** 現場PWA — キャッシュ優先 + 裏で更新
 * 図面 / 音声ナビ / 日程 / 見積 等 */
function isFieldOpsFastAsset(pathname) {
  if (pathname.startsWith("/api/")) return false;
  const prefixes = [
    "/survey-v1",
    "/survey-drawing-v1",
    "/estimate-v1",
    "/schedule-v1",
    "/projects-v1",
    "/field-check",
    "/field-checklist",
    "/purchase-v1",
    "/voice-nav-v1",
    "/document-viewer",
    "/document-center",
    "/documents-v1",
    "/project-dashboard-v1",
    "/project-mgmt-detail-v1",
    "/master-v1",
    "/price-cost-master",
    "/js/survey-",
    "/js/estimate-",
    "/js/schedule-",
    "/js/projects-",
    "/js/field-",
    "/js/purchase-",
    "/js/features/drawing/",
    "/js/features/voice-nav/",
    "/js/offline-resilience",
    "/js/tisly-offline-core",
    "/js/tisly-online-indicator",
    "/js/tisly-voice-input",
    "/js/tisly-navigation",
    "/js/tisly-return-nav",
    "/js/master-v1",
    "/js/features/price-cost-master/",
    "/css/features/price-cost-master/",
    "/js/knowledge-",
    "/knowledge-",
    "/css/survey-",
    "/css/features/drawing/",
    "/css/features/voice-nav/",
    "/css/field-ops",
    "/css/document-viewer",
    "/css/tisly-online-indicator",
    "/css/tisly-voice-input",
  ];
  return prefixes.some((p) => pathname === p || pathname.startsWith(p));
}

/** アイコン類 — 長期キャッシュファースト */
function isStaticIconAsset(pathname) {
  return (
    pathname.startsWith("/icons/") ||
    pathname === "/apple-touch-icon.png" ||
    pathname.endsWith(".webmanifest")
  );
}

/** stale-while-revalidate — 即返却 + 裏更新 */
async function cacheFirstStaleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const networkRefresh = fetch(request)
    .then((res) => {
      if (res.ok) cache.put(request, res.clone());
      return res;
    })
    .catch(() => null);

  if (cached) {
    networkRefresh.catch(() => {});
    return cached;
  }

  const fetched = await networkRefresh;
  if (fetched) return fetched;

  const shell =
    (await caches.match("/offline-fallback.html")) ||
    (await caches.match("/installer-mode.html"));
  return shell || new Response("Offline", { status: 503 });
}

/** 更新を即時反映したいスクリプト・CSS・社内の警備画面 */
function shouldBypassHttpCache(pathname) {
  return (
    pathname.startsWith("/js/features/gas-monitor/") ||
    pathname.startsWith("/js/features/home/") ||
    pathname.startsWith("/js/features/security/") ||
    pathname === "/js/tisly-auth-realm-v1.js" ||
    pathname === "/js/app-hub.js" ||
    pathname === "/css/app-hub.css" ||
    pathname === "/app" ||
    pathname === "/app/" ||
    pathname === "/app-hub.html" ||
    pathname === "/security-v1" ||
    pathname === "/security-v1.html" ||
    pathname === "/app/security" ||
    pathname === "/app/security-v1" ||
    pathname.startsWith("/js/customer-") ||
    pathname === "/css/features/gas-monitor/gas-monitor-v1.css" ||
    pathname.startsWith("/css/features/home/") ||
    pathname.startsWith("/css/features/security/") ||
    pathname === "/css/customer-v1.css" ||
    pathname.startsWith("/js/features/price-cost-master/") ||
    pathname.startsWith("/css/features/price-cost-master/") ||
    pathname === "/js/features/floorplan-builder/floorplan-security-bridge-v1.js" ||
    pathname === "/js/pdf-share-v1.js" ||
    pathname === "/js/document-viewer-v1.js" ||
    pathname === "/estimate-v1" ||
    pathname === "/estimate-v1.html" ||
    pathname === "/js/estimate-v1.js" ||
    pathname === "/js/estimate-cost-margin-v1.js" ||
    pathname === "/js/estimate-line-quote-v1.js" ||
    pathname === "/js/projects-v1.js" ||
    pathname === "/js/project-mgmt-detail-v1.js" ||
    pathname === "/js/survey-pdf-actions-v1.js" ||
    pathname === "/survey-v1" ||
    pathname === "/survey-v1.html" ||
    pathname === "/js/survey-v1.js" ||
    pathname === "/js/survey-abbreviation-client-v1.js"
  );
}

/** ブラウザHTTPキャッシュを使わず取り直す */
async function fetchFresh(request, pathname) {
  if (!shouldBypassHttpCache(pathname)) return fetch(request);
  try {
    return await fetch(request, { cache: "reload" });
  } catch {
    // reload 非対応環境は通常取得へ
    return fetch(request);
  }
}

/** ネットワーク優先 — 成功時のみキャッシュ更新 */
async function networkFirstWithCache(request) {
  try {
    const res = await fetchFresh(
      request,
      new URL(request.url).pathname
    );
    if (res.ok && isShellPath(new URL(request.url).pathname)) {
      const clone = res.clone();
      caches.open(OFFLINE_CACHE).then((c) => c.put(request, clone));
    }
    return res;
  } catch {
    return (await caches.match(request)) || new Response("Offline", { status: 503 });
  }
}

self.addEventListener("fetch", (event) => {
  // blob/dataはSWで触れず
  // ブラウザ側に完全委譲する
  if (
    event.request.url.startsWith("blob:") ||
    event.request.url.startsWith("data:")
  ) {
    return;
  }

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (event.request.method !== "GET") return;

  if (isCustomerFreshAsset(url.pathname)) {
    event.respondWith(networkFirstWithCache(event.request));
    return;
  }

  if (isFieldOpsFastAsset(url.pathname)) {
    event.respondWith(cacheFirstStaleWhileRevalidate(event.request, FIELD_OPS_CACHE));
    return;
  }

  if (isStaticIconAsset(url.pathname)) {
    event.respondWith(cacheFirstStaleWhileRevalidate(event.request, OFFLINE_CACHE));
    return;
  }

  const isHubOrProject =
    url.pathname.startsWith("/app") ||
    url.pathname.startsWith("/project/") ||
    url.pathname === "/business/kpi";

  event.respondWith(
    (isHubOrProject ? caches.match(event.request, { cacheName: PRIORITY_CACHE }) : null)
      .then((priority) => priority || caches.match(event.request))
      .then((cached) => {
        if (cached) return cached;
        return fetch(event.request)
          .then((res) => {
            if (res.ok && isShellPath(url.pathname)) {
              const clone = res.clone();
              caches.open(OFFLINE_CACHE).then((c) => c.put(event.request, clone));
            }
            return res;
          })
          .catch(async () => {
            const fb =
              (await caches.match("/offline-fallback.html")) ||
              (await caches.match("/installer-mode.html"));
            return fb || new Response("Offline", { status: 503 });
          });
      })
  );
});

self.addEventListener("sync", (event) => {
  if (
    event.tag === "tisly-installer-sync" ||
    event.tag === "tisly-offline-core-sync"
  ) {
    event.waitUntil(notifyClientsFlush());
  }
});

async function notifyClientsFlush() {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage({ type: "FLUSH_OFFLINE_QUEUE", version: SW_VERSION });
  }
}

const STAFF_FOCUS_GROUPS = [
  [
    "HOME-JP-TOYOSHIMA",
    "SEC-JP-TOYOSHIMA-001",
    "SEC-JP-TOSHIMA-001",
    "TOYOSHIMA001",
    "TOSHIMA001",
  ],
  ["HOME-JP-ITABASHI-LIVE", "SEC-JP-ITABASHI-LIVE"],
  ["HOME-JP-TSUKUBA-001", "SEC-JP-TSUKUBA-001"],
  [
    "HOME-JP-KEEPRISING",
    "SEC-JP-KEEPRISING-001",
    "KEEPRISING001",
    "RISING001",
  ],
];

function expandStaffFocusId(id) {
  const set = new Set([id]);
  for (const group of STAFF_FOCUS_GROUPS) {
    if (group.indexOf(id) !== -1) {
      group.forEach((item) => set.add(item));
    }
  }
  return set;
}

async function writeStaffNotifyFocus(data) {
  const cache = await caches.open(STAFF_FOCUS_CACHE);
  await cache.put(
    "/__tisly/staff-notify-focus",
    new Response(JSON.stringify(data), {
      headers: { "Content-Type": "application/json" },
    })
  );
}

async function readStaffNotifyFocus() {
  try {
    const cache = await caches.open(STAFF_FOCUS_CACHE);
    const hit = await cache.match("/__tisly/staff-notify-focus");
    if (!hit) return { enabled: false, siteIds: [] };
    const data = await hit.json();
    return {
      enabled: Boolean(data.enabled),
      siteIds: Array.isArray(data.siteIds) ? data.siteIds : [],
    };
  } catch {
    return { enabled: false, siteIds: [] };
  }
}

function keepRisingCustomerAlert(data) {
  const payload = (data && data.data) || {};
  const audience = String(
    (data && data.audience) || payload.audience || ""
  );
  if (audience !== "customer") return false;
  const blob = [
    payload.siteId,
    payload.propertyId,
    payload.homeSiteId,
    payload.securitySiteId,
    payload.customerCode,
    data && data.deviceId,
    data && data.url,
  ]
    .join(" ")
    .toUpperCase();
  return blob.indexOf("KEEPRISING") !== -1 || blob.indexOf("RISING001") !== -1;
}

function staffFocusBlocksNotification(focus, data) {
  if (!focus || !focus.enabled) return false;
  const ids = (focus.siteIds || [])
    .map((id) => String(id || "").trim())
    .filter(Boolean);
  if (!ids.length) return false;
  const payload = (data && data.data) || {};
  const site = String(
    payload.siteId ||
      payload.propertyId ||
      payload.homeSiteId ||
      payload.securitySiteId ||
      payload.customerCode ||
      (data && data.deviceId) ||
      ""
  ).trim();
  if (!site) return false;
  const target = expandStaffFocusId(site);
  return !ids.some((id) => target.has(id) || expandStaffFocusId(id).has(site));
}

self.addEventListener("message", (event) => {
  if (event.data?.type === "STAFF_NOTIFY_FOCUS") {
    event.waitUntil?.(
      writeStaffNotifyFocus({
        enabled: Boolean(event.data.enabled),
        siteIds: Array.isArray(event.data.siteIds) ? event.data.siteIds : [],
      })
    );
    return;
  }
  if (event.data?.type === "REGISTER_SYNC") {
    if ("sync" in self.registration) {
      self.registration.sync.register("tisly-installer-sync").catch(() => {});
    }
    event.ports?.[0]?.postMessage?.({
      ok: true,
      version: SW_VERSION,
      customerToken: CUSTOMER_SW_TOKEN,
    });
  }
  if (event.data?.type === "QUEUE_UPDATED") {
    event.waitUntil?.(notifyClientsFlush());
  }
});

self.addEventListener("push", (event) => {
  let data = { title: "TiSLY", body: "", url: "/app/notifications" };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    data.body = event.data?.text() ?? "";
  }
  const icon = data.icon || `/icons/icon-192.png${ICON_V}`;
  const badge = data.badge || data.icon || `/icons/icon-192.png${ICON_V}`;
  const severity = data.data?.severity || data.severity;
  event.waitUntil(
    Promise.resolve().then(() =>
      self.registration.showNotification(data.title, {
        body: data.body,
        icon,
        badge,
        image: data.image || undefined,
        requireInteraction:
          severity === "critical" || severity === "alarm",
        data: {
          url: data.url,
          severity,
          image: data.image || "",
        },
      })
    )
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url ?? "/app/notifications";
  event.waitUntil(clients.openWindow(url));
});
