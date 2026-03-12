/**
 * careX – Smart Safety Companion
 * app.js  –  All feature logic
 */

'use strict';

/* ============================================================
   STATE
   ============================================================ */
let medicines = JSON.parse(localStorage.getItem('eca_medicines') || '[]');
let alertHistory = JSON.parse(localStorage.getItem('eca_alerts') || '[]');
let caregiverProfile = JSON.parse(localStorage.getItem('eca_caregiver') || '{}');
let callTimer = null;
let notifInterval = null;
let isCaregiverLoggedIn = false;

// Hardcoded Default API Key per user request
const geminiApiKey = 'AIzaSyC1u0st-rqVPTP0nQ1sAr1VJX0Bn7ESAfU';
let currentUser = null;

/* ============================================================
   PAGE NAVIGATION
   ============================================================ */
function showPage(pageId) {
  // Hide all pages
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));

  // Show target page
  const page = document.getElementById('page-' + pageId);
  const tab  = document.getElementById('tab-' + pageId);
  if (page) page.classList.add('active');
  if (tab)  tab.classList.add('active');

  // Refresh dynamic content
  if (pageId === 'home')      refreshHomeReminders();
  if (pageId === 'medicine')  renderMedicineList();
  if (pageId === 'emergency') renderAlertHistory();
  if (pageId === 'caregiver') resetCaregiverView();
}

/* ============================================================
   EMERGENCY SOS
   ============================================================ */
function handleSOS() {
  // Vibrate if supported
  if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]);

  // Log the alert
  const timestamp = new Date().toLocaleString('en-IN', { hour12: true });
  const entry = { time: timestamp, location: null };
  alertHistory.unshift(entry);
  saveAlerts();

  openModal('sosModal');

  // Try to get GPS location and update the modal + history entry
  getLocationPromise()
    .then(coords => {
      const lat = coords.latitude.toFixed(5);
      const lon = coords.longitude.toFixed(5);
      const mapsUrl = `https://maps.google.com/?q=${lat},${lon}`;

      entry.location = { lat, lon };
      saveAlerts();

      const cgName = caregiverProfile.name || 'your caregiver';
      const cgPhone = caregiverProfile.phone ? ` (Phone: ${caregiverProfile.phone})` : '';

      const box = document.getElementById('sosLocation');
      box.innerHTML = `
        <strong>Alert Sent To: ${cgName}${cgPhone}</strong><br/><br/>
        📍 <strong>Your Location Detected:</strong><br/>
        Latitude: <strong>${lat}</strong><br/>
        Longitude: <strong>${lon}</strong><br/>
        <a href="${mapsUrl}" target="_blank" title="Open in Google Maps"
           style="color:#1b5e20;font-weight:800;">🗺️ Open in Maps</a>
      `;
      box.classList.remove('hidden');
    })
    .catch(() => {
      const box = document.getElementById('sosLocation');
      box.innerHTML = '⚠️ Location not available (GPS permission needed).';
      box.classList.remove('hidden');
    });
}

/* ============================================================
   LOCATION SHARING
   ============================================================ */
function shareLocation() {
  showToast('📡 Detecting your location…');

  getLocationPromise()
    .then(coords => {
      const lat = coords.latitude.toFixed(5);
      const lon = coords.longitude.toFixed(5);
      const mapsUrl = `https://maps.google.com/?q=${lat},${lon}`;
      
      const cgName = caregiverProfile.name || 'caregiver';

      const html = `
        ✅ <strong>Location shared with ${cgName}!</strong><br/><br/>
        📍 Latitude: <strong>${lat}</strong><br/>
        📍 Longitude: <strong>${lon}</strong><br/><br/>
        <a href="${mapsUrl}" target="_blank" style="color:#1b5e20;font-weight:800;">
          🗺️ Open in Google Maps
        </a>
      `;

      // Update on Home page
      const homeEl = document.getElementById('locationResult');
      if (homeEl) { homeEl.innerHTML = html; homeEl.classList.remove('hidden'); }

      // Update on Emergency page
      const emEl = document.getElementById('emergencyLocation');
      if (emEl) { emEl.innerHTML = html; emEl.classList.remove('hidden'); }

      showToast('📍 Location shared with caregiver!');
    })
    .catch(err => {
      const msg = err.code === 1
        ? '❌ Location permission denied. Please allow GPS access.'
        : '❌ Unable to detect location. Try again.';
      showToast(msg);
    });
}

