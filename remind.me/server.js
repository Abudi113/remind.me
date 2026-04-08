const express = require('express');
const cors = require('cors');
const { PrismaClient } = require('@prisma/client');
const path = require('path');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const startCronJobs = require('./cron.js');

const prisma = new PrismaClient();
const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname)));

// ==========================================
// AUTH MIDDLEWARE
// ==========================================

async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Nicht authentifiziert.' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const session = await prisma.session.findUnique({
      where: { token },
      include: { practice: true }
    });

    if (!session) {
      return res.status(401).json({ error: 'Ungültige Sitzung.' });
    }

    req.practice = session.practice;
    req.practiceId = session.practice.id;
    next();
  } catch (error) {
    console.error('[Auth Middleware]', error);
    res.status(500).json({ error: 'Authentifizierungsfehler.' });
  }
}

// ==========================================
// AUTH ROUTES (PUBLIC)
// ==========================================

// Register
app.post('/api/auth/register', async (req, res) => {
  const { practiceName, email, password, phone } = req.body;

  if (!practiceName || !email || !password) {
    return res.status(400).json({ error: 'Bitte alle Pflichtfelder ausfüllen.' });
  }

  try {
    const existing = await prisma.practice.findUnique({ where: { email } });
    if (existing) {
      return res.status(409).json({ error: 'Diese E-Mail ist bereits registriert.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const practice = await prisma.practice.create({
      data: { practiceName, email, phone: phone || null, passwordHash }
    });

    const token = uuidv4();
    await prisma.session.create({
      data: { token, practiceId: practice.id }
    });

    res.status(201).json({
      token,
      practice: {
        id: practice.id,
        practiceName: practice.practiceName,
        email: practice.email,
        phone: practice.phone,
        reminderText: practice.reminderText
      }
    });
  } catch (error) {
    console.error('[Register Error]', error);
    res.status(500).json({ error: 'Registrierung fehlgeschlagen.' });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'E-Mail und Passwort erforderlich.' });
  }

  try {
    const practice = await prisma.practice.findUnique({ where: { email } });
    if (!practice) {
      return res.status(401).json({ error: 'E-Mail oder Passwort falsch.' });
    }

    const valid = await bcrypt.compare(password, practice.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'E-Mail oder Passwort falsch.' });
    }

    const token = uuidv4();
    await prisma.session.create({
      data: { token, practiceId: practice.id }
    });

    res.json({
      token,
      practice: {
        id: practice.id,
        practiceName: practice.practiceName,
        email: practice.email,
        phone: practice.phone,
        reminderText: practice.reminderText
      }
    });
  } catch (error) {
    console.error('[Login Error]', error);
    res.status(500).json({ error: 'Login fehlgeschlagen.' });
  }
});

// Get current user
app.get('/api/auth/me', authMiddleware, async (req, res) => {
  const p = req.practice;
  res.json({
    id: p.id,
    practiceName: p.practiceName,
    email: p.email,
    phone: p.phone,
    reminderText: p.reminderText,
    status: p.status,
    createdAt: p.createdAt
  });
});

// Logout
app.post('/api/auth/logout', authMiddleware, async (req, res) => {
  const authHeader = req.headers.authorization;
  const token = authHeader.split(' ')[1];
  try {
    await prisma.session.deleteMany({ where: { token } });
    res.json({ message: 'Erfolgreich abgemeldet.' });
  } catch (error) {
    console.error('[Logout Error]', error);
    res.status(500).json({ error: 'Logout fehlgeschlagen.' });
  }
});

// ==========================================
// REST API: APPOINTMENTS (PROTECTED)
// ==========================================

app.get('/api/appointments', authMiddleware, async (req, res) => {
  try {
    const appointments = await prisma.appointment.findMany({
      where: { practiceId: req.practiceId },
      include: { patient: true },
      orderBy: { startTime: 'asc' }
    });
    res.json(appointments);
  } catch (error) {
    console.error("[GET /appointments]", error);
    res.status(500).json({ error: 'Fehler beim Laden der Termine.' });
  }
});

