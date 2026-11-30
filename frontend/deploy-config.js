/* ============================================================================
   DEPLOYMENT CONFIGURATION (deploy-config.js)
   ----------------------------------------------------------------------------
   Loaded in <head> before assetBase.js and config.js.
   - Local development: leave both strings empty ('').
     Assets load locally from frontend/{map,models,sounds,draco} and backend
     auto-resolves to http://localhost:8000.
   - Cloudflare Pages production: `node scripts/build-pages.js` overwrites this
     file at build time using ASSET_BASE_URL and BACKEND_URL environment vars.
   ============================================================================ */
window.PF_DEPLOY_CONFIG = Object.assign({
    assetBaseUrl: '',
    backendUrl: ''
}, window.PF_DEPLOY_CONFIG || {});
