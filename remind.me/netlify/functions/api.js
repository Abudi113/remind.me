const serverless = require('serverless-http');
const app = require('../../server'); // Importiert die existierende express app

// Verwendet serverless-http um die Express-App als Netlify Function bereitzustellen
// basePath "/.netlify/functions" sorgt dafür, dass Express weiterhin Pfade wie "/api/..." erkennt.
module.exports.handler = serverless(app, { basePath: '/.netlify/functions' });