app.post('/api/appointments', authMiddleware, async (req, res) => {
  const { patientName, patientPhone, startTime, durationMin } = req.body;

  try {
    // Find or create patient
    let patient = await prisma.patient.findFirst({
      where: { practiceId: req.practiceId, phone: patientPhone }
    });

    if (!patient) {
      patient = await prisma.patient.create({
        data: {
          practiceId: req.practiceId,
          name: patientName,
          phone: patientPhone || '+49000000'
        }
      });
    }

    const appointment = await prisma.appointment.create({
      data: {
        practiceId: req.practiceId,
        patientId: patient.id,
        startTime: new Date(startTime),
        durationMin: durationMin || 30,
        status: 'booked'
      },
      include: { patient: true }
    });

    res.status(201).json(appointment);
  } catch (error) {
    console.error("[POST /appointments]", error);
    res.status(500).json({ error: 'Fehler beim Erstellen des Termins.' });
  }
});

app.post('/api/appointments/:id/cancel', authMiddleware, async (req, res) => {
  const { id } = req.params;

  try {
    const appointment = await prisma.appointment.update({
      where: { id },
      data: { status: 'cancelled' },
      include: { patient: true }
    });

    console.log(`[Auto-Nachbesetzung] Termin ${id} abgesagt! Analysiere Warteliste...`);

    res.json({
      message: 'Termin erfolgreich abgesagt. Warteliste-Trigger gestartet.',
      appointment
    });
  } catch (error) {
    console.error("[POST /cancel]", error);
    res.status(500).json({ error: 'Fehler beim Absagen des Termins.' });
  }
});

app.delete('/api/appointments/:id', authMiddleware, async (req, res) => {
  try {
    await prisma.appointment.delete({ where: { id: req.params.id } });
    res.json({ message: 'Termin gelöscht.' });
  } catch (error) {
    console.error("[DELETE /appointments]", error);
    res.status(500).json({ error: 'Fehler beim Löschen.' });
  }
});

// ==========================================
// REST API: PATIENTS (PROTECTED)
// ==========================================