function getLocationPromise() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation not supported'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      pos => resolve(pos.coords),
      err => reject(err),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
}

/* ============================================================
   QUICK CONTACTS / CALL SIMULATION
   ============================================================ */
function renderDynamicContacts() {
  const cgName = caregiverProfile.name;
  if (!cgName) return; // leave defaults

  // Update Home Page Button
  const homeSon = document.getElementById('callSon');
  if (homeSon) {
    homeSon.innerHTML = `👨<br/>Call ${escHtml(cgName)}`;
    homeSon.onclick = () => makeCall(cgName, '👨');
  }

  // Update Contacts Page Button
  const pageSon = document.getElementById('contactBtnSon');
  const pageSonName = document.getElementById('contactNameSon');
  const pageSonSub = document.getElementById('contactSubSon');
  if (pageSon && pageSonName && pageSonSub) {
    pageSonName.textContent = cgName;
    pageSonSub.textContent = caregiverProfile.relation || 'Caregiver';
    pageSon.onclick = () => makeCall(cgName, '👨');
  }
}

function makeCall(name, avatar) {
  document.getElementById('callName').textContent   = name;
  document.getElementById('callAvatar').textContent = avatar;
  openModal('callModal');

  // Auto end call after 8 seconds (simulation)
  clearTimeout(callTimer);
  callTimer = setTimeout(() => endCall(), 8000);
}

function endCall() {
  clearTimeout(callTimer);
  closeModal('callModal');
  showToast('📵 Call ended.');
}

/* ============================================================
   MEDICINE REMINDERS
   ============================================================ */
function addMedicine() {
  const nameEl = document.getElementById('medName');
  const dateEl = document.getElementById('medDate');
  const timeEl = document.getElementById('medTime');
  const doseEl = document.getElementById('medDose');

  const name = nameEl.value.trim();
  const date = dateEl.value;
  const time = timeEl.value;
  const dose = doseEl.value.trim();

  if (!name) { showToast('⚠️ Please enter medicine name.'); nameEl.focus(); return; }
  if (!date) { showToast('⚠️ Please select a reminder date.'); dateEl.focus(); return; }
  if (!time) { showToast('⚠️ Please select a reminder time.'); timeEl.focus(); return; }

  const med = {
    id: Date.now(),
    name,
    date,
    time,
    dose,
    dateLabel: formatDate(date),
    timeLabel: formatTime12(time),
    notified: false // flag to prevent duplicate notifications
  };

  medicines.push(med);
  saveMedicines();

  // Clear inputs
  nameEl.value = '';
  dateEl.value = '';
  timeEl.value = '';
  doseEl.value = '';

  renderMedicineList();
  refreshHomeReminders();
  showToast('✅ Medicine reminder saved!');
}

function deleteMedicine(id) {
  medicines = medicines.filter(m => m.id !== id);
  saveMedicines();
  renderMedicineList();
  refreshHomeReminders();
  showToast('🗑️ Reminder removed.');
}

function renderMedicineList() {
  const container = document.getElementById('medicineList');
  if (!container) return;

  if (medicines.length === 0) {
    container.innerHTML = '<p class="empty-note">No medicines added yet.</p>';
    return;
  }

  // Sort by date then time
  const sorted = [...medicines].sort((a, b) => {
    const dtA = new Date(`${a.date}T${a.time}`);
    const dtB = new Date(`${b.date}T${b.time}`);
    return dtA - dtB;
  });

  container.innerHTML = sorted.map(med => `
    <div class="med-item">
      <div class="med-info">
        <div class="med-name">💊 ${escHtml(med.name)}</div>
        <div class="med-time">📅 ${escHtml(med.dateLabel)} &nbsp; ⏰ ${escHtml(med.timeLabel)}</div>
        ${med.dose ? `<div class="med-dose">📝 ${escHtml(med.dose)}</div>` : ''}
      </div>
      <button class="med-delete" onclick="deleteMedicine(${med.id})" title="Delete">🗑️</button>
    </div>
  `).join('');
}

