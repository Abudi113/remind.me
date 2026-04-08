const cron = require('node-cron');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const https = require('https');

// ==========================================
// META WHATSAPP CLOUD API
// ==========================================
function sendMetaWhatsApp(phone, text) {
  const META_ACCESS_TOKEN = process.env.META_ACCESS_TOKEN;
  const META_PHONE_NUMBER_ID = process.env.META_PHONE_NUMBER_ID;

  if (!META_ACCESS_TOKEN || META_ACCESS_TOKEN === "DEIN_META_ACCESS_TOKEN") {
    console.log("[Meta API] Senden übersprungen (API-Token fehlt).");
    return;
  }
  
  // Telefonnummer muss im Format ohne '+' und ohne führende Null sein z.B. "49151..."
  const cleanPhone = phone.replace('+', '').replace(/^00/, '');

  const payload = JSON.stringify({
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: cleanPhone,
    type: "text",
    text: { preview_url: false, body: text }
  });

  const options = {
    hostname: 'graph.facebook.com',
    port: 443,
    path: `/v21.0/${META_PHONE_NUMBER_ID}/messages`,
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${META_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload)
    }
  };

  const req = https.request(options, (res) => {
    let responseBody = '';
    res.on('data', chunk => responseBody += chunk);
    res.on('end', () => console.log(`[Meta API] Status: ${res.statusCode} | Antwort: ${responseBody}`));
  });

  req.on('error', (err) => {
    console.error(`[Meta API Fehler] ${err.message}`);
  });

  req.write(payload);
  req.end();
}

// Das Reminder System (Hintergrundprozess)
function startCronJobs() {
  console.log("⏰ Initialisiere Hintergrund Reminder-Cronjobs...");

  // Läuft jede Minute zum Testen (Normalerweise */15 * * * *)
  cron.schedule('* * * * *', async () => {
    console.log("[Cron] Prüfe anstehende Termine für Erinnerungen...");

    const now = new Date();

    try {
      // Hole einen eingebuchten Termin zum Testen (der noch in der Zukunft liegt)
      const testAppointments = await prisma.appointment.findMany({
        where: { status: 'booked' },
        include: { patient: true }
      });

      if (testAppointments.length > 0) {
        // Wir nehmen den ersten zum Testen
        const testApp = testAppointments[0];
        console.log(`[Cron] Termin gefunden für: ${testApp.patient.name}. Sende Meta-Nachricht...`);
        
        const timeStr = new Date(testApp.startTime).toLocaleTimeString('de-DE', {hour: '2-digit', minute:'2-digit'});
        const dateStr = new Date(testApp.startTime).toLocaleDateString('de-DE');
        
        // ACHTUNG: Außerhalb des 24h Fensters lässt Meta eigentlich nur Templates zu!
        // Da wir frei texten wollen, MUSST du vorher "Hallo" an die Meta Testnummer schicken!
        const msg = `Hallo ${testApp.patient.name} 👋,\nErinnerung an deinen Termin am ${dateStr} um ${timeStr} Uhr.\nBitte antworte mit JA oder NEIN, um den Termin zu bestätigen oder abzusagen.`;
        
        // Die Nummer verwenden, falls fest in config eingetragen, ansonsten patient.phone
        const phoneToSend = process.env.TEST_PHONE_NUMBER || testApp.patient.phone;
        
        sendMetaWhatsApp(phoneToSend, msg);
        
        // Chatbot-Status in Datenbank eintragen
        if (testApp.patientId) {
          const expires = new Date();
          expires.setHours(expires.getHours() + 48);
          await prisma.conversationState.upsert({
            where: { patientId: testApp.patientId },
            update: {
              state: 'WAITING_CONFIRMATION',
              relatedAppointmentId: testApp.id,
              expiresAt: expires,
              option1Start: null, option1End: null,
              option2Start: null, option2End: null,
              option3Start: null, option3End: null
            },
            create: {
              patientId: testApp.patientId,
              state: 'WAITING_CONFIRMATION',
              relatedAppointmentId: testApp.id,
              expiresAt: expires
            }
          });
        }
        
        // In Produktion: Flag setzen, dass Erinnerung raus ist.
      } else {
        console.log(`[Cron] Executed at ${now.toISOString()} - Keine Termine zu benachrichtigen.`);
      }

    } catch (error) {
      console.error("[Cron Error]", error);
    }
  });
}

module.exports = startCronJobs;
