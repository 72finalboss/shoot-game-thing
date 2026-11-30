'use strict';

const backend = require('./backend/server.js');
const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 8000;

if (require.main === module && backend && typeof backend.startServer === 'function') {
    backend.startServer(port);
}

module.exports = backend;
