const http = require('http');

// Das Argument aus der Konsole schnappen z.B: node test-chat.js "JA"
const messageText = process.argv[2] || "NEIN";
const config = require('./config');
const phoneNumber = config.TEST_PHONE_NUMBER || "+436606681554"; // Die im System hinterlegte Nummer, Clean-Up:
const cleanPhone = phoneNumber.replace('+', '').replace(/^00/, '');

const payload = JSON.stringify({
  object: "whatsapp_business_account",
  entry: [
    {
      changes: [
        {
          value: {
            messages: [
              {
                from: cleanPhone,
                text: { body: messageText }
              }
            ]
          }
        }
      ]
    }
  ]
});

const options = {
  hostname: 'localhost',
  port: 3001,
  path: '/api/webhook',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload)
  }
};

const req = http.request(options, (res) => {
  res.on('data', () => {});
  res.on('end', () => {
    console.log(`\n✅ Simulierter WhatsApp-Webhook gesendet: "${messageText}" von ${phoneNumber}`);
  });
});

req.on('error', (e) => {
  console.error(`❌ Fehler beim Verbinden zum Server (Ist er gestartet?): ${e.message}`);
});

req.write(payload);
req.end();