function refreshHomeReminders() {
  const container = document.getElementById('homeReminders');
  if (!container) return;

  if (medicines.length === 0) {
    container.innerHTML = '<p class="empty-note">No reminders saved yet.<br/>Go to 💊 Medicine tab to add.</p>';
    return;
  }

  // Sort by date then time
  const sorted = [...medicines].sort((a, b) => {
    const dtA = new Date(`${a.date}T${a.time}`);
    const dtB = new Date(`${b.date}T${b.time}`);
    return dtA - dtB;
  });
  
  container.innerHTML = sorted.map(med => `
    <div class="med-item">
      <div class="med-info">
        <div class="med-name">💊 ${escHtml(med.name)}</div>
        <div class="med-time">📅 ${escHtml(med.dateLabel)} &nbsp; ⏰ ${escHtml(med.timeLabel)}</div>
        ${med.dose ? `<div class="med-dose">📝 ${escHtml(med.dose)}</div>` : ''}
      </div>
    </div>
  `).join('');
}

/* ============================================================
   MEDICINE NOTIFICATION CHECKER
   Runs every 30 seconds and shows a banner when it's time
   ============================================================ */
function startMedChecker() {
  checkMedTimes(); // run immediately
  notifInterval = setInterval(checkMedTimes, 30 * 1000);
}

function checkMedTimes() {
  const now = new Date();
  
  // Format current date to YYYY-MM-DD
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const currentDate = `${yyyy}-${mm}-${dd}`;

  // Format current time to HH:MM
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  const currentTime = `${hh}:${min}`;

  const due = medicines.filter(m => m.date === currentDate && m.time === currentTime && !m.notified);
  
  if (due.length === 0) return;

  const names = due.map(m => m.name).join(', ');
  const banner = document.getElementById('medNotification');
  const text   = document.getElementById('medNotifText');

  // Mark as notified so we don't repeatedly alarm in the same minute
  due.forEach(m => m.notified = true);
  saveMedicines();

  // Show in-app banner
  if (banner && text) {
    text.textContent = `⏰ Time to take your medicine: ${names}`;
    banner.classList.remove('hidden');

    // Add a button to stop the alarm
    if (!document.getElementById('stopAlarmBtn')) {
      const stopBtn = document.createElement('button');
      stopBtn.id = 'stopAlarmBtn';
      stopBtn.className = 'btn-danger';
      stopBtn.style.marginLeft = 'auto';
      stopBtn.style.padding = '8px 16px';
      stopBtn.style.fontSize = '0.9rem';
      stopBtn.textContent = 'Stop Alarm';
      stopBtn.onclick = stopAlarm;
      banner.appendChild(stopBtn);
    }
  }

  // Play audio
  const audio = document.getElementById('alarmSound');
  if (audio) {
    audio.currentTime = 0;
    audio.play().catch(e => console.log('Audio autoplay blocked by browser', e));
  }

  // Show browser Notification if allowed
  if (Notification && Notification.permission === 'granted') {
    new Notification('Medicine Reminder', {
      body: `Time to take your medicine: ${names}`,
      icon: '💊'
    });
  }

  // Show toast
  showToast(`💊 Time to take: ${names}`, 8000);

  // Vibrate
  if (navigator.vibrate) navigator.vibrate([400, 200, 400, 200, 400]);
}

function stopAlarm() {
  const audio = document.getElementById('alarmSound');
  if (audio) {
    audio.pause();
    audio.currentTime = 0;
  }
  const banner = document.getElementById('medNotification');
  if (banner) banner.classList.add('hidden');
}

/* ============================================================
   ALERT HISTORY
   ============================================================ */
