const { schedule } = require("@netlify/functions");
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const https = require('https');

function sendMetaWhatsApp(phone, text) {
  const META_ACCESS_TOKEN = process.env.META_ACCESS_TOKEN;
  const META_PHONE_NUMBER_ID = process.env.META_PHONE_NUMBER_ID;

  if (!META_ACCESS_TOKEN || META_ACCESS_TOKEN === "DEIN_META_ACCESS_TOKEN") {
    console.log("[Meta API] Senden übersprungen (API-Token fehlt).");
    return;
  }
  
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
    res.on('end', () => console.log(`[Meta API] Status: ${res.statusCode}`));
  });

  req.on('error', (err) => console.error(`[Meta API Fehler] ${err.message}`));
  req.write(payload);
  req.end();
}

const cronHandler = async function(event, context) {
  console.log("[Netlify Cron] Prüfe anstehende Termine...");

  try {
    const testAppointments = await prisma.appointment.findMany({
      where: { status: 'booked' },
      include: { patient: { include: { conversationState: true } } }
    });

    // Nur Termine nehmen, die noch NICHT gerade in einer Bestätigungs-Warteschleife stecken
    const openAppointments = testAppointments.filter(app => 
      !app.patient?.conversationState || app.patient.conversationState.relatedAppointmentId !== app.id
    );

    if (openAppointments.length > 0) {
      const testApp = openAppointments[0];
      const timeStr = new Date(testApp.startTime).toLocaleTimeString('de-DE', {hour: '2-digit', minute:'2-digit'});
      const dateStr = new Date(testApp.startTime).toLocaleDateString('de-DE');
      
      const msg = `Hallo ${testApp.patient.name} 👋,\nErinnerung an deinen Termin am ${dateStr} um ${timeStr} Uhr.\nBitte antworte mit JA oder NEIN, um zu bestätigen oder abzusagen.`;
      const phoneToSend = process.env.TEST_PHONE_NUMBER || testApp.patient.phone;
      
      sendMetaWhatsApp(phoneToSend, msg);
      
      if (testApp.patientId) {
        const expires = new Date();
        expires.setHours(expires.getHours() + 48);
        await prisma.conversationState.upsert({
          where: { patientId: testApp.patientId },
          update: { state: 'WAITING_CONFIRMATION', relatedAppointmentId: testApp.id, expiresAt: expires },
          create: { patientId: testApp.patientId, state: 'WAITING_CONFIRMATION', relatedAppointmentId: testApp.id, expiresAt: expires }
        });
      }
    }
    return { statusCode: 200 };
  } catch (error) {
    console.error("[Netlify Cron Error]", error);
    return { statusCode: 500 };
  }
};

// Läuft laut Vorgabe jede Minute ("* * * * *")
exports.handler = schedule("* * * * *", cronHandler);
