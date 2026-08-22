const express = require('express');
const nodemailer = require('nodemailer');
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(express.json());
app.use(express.static('public'));

const DATA_FILE = path.join(__dirname, 'db.json');

// Data awal anggota dan email target
const initialData = {
  users: [
    { name: "Akmal", email: "dpoetran@fmi.com", leaveUntil: null, isCurrent: true },
    { name: "Alif", email: "ariovind@fmi.com", leaveUntil: null, isCurrent: false },
    { name: "Asad", email: "masad4@fmi.com", leaveUntil: null, isCurrent: false },
    { name: "Edhel", email: "epurba4@fmi.com", leaveUntil: null, isCurrent: false }
  ],
  lastFilledDate: new Date().toISOString(),
  lastFilledBy: "-",
  h1Sent: false,
  h2Sent: false
};

function readData() {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(initialData, null, 2));
    return initialData;
  }
  return JSON.parse(fs.readFileSync(DATA_FILE));
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

// Konfigurasi Nodemailer
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_PASS
  }
});

// Hitung giliran berikutnya dengan logika cuti
function getNextIndex(users, currentIndex) {
  let nextIndex = (currentIndex + 1) % users.length;
  let loop = 0;
  const today = new Date();

  while (loop < users.length) {
    const u = users[nextIndex];
    if (!u.leaveUntil || new Date(u.leaveUntil) < today) {
      return nextIndex;
    }
    nextIndex = (nextIndex + 1) % users.length;
    loop++;
  }
  return currentIndex;
}

// API Routes
app.get('/api/status', (req, res) => {
  const data = readData();
  const currentUser = data.users.find(u => u.isCurrent) || data.users[0];
  res.json({
    currentTurn: currentUser.name,
    lastFilledDate: data.lastFilledDate,
    lastFilledBy: data.lastFilledBy,
    lastPhotoUrl: data.lastPhotoUrl || "", 
    users: data.users
  });
});

app.post('/api/confirm', (req, res) => {
  const { photoUrl } = req.body || {}; 
  const data = readData();
  const currIndex = data.users.findIndex(u => u.isCurrent);
  const pengisi = data.users[currIndex >= 0 ? currIndex : 0];

  const nextIdx = getNextIndex(data.users, currIndex >= 0 ? currIndex : 0);

  data.users.forEach((u, idx) => u.isCurrent = (idx === nextIdx));
  data.lastFilledDate = new Date().toISOString();
  data.lastFilledBy = pengisi.name;
  data.lastPhotoUrl = photoUrl || ""; // Menyimpan link foto baru
  data.h1Sent = false;
  data.h2Sent = false;

  saveData(data);
  res.json({ success: true, pengisi: pengisi.name, nextUser: data.users[nextIdx].name });
});

app.post('/api/leave', (req, res) => {
  const { name, leaveUntil } = req.body;
  const data = readData();
  const user = data.users.find(u => u.name === name);

  if (user) {
    user.leaveUntil = leaveUntil;
    if (user.isCurrent) {
      const currIndex = data.users.findIndex(u => u.name === name);
      const nextIdx = getNextIndex(data.users, currIndex);
      data.users.forEach((u, idx) => u.isCurrent = (idx === nextIdx));
    }
    saveData(data);
    return res.json({ success: true, message: `Status cuti ${name} diatur sampai ${leaveUntil}` });
  }
  res.status(400).json({ success: false, message: 'User tidak ditemukan' });
});

// CRON JOB: Pengecekan Waktu Otomatis Setiap Jam
cron.schedule('0 * * * *', async () => {
  console.log('[CRON] Mengecek status pengisian...');
  const data = readData();
  if (!data.lastFilledDate) return;

  const diffHours = (new Date() - new Date(data.lastFilledDate)) / (1000 * 60 * 60);
  const currentUser = data.users.find(u => u.isCurrent);
  if (!currentUser) return;

  // H+1 (24 jam)
  if (diffHours >= 24 && diffHours < 60 && !data.h1Sent) {
    try {
      await transporter.sendMail({
        from: `"Pure-It Reminder" <${process.env.GMAIL_USER}>`,
        to: currentUser.email,
        subject: "Reminder: Pengisian Pure-It",
        text: `Halo ${currentUser.name},\n\nTOLONG DIISI PURE-IT YAA`
      });
      data.h1Sent = true;
      saveData(data);
    } catch (err) { console.error('[EMAIL ERROR H+1]', err); }
  }
  // H+2 (60 jam)
  else if (diffHours >= 60 && !data.h2Sent) {
    try {
      await transporter.sendMail({
        from: `"Pure-It Reminder" <${process.env.GMAIL_USER}>`,
        to: currentUser.email,
        subject: "URGENT: Pure-It Kosong!",
        text: `Halo ${currentUser.name},\n\nISI PURE IT WOI, DAH KOSONG INI!!!!`
      });
      data.h2Sent = true;
      saveData(data);
    } catch (err) { console.error('[EMAIL ERROR H+2]', err); }
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server aktif di port ${PORT}`));