function renderAlertHistory() {
  const container = document.getElementById('alertHistory');
  if (!container) return;

  if (alertHistory.length === 0) {
    container.innerHTML = '<p class="empty-note">No alerts sent yet.</p>';
    return;
  }

  container.innerHTML = alertHistory.map(a => {
    const loc = a.location
      ? `📍 Lat: ${a.location.lat}, Lon: ${a.location.lon}`
      : '📍 Location not captured';
    return `
      <div class="alert-item">
        🚨 <strong>Emergency Alert</strong><br/>
        🕑 ${escHtml(a.time)}<br/>
        ${loc}
      </div>
    `;
  }).join('');
}

/* ============================================================
   CAREGIVER & LOGIN LOGIC
   ============================================================ */
function resetCaregiverView() {
  const loginView = document.getElementById('caregiverLoginView');
  const dashView = document.getElementById('caregiverDashboardView');
  
  if (isCaregiverLoggedIn) {
    loginView.classList.add('hidden');
    dashView.classList.remove('hidden');
    renderCaregiverData();
  } else {
    loginView.classList.remove('hidden');
    dashView.classList.add('hidden');
    document.getElementById('caregiverPin').value = '';
  }
}

function loginCaregiver() {
  const pinInput = document.getElementById('caregiverPin').value;
  // Use a simple local hardcoded PIN for now (as requested by user requirements)
  if (pinInput === '1234') {
    isCaregiverLoggedIn = true;
    showToast('🔓 Caregiver unlocked!');
    resetCaregiverView();
  } else {
    showToast('❌ Incorrect PIN. Try again.');
  }
}

function logoutCaregiver() {
  isCaregiverLoggedIn = false;
  showToast('🔒 Caregiver dashboard locked.');
  resetCaregiverView();
}

function renderCaregiverData() {
  document.getElementById('cgName').value = caregiverProfile.name || '';
  document.getElementById('cgPhone').value = caregiverProfile.phone || '';
  document.getElementById('cgEmail').value = caregiverProfile.email || '';
  document.getElementById('cgEmergContact').value = caregiverProfile.emergContact || '';
  document.getElementById('cgRelation').value = caregiverProfile.relation || '';
  document.getElementById('cgAddress').value = caregiverProfile.address || '';
  document.getElementById('cgNotes').value = caregiverProfile.notes || '';
}

function saveCaregiver() {
  caregiverProfile = {
    name: document.getElementById('cgName').value.trim(),
    phone: document.getElementById('cgPhone').value.trim(),
    email: document.getElementById('cgEmail').value.trim(),
    emergContact: document.getElementById('cgEmergContact').value.trim(),
    relation: document.getElementById('cgRelation').value.trim(),
    address: document.getElementById('cgAddress').value.trim(),
    notes: document.getElementById('cgNotes').value.trim()
  };
  
  // If logged in via Firebase, save to Firestore
  if (currentUser) {
    db.collection('users').doc(currentUser.uid).collection('data').doc('caregiver')
      .set(caregiverProfile)
      .then(() => {
        // Optionally auto-lock after saving
        isCaregiverLoggedIn = false;
        resetCaregiverView();
        renderDynamicContacts(); // Update buttons immediately
        showToast('💾 Caregiver settings saved securely to Cloud!');
      })
      .catch((error) => {
        console.error("Error writing document: ", error);
        showToast('❌ Failed to save: ' + error.message);
      });
  } else {
    showToast('❌ You must be logged in to save settings.');
  }
}

/* ============================================================
   AI ASSISTANT CHATBOT LOGIC
   ============================================================ */
function handleChatEnter(e) {
  if (e.key === 'Enter') {
    e.preventDefault();
    sendChatMessage();
  }
}

