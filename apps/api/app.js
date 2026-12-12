// Startup file for cPanel "Setup Node.js App" (Phusion Passenger).
// The API is bundled into dist/server.cjs by `pnpm build`, so the server
// needs no `npm install`.
require('./dist/server.cjs');
