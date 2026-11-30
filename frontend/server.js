const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');

const app = express();
const server = http.createServer(app);

const FRONTEND_DIR = __dirname;
const DEFAULT_BACKEND_URL = process.env.BACKEND_URL || '';

// Intelligent caching & range support for static assets
app.use((req, res, next) => {
    res.setHeader('Accept-Ranges', 'bytes');
    if (req.path === '/favicon.ico') {
        return res.status(204).end();
    }
    if (req.path === '/' || req.path.endsWith('.html') || req.path.endsWith('.js') || req.path.endsWith('.css') || req.path.startsWith('/map_previews/')) {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
    } else if (req.path.endsWith('.glb') || req.path.endsWith('.gltf') || req.path.endsWith('.bin') ||
               req.path.endsWith('.mp3') || req.path.endsWith('.wav') || req.path.endsWith('.png') ||
               req.path.endsWith('.jpg') || req.path.endsWith('.jpeg')) {
        res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    }
    next();
});

// Inject standalone frontend flag into index.html so config.js resolves backendUrl regardless of port
app.get(['/', '/index.html'], (req, res, next) => {
    const indexPath = path.join(FRONTEND_DIR, 'index.html');
    fs.readFile(indexPath, 'utf8', (err, html) => {
        if (err) return next(err);
        const envScript = `<script>window.__PF_STANDALONE_FRONTEND__ = true;${DEFAULT_BACKEND_URL ? `window.BACKEND_URL = ${JSON.stringify(DEFAULT_BACKEND_URL)};` : ''}</script>`;
        const injected = html.replace('<head>', '<head>\n    ' + envScript);
        res.type('html').send(injected);
    });
});

// Backward compatibility for map assets inside map/ folder
app.use((req, res, next) => {
    if (req.path.endsWith('.glb')) {
        const directPath = path.join(FRONTEND_DIR, req.path);
        if (!fs.existsSync(directPath)) {
            const mapSubpath = path.join(FRONTEND_DIR, 'map', path.basename(req.path));
            if (fs.existsSync(mapSubpath)) {
                return res.sendFile(mapSubpath);
            }
        }
    }
    next();
});

app.use(express.static(FRONTEND_DIR, { etag: true, lastModified: true, maxAge: '1d' }));

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

const DEFAULT_PORT = process.env.FRONTEND_PORT
    ? parseInt(process.env.FRONTEND_PORT, 10)
    : (process.env.PORT ? parseInt(process.env.PORT, 10) : 8080);

function startServer(port) {
    server.removeAllListeners('error');
    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            const nextPort = port + 1;
            console.warn(`[FRONTEND] Port ${port} is in use. Trying port ${nextPort}...`);
            startServer(nextPort);
        } else {
            console.error('[FRONTEND] Server error:', err);
        }
    });
    server.listen(port, () => {
        console.log(`=================================================`);
        console.log(` Tactical FPS Frontend Server running at:`);
        console.log(` http://localhost:${port}/`);
        console.log(`=================================================`);
    });
}

startServer(DEFAULT_PORT);