async function sendChatMessage() {
  const inputEl = document.getElementById('chatInput');
  const sendBtn = document.getElementById('chatSendBtn');
  const text = inputEl.value.trim();

  if (!text) return;
  if (!geminiApiKey) {
    appendMessage('AI assistant is currently unavailable. Please check your API key.', 'error');
    return;
  }

  // Disable input & append user message
  inputEl.value = '';
  inputEl.disabled = true;
  sendBtn.disabled = true;
  appendMessage(text, 'user');

  // Append Loading indicator
  const loadingId = 'loading-' + Date.now();
  appendHTMLMessage(`<span class="typing-indicator"></span>`, 'bot', loadingId);

  // Define System Instructions for the AI
  const systemPrompt = `You are a friendly, patient, and highly accessible careX assistant.
Keep your answers very simple, concise, and easy to read.
Answer questions about staying safe, basic app usage (like SOS or medicine reminders), and general healthy habits.
CRITICAL RULE: Do NOT diagnose medical conditions or prescribe treatments. Always advise them to contact their Doctor or use the SOS button for medical emergencies.`;

  // Call Gemini API
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${geminiApiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          { role: 'user', parts: [{ text: systemPrompt + "\n\nUser Question: " + text }] }
        ]
      })
    });

    const data = await response.json();
    
    // Remove loading indicator
    document.getElementById(loadingId)?.remove();

    if (!response.ok) {
      console.error('Gemini API Error:', data);
      appendMessage('AI assistant is temporarily unavailable. Please try again later.', 'error');
    } else {
      // Parse successful response
      const botResponse = data.candidates?.[0]?.content?.parts?.[0]?.text || 'I am sorry, I am having trouble understanding right now.';
      appendMessage(botResponse, 'bot');
    }

  } catch (error) {
    console.error('Network Error:', error);
    document.getElementById(loadingId)?.remove();
    appendMessage('Network error. Please check your internet connection.', 'error');
  }

  // Re-enable input
  inputEl.disabled = false;
  sendBtn.disabled = false;
  inputEl.focus();
}

function appendMessage(text, sender) {
  const box = document.getElementById('chatHistoryBox');
  if (!box) return;

  const div = document.createElement('div');
  div.className = `chat-bubble ${sender}`;
  // Simple markdown-to-html conversion for newlines
  div.innerHTML = escHtml(text).replace(/\n/g, '<br/>');
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function appendHTMLMessage(htmlText, sender, idName) {
  const box = document.getElementById('chatHistoryBox');
  if (!box) return;

  const div = document.createElement('div');
  div.className = `chat-bubble ${sender}`;
  if (idName) div.id = idName;
  div.innerHTML = htmlText;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

/* ============================================================
   MODAL HELPERS
   ============================================================ */
function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
  document.body.style.overflow = '';
}

// Close modals on overlay click
document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', e => {
    if (e.target === overlay) {
      overlay.classList.add('hidden');
      document.body.style.overflow = '';
      clearTimeout(callTimer);
    }
  });
});

/* ============================================================
   TOAST
   ============================================================ */
let toastTimer = null;

function showToast(msg, duration = 3000) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), duration);
}

/* ============================================================
   PERSISTENCE HELPERS
   ============================================================ */
function saveMedicines() {
  localStorage.setItem('eca_medicines', JSON.stringify(medicines));
}

function saveAlerts() {
  // Keep last 20 alerts
  alertHistory = alertHistory.slice(0, 20);
  localStorage.setItem('eca_alerts', JSON.stringify(alertHistory));
}

/* ============================================================
   UTILITY
   ============================================================ */
