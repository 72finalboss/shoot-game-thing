#!/usr/bin/env node
'use strict';

/**
 * Uploads static heavy game assets from `frontend/{map,models,sounds,draco}`
 * to a Cloudflare R2 bucket via `npx wrangler r2 object put --remote`.
 *
 * Usage:
 *   node scripts/upload-r2.js --bucket phantom-forces-assets
 *   node scripts/upload-r2.js --bucket phantom-forces-assets --dry-run
 *   node scripts/upload-r2.js --bucket phantom-forces-assets --prefix map --concurrency 4
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');
const ASSET_DIRS = ['map', 'models', 'sounds', 'draco'];
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

const MIME_TYPES = {
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
    '.bin': 'application/octet-stream',
    '.wasm': 'application/wasm',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.ogg': 'audio/ogg',
    '.m4a': 'audio/mp4',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.hdr': 'application/octet-stream',
    '.exr': 'application/octet-stream',
    '.txt': 'text/plain; charset=utf-8'
};

function parseArgs(argv) {
    const opts = {
        bucket: process.env.R2_BUCKET || '',
        dryRun: false,
        concurrency: 4,
        prefix: ''
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--dry-run') opts.dryRun = true;
        else if (arg === '--bucket' && argv[i + 1]) opts.bucket = argv[++i];
        else if (arg.startsWith('--bucket=')) opts.bucket = arg.slice('--bucket='.length);
        else if (arg === '--concurrency' && argv[i + 1]) opts.concurrency = Math.max(1, parseInt(argv[++i], 10) || 4);
        else if (arg.startsWith('--concurrency=')) opts.concurrency = Math.max(1, parseInt(arg.slice('--concurrency='.length), 10) || 4);
        else if (arg === '--prefix' && argv[i + 1]) opts.prefix = argv[++i];
        else if (arg.startsWith('--prefix=')) opts.prefix = arg.slice('--prefix='.length);
    }
    return opts;
}

function getMimeType(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    return MIME_TYPES[ext] || 'application/octet-stream';
}

function collectFiles(absDir, keyPrefix, list) {
    if (!fs.existsSync(absDir)) return;
    const entries = fs.readdirSync(absDir, { withFileTypes: true });
    for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        const absPath = path.join(absDir, entry.name);
        const key = keyPrefix ? `${keyPrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
            collectFiles(absPath, key, list);
        } else if (entry.isFile()) {
            const stat = fs.statSync(absPath);
            list.push({
                absPath,
                key,
                size: stat.size,
                contentType: getMimeType(absPath)
            });
        }
    }
}

function formatMB(bytes) {
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function uploadOneObject(bucket, item) {
    return new Promise((resolve) => {
        const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
        const args = [
            '--yes',
            'wrangler',
            'r2',
            'object',
            'put',
            `${bucket}/${item.key}`,
            '--file',
            item.absPath,
            '--content-type',
            item.contentType,
            '--cache-control',
            CACHE_CONTROL,
            '--remote'
        ];

        const child = spawn(npxCmd, args, {
            cwd: ROOT_DIR,
            shell: process.platform === 'win32',
            stdio: ['ignore', 'pipe', 'pipe']
        });

        let stderr = '';
        child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
        child.on('error', (err) => {
            resolve({ ok: false, item, error: err.message });
        });
        child.on('close', (code) => {
            if (code === 0) {
                resolve({ ok: true, item });
            } else {
                resolve({ ok: false, item, error: stderr.trim() || `wrangler exited with code ${code}` });
            }
        });
    });
}

async function runPool(items, concurrency, workerFn) {
    let nextIdx = 0;
    const results = new Array(items.length);
    async function worker() {
        while (true) {
            const idx = nextIdx++;
            if (idx >= items.length) return;
            results[idx] = await workerFn(items[idx], idx);
        }
    }
    const workers = [];
    for (let i = 0; i < Math.min(concurrency, items.length); i++) {
        workers.push(worker());
    }
    await Promise.all(workers);
    return results;
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    if (!opts.bucket) {
        console.error('Error: --bucket <bucket-name> (or R2_BUCKET env var) is required.');
        process.exit(1);
    }

    let files = [];
    for (const dirName of ASSET_DIRS) {
        collectFiles(path.join(FRONTEND_DIR, dirName), dirName, files);
    }

    const normPrefix = String(opts.prefix || '').replace(/^\/+|\/+$/g, '');
    if (normPrefix) {
        files = files.filter((f) => f.key === normPrefix || f.key.startsWith(normPrefix + '/') || f.key.startsWith(normPrefix));
    }

    files.sort((a, b) => a.key.localeCompare(b.key));
    if (files.length === 0) {
        console.error('No asset files found under frontend/{map,models,sounds,draco}.');
        process.exit(1);
    }

    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    const largest = files.reduce((max, f) => (f.size > max.size ? f : max), files[0]);

    console.log(`[upload-r2] Bucket: ${opts.bucket}`);
    console.log(`[upload-r2] Files: ${files.length} | Total size: ${formatMB(totalBytes)} | Largest: ${largest.key} (${formatMB(largest.size)})`);

    if (opts.dryRun) {
        console.log('[upload-r2] DRY RUN — sample objects to upload:');
        files.slice(0, 12).forEach((f) => {
            console.log(`  - ${f.key} (${formatMB(f.size)}, ${f.contentType})`);
        });
        if (files.length > 12) {
            console.log(`  ... and ${files.length - 12} more files.`);
        }
        return;
    }

    let completed = 0;
    const failed = [];
    await runPool(files, opts.concurrency, async (item) => {
        const res = await uploadOneObject(opts.bucket, item);
        completed += 1;
        if (res.ok) {
            console.log(`[${completed}/${files.length}] Uploaded ${item.key} (${formatMB(item.size)})`);
        } else {
            failed.push(res);
            console.error(`[${completed}/${files.length}] FAILED ${item.key}: ${res.error}`);
        }
        return res;
    });

    if (failed.length > 0) {
        console.error(`\n[upload-r2] ${failed.length} file(s) failed to upload.`);
        process.exit(1);
    }
    console.log(`\n[upload-r2] Successfully uploaded all ${files.length} objects (${formatMB(totalBytes)}) to R2 bucket "${opts.bucket}".`);
}

main().catch((err) => {
    console.error('[upload-r2] Fatal error:', err);
    process.exit(1);
});
