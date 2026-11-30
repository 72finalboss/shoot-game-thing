# Deploying Phantom Forces to the Web (\$0/mo Stack)

Players open one link in their browser — no downloads required.

| Layer | Service | What Runs Here | Free Tier Limits |
| :--- | :--- | :--- | :--- |
| **Frontend (HTML/JS/CSS)** | Cloudflare Pages | `frontend/` (~3 MB tracked in Git) | Unlimited bandwidth, auto-deploys on push |
| **3D Maps, Models & Audio** | Cloudflare R2 | `map/`, `models/`, `sounds/`, `draco/` (~216 MB) | 10 GB storage, **\$0 egress** |
| **Multiplayer & Rooms Server** | Render Web Service | `backend/` (`server.js`, Express + Socket.IO) | 750 hrs/mo (sleeps after 15 min idle; wakes in ~25–40s with in-game wake indicator) |

---

## Step 1 — Push Clean Code (~3 MB) to GitHub

Heavy binaries (`frontend/map/*.glb`, `frontend/models/*`, `frontend/sounds/*`, `frontend/draco/*`) are ignored by `.gitignore` so GitHub stays tiny and fast.

Verify only code and small previews are tracked before pushing:

```bash
git status
git add .
git commit -m "Prepare web deployment (Cloudflare Pages + R2 + Render)"
git push
```

---

## Step 2 — Upload Game Assets (216 MB) to Cloudflare R2

1. Open **Cloudflare Dashboard → R2 Object Storage → Create bucket** (e.g. `phantom-forces-assets`).
2. Inside the bucket → **Settings → Public Access → R2.dev Subdomain**, click **Allow Access**, and copy your public base URL:
   ```text
   https://pub-xxxxxxxxxxxxxxxx.r2.dev
   ```
3. Under **Settings → CORS Policy**, click **Add CORS policy** and paste the contents of [`deploy/r2-cors.json`](deploy/r2-cors.json).
4. Authenticate Wrangler locally (one time) and upload all assets from `frontend/`:

```bash
npx wrangler login
npm run upload:r2 -- --bucket phantom-forces-assets
```

> [!TIP]
> To preview the file list without uploading anything first, run:
> `npm run upload:r2 -- --bucket phantom-forces-assets --dry-run`
>
> To upload only one folder after editing a map later, run:
> `npm run upload:r2 -- --bucket phantom-forces-assets --prefix map`

---

## Step 3 — Deploy the Multiplayer Backend on Render (\$0/mo)

1. Open **Render Dashboard → New + → Blueprint**.
2. Connect your GitHub repository — Render will automatically read [`render.yaml`](render.yaml) (`rootDir: backend`, `buildCommand: npm install`, `startCommand: node server.js`, `healthCheckPath: /api/health`).
3. Leave `ALLOWED_ORIGINS` blank for the first deploy (or set `*`), finish creation, and wait for deploy to succeed.
4. Copy your Render backend URL:
   ```text
   https://phantom-forces-backend.onrender.com
   ```
5. Verify it responds by visiting `https://phantom-forces-backend.onrender.com/api/health`.

---

## Step 4 — Deploy the Frontend on Cloudflare Pages (\$0/mo)

1. Open **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
2. Select your GitHub repository and configure the build:
   - **Root directory**: `/` *(or `shoot-game-thing-main` if your `.git` repo wraps that subfolder)*
   - **Build command**: `node scripts/build-pages.js`
   - **Build output directory**: `frontend`
3. Under **Settings → Environment variables** (Production & Preview), add:
   - `ASSET_BASE_URL` = `https://pub-xxxxxxxxxxxxxxxx.r2.dev`
   - `BACKEND_URL` = `https://phantom-forces-backend.onrender.com`
4. Click **Save and Deploy**. Once complete, note your site URL (for example `https://phantom-forces.pages.dev`).

---

## Step 5 — Lock Down Backend CORS on Render

Now that you know your exact Cloudflare Pages URL, restrict your Render backend so only your site (plus preview deploys and local dev) can connect:

1. Open **Render Dashboard → `phantom-forces-backend` → Environment**.
2. Set `ALLOWED_ORIGINS` to:
   ```text
   https://phantom-forces.pages.dev,https://*.phantom-forces.pages.dev,http://localhost:8000,http://localhost:8080
   ```
3. Save changes (Render restarts automatically).

---

## Testing & Troubleshooting

- **Test R2 + Remote Backend from Local Dev**:
  Start the local frontend server (`npm run start:frontend`) and open:
  `http://localhost:8000/?assets=https://pub-xxxx.r2.dev&backend=https://your-service.onrender.com`
- **"Waking multiplayer server..." in Lobby / Rooms**:
  Normal on Render's \$0 free tier after 15 minutes of inactivity. The frontend automatically pings `/api/health` on startup and retries with a live status indicator until Render finishes booting (~25–40s).
- **Tightening R2 CORS**:
  Once live, you can replace `"https://*.pages.dev"` in your R2 CORS settings with your exact `"https://your-site.pages.dev"` and `"https://*.your-site.pages.dev"` origins.