function formatTime12(time24) {
  if (!time24) return '';
  const [hStr, mStr] = time24.split(':');
  let h = parseInt(hStr, 10);
  const m = mStr;
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ampm}`;
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const dateObj = new Date(dateStr);
  const opts = { month: 'short', day: 'numeric', year: 'numeric' };
  // E.g., Oct 24, 2026
  return dateObj.toLocaleDateString('en-US', opts);
}

function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ============================================================
   FIREBASE AUTHENTICATION & INIT
   ============================================================ */
const firebaseConfig = {
  apiKey: "AIzaSyDJVGFmJOZ31_4hh2N96E8-AVy1JOw_KHY",
  authDomain: "carex-c0cf5.firebaseapp.com",
  projectId: "carex-c0cf5",
  storageBucket: "carex-c0cf5.firebasestorage.app",
  messagingSenderId: "92529990054",
  appId: "1:92529990054:web:9eba51aff2a93a1363d767",
  measurementId: "G-X3H1WMQ2Z0"
};

// Initialize Firebase
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

// Auth State Observer
auth.onAuthStateChanged((user) => {
  const authContainer = document.getElementById('auth-container');
  const appContainer = document.getElementById('app-container');
  
  if (user) {
    currentUser = user;
    authContainer.classList.add('hidden');
    appContainer.classList.remove('hidden');
    showPage('home'); // Load default tracking page
    
    // Once authenticated, fetch from firestore
    fetchCaregiverFromFirestore();
  } else {
    currentUser = null;
    authContainer.classList.remove('hidden');
    appContainer.classList.add('hidden');
  }
});

// Auth Handlers
function handleLogin() {
  const email = document.getElementById('authEmail').value.trim();
  const password = document.getElementById('authPassword').value.trim();
  
  if (!email || !password) {
    showToast('⚠️ Please enter email and password.');
    return;
  }
  
  auth.signInWithEmailAndPassword(email, password)
    .then((userCredential) => {
      showToast('✅ Logged in successfully!');
    })
    .catch((error) => {
      showToast('❌ Login Failed: ' + error.message);
    });
}

function handleSignup() {
  const email = document.getElementById('authEmail').value.trim();
  const password = document.getElementById('authPassword').value.trim();
  
  if (!email || !password) {
    showToast('⚠️ Please enter email and password.');
    return;
  }
  
  auth.createUserWithEmailAndPassword(email, password)
    .then((userCredential) => {
      showToast('✅ Account Created Successfully!');
    })
    .catch((error) => {
      showToast('❌ Signup Failed: ' + error.message);
    });
}

function handleGoogleLogin() {
  const provider = new firebase.auth.GoogleAuthProvider();
  console.log("Triggering Google Auth Popup...");
  auth.signInWithPopup(provider)
    .then((result) => {
      showToast('✅ Logged in with Google!');
    })
    .catch((error) => {
      console.error("GOOGLE AUTH ERROR:", error.code, error.message);
      alert("Google Sign-In Error Code:\n" + error.code + "\n\nMessage:\n" + error.message);
      showToast('❌ Google Sign-In Failed');
    });
}

function handleForgotPassword(e) {
  e.preventDefault(); // prevent anchor jump
  const email = document.getElementById('authEmail').value.trim();
  
  if (!email) {
    showToast('⚠️ Please enter your email address above first.');
    return;
  }

  auth.sendPasswordResetEmail(email)
    .then(() => {
      showToast('✉️ Password reset email sent! Check your inbox.');
    })
    .catch((error) => {
      showToast('❌ Reset Error: ' + error.message);
    });
}

function handleLogout() {
  auth.signOut().then(() => {
    document.getElementById('authEmail').value = '';
    document.getElementById('authPassword').value = '';
    showToast('👋 Logged out securely.');
  }).catch((error) => {
    showToast('❌ Logout Error: ' + error.message);
  });
}

/* ============================================================
   FIRESTORE DB LOGIC
   ============================================================ */
function fetchCaregiverFromFirestore() {
  if (!currentUser) return;

  const docRef = db.collection('users').doc(currentUser.uid).collection('data').doc('caregiver');
  docRef.get().then((doc) => {
    if (doc.exists) {
      caregiverProfile = doc.data();
      // Ensure sync to all displays
      renderDynamicContacts();
    } else {
      console.log('No caregiver profile found in database.');
    }
  }).catch((error) => {
    console.error("Error getting caregiver data:", error);
  });
}

/* ============================================================
   INIT
   ============================================================ */
document.addEventListener('DOMContentLoaded', () => {
  // Render initial local data
  renderMedicineList(); // Render med page immediately too
  refreshHomeReminders();
  startMedChecker();
  renderDynamicContacts();

  // Request Notification Permission
  if (Notification && Notification.permission !== 'granted' && Notification.permission !== 'denied') {
    Notification.requestPermission();
  }

  // Display current date in header (optional, graceful)
  try {
    const now = new Date();
    const opts = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
    const dateStr = now.toLocaleDateString('en-IN', opts);
    const subtitle = document.querySelector('.app-subtitle');
    if (subtitle) subtitle.textContent = dateStr;
  } catch (_) { /* skip */ }
});