app.get('/api/patients', authMiddleware, async (req, res) => {
  try {
    const patients = await prisma.patient.findMany({
      where: { practiceId: req.practiceId },
      include: {
        _count: { select: { appointments: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json(patients);
  } catch (error) {
    console.error("[GET /patients]", error);
    res.status(500).json({ error: 'Fehler beim Laden der Patienten.' });
  }
});

app.post('/api/patients', authMiddleware, async (req, res) => {
  const { name, phone } = req.body;

  if (!name || !phone) {
    return res.status(400).json({ error: 'Name und Telefonnummer erforderlich.' });
  }

  try {
    const patient = await prisma.patient.create({
      data: {
        practiceId: req.practiceId,
        name,
        phone
      }
    });
    res.status(201).json(patient);
  } catch (error) {
    console.error("[POST /patients]", error);
    res.status(500).json({ error: 'Fehler beim Erstellen des Patienten.' });
  }
});

app.delete('/api/patients/:id', authMiddleware, async (req, res) => {
  try {
    // First delete related records
    await prisma.waitlist.deleteMany({ where: { patientId: req.params.id } });
    await prisma.feedback.deleteMany({ where: { patientId: req.params.id } });
    await prisma.appointment.updateMany({
      where: { patientId: req.params.id },
      data: { patientId: null, status: 'free' }
    });
    await prisma.patient.delete({ where: { id: req.params.id } });
    res.json({ message: 'Patient gelöscht.' });
  } catch (error) {
    console.error("[DELETE /patients]", error);
    res.status(500).json({ error: 'Fehler beim Löschen des Patienten.' });
  }
});

// ==========================================
// REST API: WAITLIST (PROTECTED)
// ==========================================

app.get('/api/waitlist', authMiddleware, async (req, res) => {
  try {
    const waitlist = await prisma.waitlist.findMany({
      where: { practiceId: req.practiceId },
      include: { patient: true },
      orderBy: { addedAt: 'asc' }
    });
    res.json(waitlist);
  } catch (error) {
    console.error("[GET /waitlist]", error);
    res.status(500).json({ error: 'Fehler beim Laden der Warteliste.' });
  }
});

app.post('/api/waitlist', authMiddleware, async (req, res) => {
  const { patientId, patientName, patientPhone, preference } = req.body;

  try {
    let pid = patientId;

    // If no patientId, create or find the patient
    if (!pid) {
      if (!patientName || !patientPhone) {
        return res.status(400).json({ error: 'Patient-Daten erforderlich.' });
      }

      let patient = await prisma.patient.findFirst({
        where: { practiceId: req.practiceId, phone: patientPhone }
      });

      if (!patient) {
        patient = await prisma.patient.create({
          data: {
            practiceId: req.practiceId,
            name: patientName,
            phone: patientPhone
          }
        });
      }

      pid = patient.id;
    }

    const entry = await prisma.waitlist.create({
      data: {
        practiceId: req.practiceId,
        patientId: pid,
        preference: preference || 'Egal, so schnell wie möglich'
      },
      include: { patient: true }
    });

    res.status(201).json(entry);
  } catch (error) {
    console.error("[POST /waitlist]", error);
    res.status(500).json({ error: 'Fehler beim Hinzufügen zur Warteliste.' });
  }
});

app.delete('/api/waitlist/:id', authMiddleware, async (req, res) => {
  try {
    await prisma.waitlist.delete({ where: { id: req.params.id } });
    res.json({ message: 'Von Warteliste entfernt.' });
  } catch (error) {
    console.error("[DELETE /waitlist]", error);
    res.status(500).json({ error: 'Fehler beim Entfernen.' });
  }
});

// ==========================================
// REST API: PRACTICE SETTINGS (PROTECTED)
// ==========================================

app.put('/api/practice', authMiddleware, async (req, res) => {
  const { practiceName, phone, reminderText } = req.body;

  try {
    const updated = await prisma.practice.update({
      where: { id: req.practiceId },
      data: {
        ...(practiceName && { practiceName }),
        ...(phone !== undefined && { phone }),
        ...(reminderText !== undefined && { reminderText })
      }
    });

    res.json({
      id: updated.id,
      practiceName: updated.practiceName,
      email: updated.email,
      phone: updated.phone,
      reminderText: updated.reminderText
    });
  } catch (error) {
    console.error("[PUT /practice]", error);
    res.status(500).json({ error: 'Fehler beim Speichern der Einstellungen.' });
  }
});

// ==========================================
// STATS ENDPOINT
// ==========================================

app.get('/api/stats', authMiddleware, async (req, res) => {
  try {
    const [totalAppointments, cancelledAppointments, totalPatients, waitlistCount] = await Promise.all([
      prisma.appointment.count({ where: { practiceId: req.practiceId } }),
      prisma.appointment.count({ where: { practiceId: req.practiceId, status: 'cancelled' } }),
      prisma.patient.count({ where: { practiceId: req.practiceId } }),
      prisma.waitlist.count({ where: { practiceId: req.practiceId } })
    ]);

    res.json({
      totalAppointments,
      cancelledAppointments,
      totalPatients,
      waitlistCount
    });
  } catch (error) {
    console.error("[GET /stats]", error);
    res.status(500).json({ error: 'Fehler beim Laden der Statistiken.' });
  }
});

// ==========================================
// META WHATSAPP CLOUD API: WEBHOOKS
// ==========================================

// Webhook Verifizierung (Wird von Meta beim Setup aufgerufen)
app.get('/api/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode && token) {
    if (mode === 'subscribe' && token === config.META_VERIFY_TOKEN) {
      console.log('✅ META WEBHOOK_VERIFIED');
      res.status(200).send(challenge);
    } else {
      res.sendStatus(403);
    }
  } else {
    res.sendStatus(400);
  }
});

const https = require('https');

function sendMeta(phone, text) {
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
  const req = https.request(options);
  req.on('error', err => console.error(`[WhatsApp Error] ${err.message}`));
  req.write(payload);
  req.end();
}

async function findNextFreeSlots(practiceId, fromDate, limit = 3) {
  const slotDurationMin = 30;
  const results = [];
  
  // V1 Basic: Wir nehmen feste Zeiten Mo-Fr 08:00 - 17:00 an, da PracticeOpeningHour erst frisch hinzu kam
  // und in der UI noch nicht gepflegt ist.
  for (let dayOffset = 0; dayOffset < 14; dayOffset++) {
    const d = new Date(fromDate.getTime());
    d.setDate(d.getDate() + dayOffset);
    const dayOfWeek = d.getDay();
    if (dayOfWeek === 0 || dayOfWeek === 6) continue; // Wochenende ignorieren

    const dayStart = new Date(d.setHours(8, 0, 0, 0));
    const dayEnd = new Date(d.setHours(17, 0, 0, 0));

    const appointments = await prisma.appointment.findMany({
      where: { practiceId, status: 'booked', startTime: { gt: dayStart, lt: dayEnd } },
      orderBy: { startTime: 'asc' }
    });

    let slotStart = dayOffset === 0 ? new Date(Math.max(dayStart.getTime(), fromDate.getTime())) : dayStart;
    
    // Auf nächste volle 30 Min runden
    const ms = 1000 * 60 * 30;
    slotStart = new Date(Math.ceil(slotStart.getTime() / ms) * ms);

    while (slotStart.getTime() + slotDurationMin * 60000 <= dayEnd.getTime()) {
      const slotEnd = new Date(slotStart.getTime() + slotDurationMin * 60000);
      
      const overlaps = appointments.some(a => {
        const aStart = new Date(a.startTime);
        const aEnd = new Date(aStart.getTime() + a.durationMin * 60000);
        return aStart < slotEnd && aEnd > slotStart;
      });

      if (!overlaps) {
        results.push({ start: slotStart, end: slotEnd });
        if (results.length >= limit) return results;
      }
      slotStart = new Date(slotStart.getTime() + slotDurationMin * 60000);
    }
  }
  return results;
}

// Eingehende Nachrichten (Webhooks auswerten)
app.post('/api/webhook', async (req, res) => {
  const body = req.body;

  if (body.object === 'whatsapp_business_account') {
    res.sendStatus(200); // Direkt antworten
    try {
      const messages = body.entry?.[0]?.changes?.[0]?.value?.messages;
      if (!messages || !messages[0]) return;
      
      const msg = messages[0];
      const phone = msg.from;
      const text = msg.text ? msg.text.body.toLowerCase().trim() : '';
      console.log(`[Meta Webhook] 📥 Nachricht von ${phone}: ${text}`);

      // Patient suchen
      const patients = await prisma.patient.findMany();
      const patient = patients.find(p => p.phone && p.phone.replace(/[^0-9]/g, '').endsWith(phone.replace(/^49/, '')));
      if (!patient) return;

      const convo = await prisma.conversationState.findUnique({ where: { patientId: patient.id } });
      if (!convo || convo.state === 'IDLE') return;

      // Check Expiry
      if (convo.expiresAt && new Date() > convo.expiresAt) {
        await prisma.conversationState.update({ where: { patientId: patient.id }, data: { state: 'IDLE' } });
        sendMeta(phone, "Deine Auswahlrunde ist leider abgelaufen. Bitte kontaktiere die Praxis direkt.");
        return;
      }

      // STATE: WAITING_CONFIRMATION
      if (convo.state === 'WAITING_CONFIRMATION') {
        if (text.includes('ja')) {
          await prisma.appointment.update({ where: { id: convo.relatedAppointmentId }, data: { status: 'confirmed' } });
          await prisma.conversationState.update({ where: { patientId: patient.id }, data: { state: 'IDLE' } });
          sendMeta(phone, "Perfekt, dein Termin ist bestätigt! Wir freuen uns auf dich.");
        } else if (text.includes('nein') || text.includes('verschieben')) {
          const appnt = await prisma.appointment.findUnique({ where: { id: convo.relatedAppointmentId } });
          
          // Slots suchen (mindestens 2 Std in die Zukunft)
          const searchFrom = new Date(new Date().getTime() + 2 * 60 * 60 * 1000);
          const freeSlots = await findNextFreeSlots(appnt.practiceId, searchFrom, 3);
          
          if (freeSlots.length === 0) {
             await prisma.appointment.update({ where: { id: appnt.id }, data: { status: 'cancelled' } });
             await prisma.conversationState.update({ where: { patientId: patient.id }, data: { state: 'IDLE' } });
             sendMeta(phone, "Schade. Aktuell haben wir online keine Alternativen frei, wir stornieren den Termin. Die Praxis meldet sich bei dir!");
             return;
          }

          // Slots als Optionen speichern und WhatsApp schicken
          await prisma.conversationState.update({
            where: { patientId: patient.id },
            data: {
               state: 'WAITING_RESCHEDULE_CHOICE',
               option1Start: freeSlots[0]?.start || null, option1End: freeSlots[0]?.end || null,
               option2Start: freeSlots[1]?.start || null, option2End: freeSlots[1]?.end || null,
               option3Start: freeSlots[2]?.start || null, option3End: freeSlots[2]?.end || null,
               expiresAt: new Date(new Date().getTime() + 30 * 60000) // 30 mins gültig
            }
          });

          const fmtTime = (d) => `${d.getHours().toString().padStart(2,'0')}:${d.getMinutes().toString().padStart(2,'0')}`;
          const fmtDate = (d) => d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
          
          let optionText = "Kein Problem! Möchtest du einen neuen Termin? Hier sind unsere nächsten freien Zeitfenster:\n\n";
          freeSlots.forEach((slot, i) => {
             optionText += `${i+1}️⃣ ${fmtDate(slot.start)}, ${fmtTime(slot.start)} Uhr\n`;
          });
          optionText += "\nBitte antworte einfach mit der Zahl 1, 2 oder 3.";
          
          sendMeta(phone, optionText);
        } else {
          sendMeta(phone, "Bitte antworte mit JA oder NEIN.");
        }
      } 
      // STATE: WAITING_RESCHEDULE_CHOICE
      else if (convo.state === 'WAITING_RESCHEDULE_CHOICE') {
        let chosenStart, chosenEnd;
        if (text === '1' && convo.option1Start) { chosenStart = convo.option1Start; chosenEnd = convo.option1End; }
        else if (text === '2' && convo.option2Start) { chosenStart = convo.option2Start; chosenEnd = convo.option2End; }
        else if (text === '3' && convo.option3Start) { chosenStart = convo.option3Start; chosenEnd = convo.option3End; }
        else {
          sendMeta(phone, "Bitte antworte genau mit der Ziffer 1, 2 oder 3.");
          return;
        }

        const appnt = await prisma.appointment.findUnique({ where: { id: convo.relatedAppointmentId } });

        // Sicherheitsprüfung (Race Condition): Ist Slot wirklich noch frei?
        const conflicts = await prisma.appointment.findMany({
          where: { practiceId: appnt.practiceId, status: 'booked', startTime: { gt: new Date(chosenStart.getTime() - 30*60000), lt: chosenEnd } }
        });

        // Simpel validieren: Hat sich was überschnitten? Da duration standard 30 ist, klappt die simple start Prüfung:
        const overlaps = conflicts.some(a => {
           let aStart = new Date(a.startTime); let aEnd = new Date(aStart.getTime() + a.durationMin*60000);
           return aStart < chosenEnd && aEnd > chosenStart;
        });

        if (overlaps) {
           sendMeta(phone, "Oh nein, der Termin wurde gerade leider weggeschnappt! Bitte warte kurz...");
           // Der einfachheit halber state löschen - V2 könnte neue Slots schicken
           await prisma.conversationState.update({ where: { patientId: patient.id }, data: { state: 'IDLE' } });
           return;
        }

        // Buchen!
        await prisma.appointment.update({ where: { id: appnt.id }, data: { status: 'cancelled' } });
        await prisma.appointment.create({
          data: {
            practiceId: appnt.practiceId,
            patientId: appnt.patientId,
            startTime: chosenStart,
            durationMin: 30,
            status: 'booked'
          }
        });

        await prisma.conversationState.update({ where: { patientId: patient.id }, data: { state: 'IDLE' } });
        
        const fmtTime = (d) => `${d.getHours().toString().padStart(2,'0')}:${d.getMinutes().toString().padStart(2,'0')}`;
        const fmtDate = (d) => d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
        sendMeta(phone, `🎉 Erledigt! Dein Termin wurde erfolgreich auf ${fmtDate(chosenStart)}, ${fmtTime(chosenStart)} Uhr verschoben. Bis dann!`);
      }

    } catch (error) {
      console.error("[Meta Webhook Error]", error);
    }
  } else {
    res.sendStatus(404);
  }
});

// ==========================================
// SERVER & CRONJOBS
// ==========================================

if (require.main === module) {
  startCronJobs();
  app.listen(PORT, () => {
    console.log(`🚀 remind.me Backend läuft auf http://localhost:${PORT}`);
    console.log(`   Frontend ist erreichbar unter http://localhost:${PORT}/dashboard.html`);
  });
}

module.exports = app;
