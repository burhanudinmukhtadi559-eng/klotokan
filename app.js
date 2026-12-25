import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAnalytics, isSupported } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  updatePassword,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  addDoc,
  collection,
  serverTimestamp,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyD39fBZVmhu9QzCQ9-YdNU28eF2c8-kI6U",
  authDomain: "klotokan-1453d.firebaseapp.com",
  projectId: "klotokan-1453d",
  storageBucket: "klotokan-1453d.firebasestorage.app",
  messagingSenderId: "22534425364",
  appId: "1:22534425364:web:f1595ea35b6d08e9469001",
  measurementId: "G-VKF6Q1140J"
};

const app = initializeApp(firebaseConfig);
isSupported().then((ok) => {
  if (ok) getAnalytics(app);
});

const auth = getAuth(app);
const db = getFirestore(app);

let isRegisterMode = false;
let currentUser = null;
let currentPlayerName = "";
let isAdmin = false;
let coins = 0;
let taxRate = 0.03;
let betPerPick = 10;
let activeMode = "blue";
let bets = {};
let confirmedBets = {};
let dealer = { uid: null, name: "-", initial: "-", coins: 0 };
let playersList = [];
let unsubPlayer = null;
let unsubPlayersList = null;
let unsubConfig = null;
let unsubRound = null;

const el = (id) => document.getElementById(id);

function toInitials(nameOrFallback) {
  const cleaned = String(nameOrFallback || "")
    .replace(/@.*/, "")
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .trim();
  if (!cleaned) return "PL";
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getMyInitial() {
  if (!currentUser) return "PL";
  return toInitials(currentPlayerName || currentUser.displayName || currentUser.uid);
}

function isCurrentUserDealer() {
  return Boolean(currentUser && dealer.uid === currentUser.uid);
}

function canRoll() {
  return Boolean(currentUser && (isAdmin || isCurrentUserDealer()));
}

function showPage(pageId) {
  document.querySelectorAll(".page").forEach((p) => p.classList.remove("active"));
  el(pageId).classList.add("active");
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.target === pageId);
  });
}

function renderPickButtons() {
  const blueWrap = el("blue-picks");
  const redWrap = el("red-picks");
  blueWrap.innerHTML = "";
  redWrap.innerHTML = "";

  for (let i = 1; i <= 6; i++) blueWrap.appendChild(createPickBtn(i));
  for (let i = 7; i <= 12; i++) redWrap.appendChild(createPickBtn(i));
  updatePickUI();
}

function createPickBtn(face) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "pick-btn";
  btn.dataset.face = face;
  btn.innerHTML = `<img src="${face}.png" alt="Dadu ${face}" />`;
  btn.addEventListener("click", () => {
    if (isCurrentUserDealer()) {
      el("round-status").textContent = "Bandar tidak ikut memasang taruhan.";
      return;
    }
    bets[face] = (bets[face] || 0) + betPerPick;
    updatePickUI();
  });
  return btn;
}

function updatePickUI() {
  const dealerLocked = isCurrentUserDealer();
  document.querySelectorAll(".pick-btn").forEach((btn) => {
    const face = Number(btn.dataset.face);
    const isBlue = face <= 6;
    const amt = bets[face] || 0;
    btn.disabled = dealerLocked;
    btn.classList.toggle("selected", amt > 0);
    btn.classList.toggle(
      "dimmed",
      dealerLocked || (activeMode === "blue" && !isBlue) || (activeMode === "red" && isBlue)
    );
    const oldBadge = btn.querySelector(".pick-badge");
    if (oldBadge) oldBadge.remove();
    if (amt > 0) {
      const badge = document.createElement("span");
      badge.className = "pick-badge";
      badge.textContent = amt;
      btn.appendChild(badge);
    }
  });
}

function renderSeats() {
  const wrap = el("seats-grid");
  if (!wrap) return;
  wrap.innerHTML = "";

  // Bandar otomatis keluar dari daftar kursi pemasang K1..K7
  const bettors = playersList.filter((p) => p.uid !== dealer.uid);

  for (let i = 0; i < 7; i++) {
    const p = bettors[i];
    const card = document.createElement("div");
    const isMe = Boolean(p && currentUser && p.uid === currentUser.uid);
    card.className = `seat-card${isMe ? " active" : ""}`;

    if (!p) {
      card.innerHTML = `<strong>K${i + 1}</strong><span>Kosong</span>`;
    } else {
      card.innerHTML = `<strong>K${i + 1}</strong><span>${p.initial} (${p.coins})</span>`;
    }
    wrap.appendChild(card);
  }
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function renderDice(blue, redFace) {
  el("blue-dice").innerHTML = blue.map((n) => `<img src="${n}.png" alt="Biru ${n}" />`).join("");
  el("red-dice").innerHTML = `<img src="${redFace}.png" alt="Merah ${redFace}" />`;
}

function calculateRound(betsSnapshot, blue, redFace) {
  let returnedStake = 0;
  let grossProfit = 0;

  for (const [faceStr, amt] of Object.entries(betsSnapshot)) {
    const face = Number(faceStr);
    if (face >= 1 && face <= 6) {
      const matchCount = blue.filter((n) => n === face).length;
      if (matchCount > 0) {
        returnedStake += amt;
        grossProfit += amt * matchCount;
      }
    } else if (face >= 7 && face <= 12) {
      const mappedBlue = face - 6;
      const blueMatches = blue.filter((n) => n === mappedBlue).length;
      if (blueMatches > 0 && redFace === face) {
        returnedStake += amt;
        grossProfit += amt * 3 * blueMatches;
      }
    }
  }

  const tax = grossProfit > 0 ? Math.floor(grossProfit * taxRate) : 0;
  const netProfit = grossProfit - tax;
  return { returnedStake, grossProfit, tax, netProfit };
}

function syncCoinUI(value) {
  coins = value;
  el("coin-balance").textContent = coins;
  el("profile-coins").textContent = coins;
}

function updateRoleLayout() {
  const dealerMode = isCurrentUserDealer();
  if (dealerMode) {
    bets = {};
    confirmedBets = {};
  }

  const betWrap = el("betting-controls-wrap");
  const pickerBox = el("dice-picker-box");
  const confirmBtn = el("confirm-bet-btn");
  const resetBtn = el("clear-bets");

  if (betWrap) {
    betWrap.classList.remove("hidden");
    betWrap.classList.toggle("locked-panel", dealerMode);
  }
  if (pickerBox) {
    pickerBox.classList.remove("hidden");
    pickerBox.classList.toggle("locked-panel", dealerMode);
  }
  if (confirmBtn) confirmBtn.disabled = dealerMode;
  if (resetBtn) {
    resetBtn.classList.remove("hidden");
    resetBtn.disabled = dealerMode;
  }

  document.querySelectorAll(".mode-tab, .chip").forEach((ctrl) => {
    ctrl.disabled = dealerMode;
  });

  updatePickUI();

  if (dealerMode) {
    el("round-status").textContent = "Mode Bandar: panel taruhan dikunci, silakan kocok batok.";
  }
}

function updateDealerUI() {
  const isMeDealer = isCurrentUserDealer();
  const canDealerRoll = canRoll();

  const badgeEl = el("dealer-badge");
  if (badgeEl) {
    badgeEl.textContent = dealer.uid
      ? `BANDAR ${dealer.initial} (${dealer.coins})${isMeDealer ? " • KAMU" : ""}`
      : "BANDAR -";
  }

  const taxLabel = el("tax-label");
  if (taxLabel) taxLabel.textContent = `Pajak ${Math.round(taxRate * 100)}%`;

  const rollBtn = el("roll-btn");
  if (rollBtn) {
    rollBtn.classList.toggle("hidden", !canDealerRoll);
    rollBtn.disabled = !canDealerRoll;
  }

  updateRoleLayout();
  renderSeats();
}

function updateProfileDisplay() {
  if (!currentUser) return;
  const init = getMyInitial();
  const roleTag = isCurrentUserDealer() ? "Bandar" : (isAdmin ? "Admin" : "Pemain");
  el("profile-email").textContent = `ID: ${init} • ${roleTag}`;
}

el("toggle-auth-mode").addEventListener("click", () => {
  isRegisterMode = !isRegisterMode;
  el("register-name-group").classList.toggle("hidden", !isRegisterMode);
  el("auth-name").required = isRegisterMode;
  el("auth-title").textContent = isRegisterMode ? "Daftar Akun Baru" : "Masuk Akun";
  el("auth-submit").textContent = isRegisterMode ? "Daftar (Bonus 100 Koin)" : "Masuk";
  el("toggle-auth-mode").textContent = isRegisterMode
    ? "Sudah punya akun? Masuk"
    : "Belum punya akun? Daftar";
  el("auth-message").textContent = "";
});

el("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = el("auth-name").value.trim();
  const email = el("auth-email").value.trim();
  const pass = el("auth-password").value;
  el("auth-message").textContent = "Memproses...";

  try {
    if (isRegisterMode) {
      if (name.length < 2) {
        el("auth-message").textContent = "Isi nama minimal 2 karakter.";
        return;
      }
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      await updateProfile(cred.user, { displayName: name });
      currentPlayerName = name;
     try {
        await setDoc(doc(db, "players", cred.user.uid), {
          name,
          initial: toInitials(name),
          coins: 100,
          currentBet: 0,
          createdAt: serverTimestamp()
        });
      } catch (err) {
        el("auth-message").textContent =
          `Akun dibuat, tapi profil koin gagal dicatat otomatis: ${err.code || err.message}`;
      }
    } else {
      await signInWithEmailAndPassword(auth, email, pass);
    }
    el("auth-message").textContent = "";
  } catch (err) {
    const code = err?.code || "";
    if (code === "auth/invalid-credential" || code === "auth/user-not-found" || code === "auth/wrong-password") {
      el("auth-message").textContent = "Email atau password salah, atau akun belum terdaftar.";
    } else if (code === "auth/email-already-in-use") {
      el("auth-message").textContent = "Email sudah terdaftar, silakan klik Masuk.";
    } else {
      el("auth-message").textContent = `${code || "Error"}: ${err.message}`;
    }
  }
});

function cleanupListeners() {
  if (unsubPlayer) { unsubPlayer(); unsubPlayer = null; }
  if (unsubPlayersList) { unsubPlayersList(); unsubPlayersList = null; }
  if (unsubConfig) { unsubConfig(); unsubConfig = null; }
  if (unsubRound) { unsubRound(); unsubRound = null; }
}

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  currentPlayerName = user?.displayName || "";
  isAdmin = false;
  cleanupListeners();

  if (!user) {
    el("bottom-nav").classList.add("hidden");
    showPage("page-login");
    return;
  }

  try {
    const adminSnap = await getDoc(doc(db, "ronda_admins", user.uid));
    isAdmin = adminSnap.exists();
  } catch {
    isAdmin = false;
  }

  unsubConfig = onSnapshot(doc(db, "game_config", "main"), (snap) => {
    if (snap.exists() && typeof snap.data()?.taxRate === "number") {
      taxRate = snap.data().taxRate;
    }
    updateDealerUI();
  }, () => {});

  unsubPlayer = onSnapshot(doc(db, "players", user.uid), (snap) => {
    const data = snap.exists() ? snap.data() : {};
    if (data.name) currentPlayerName = data.name;
    syncCoinUI(data.coins ?? 100);
    updateProfileDisplay();
  }, () => {
    syncCoinUI(coins || 100);
    updateProfileDisplay();
  });

  unsubPlayersList = onSnapshot(collection(db, "players"), (snap) => {
    const arr = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data() || {};
      const displayName = d.name || d.displayName || docSnap.id.slice(0, 6);
      arr.push({
        uid: docSnap.id,
        name: displayName,
        initial: d.initial || toInitials(displayName),
        coins: Number(d.coins ?? 0)
      });
    });
    arr.sort((a, b) => b.coins - a.coins);
    playersList = arr;

    const top = arr[0];
    dealer = top
      ? { uid: top.uid, name: top.name, initial: top.initial, coins: top.coins }
      : {
          uid: user.uid,
          name: currentPlayerName || "Pemain",
          initial: getMyInitial(),
          coins
        };

    updateProfileDisplay();
    updateDealerUI();
  }, () => {
    const fallbackInit = getMyInitial();
    playersList = [{ uid: user.uid, name: fallbackInit, initial: fallbackInit, coins }];
    dealer = { uid: user.uid, name: fallbackInit, initial: fallbackInit, coins };
    updateProfileDisplay();
    updateDealerUI();
  });

  unsubRound = onSnapshot(doc(db, "rooms", "main", "rounds", "latest"), (snap) => {
    if (!snap.exists()) return;
    const d = snap.data();
    if (Array.isArray(d.blue) && d.blue.length === 3 && typeof d.red === "number") {
      renderDice(d.blue, d.red);
      const text = `Biru [${d.blue.join(",")}] • Merah [${d.red}]`;
      el("round-status").textContent = `Ronde sinkron • ${text}`;
      el("round-log").textContent = text;
    }
  }, () => {});

  updateProfileDisplay();
  el("bottom-nav").classList.remove("hidden");
  showPage("page-game");
  updateDealerUI();
});

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => showPage(btn.dataset.target));
});
el("top-profile-btn").addEventListener("click", () => showPage("page-profile"));
el("top-logout-btn").addEventListener("click", async () => { await signOut(auth); });

document.querySelectorAll(".mode-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    if (isCurrentUserDealer()) return;
    document.querySelectorAll(".mode-tab").forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    activeMode = tab.dataset.mode;
    updatePickUI();
  });
});

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    if (isCurrentUserDealer()) return;
    document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    betPerPick = Number(chip.dataset.bet);
  });
});

el("confirm-bet-btn").addEventListener("click", () => {
  if (isCurrentUserDealer()) {
    el("round-status").textContent = "Bandar tidak ikut memasang taruhan.";
    return;
  }
  const total = Object.values(bets).reduce((a, b) => a + b, 0);
  if (total <= 0) {
    el("round-status").textContent = "Pilih dadu dulu sebelum konfirmasi.";
    return;
  }
  if (total > coins) {
    el("round-status").textContent = "Koin tidak cukup. Minta ke admin di Profil.";
    return;
  }
  confirmedBets = { ...bets };
  el("round-status").textContent = `Taruhan terkonfirmasi: ${total} koin.`;
});

el("clear-bets").addEventListener("click", () => {
  if (isCurrentUserDealer()) return;
  bets = {};
  confirmedBets = {};
  updatePickUI();
  el("round-status").textContent = "Taruhan direset.";
});

el("roll-btn").addEventListener("click", async () => {
  if (!currentUser) return;
  if (!canRoll()) {
    el("round-status").textContent = "Hanya bandar yang boleh mengocok batok.";
    return;
  }

  const activeBets = isCurrentUserDealer()
    ? {}
    : (Object.keys(confirmedBets).length ? { ...confirmedBets } : { ...bets });
  const totalBet = Object.values(activeBets).reduce((a, b) => a + b, 0);

  const cover = el("batok-cover");
  const rollBtn = el("roll-btn");
  cover.classList.remove("open");
  cover.classList.add("shaking");
  rollBtn.disabled = true;

  await new Promise((r) => setTimeout(r, 900));

  const blue = [randInt(1, 6), randInt(1, 6), randInt(1, 6)];
  const redFace = randInt(7, 12);
  renderDice(blue, redFace);

  cover.classList.remove("shaking");
  cover.classList.add("open");

  const { grossProfit, tax, netProfit } = calculateRound(activeBets, blue, redFace);

  if (isAdmin) {
    try {
      await setDoc(doc(db, "rooms", "main", "rounds", "latest"), {
        blue,
        red: redFace,
        dealerUid: dealer.uid || currentUser.uid,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch {}
  }

  const summary = totalBet > 0
    ? `Biru [${blue.join(",")}] • Merah [${redFace}] | Estimasi profit ${grossProfit}, pajak ${tax}, bersih +${netProfit}`
    : `Biru [${blue.join(",")}] • Merah [${redFace}] | Ronde dibuka oleh bandar ${dealer.initial}.`;

  el("round-status").textContent = summary;
  el("round-log").textContent = summary;

  bets = {};
  confirmedBets = {};
  updatePickUI();
  rollBtn.disabled = !canRoll();
});

el("request-coins-btn").addEventListener("click", async () => {
  if (!currentUser) return;
  const amount = Math.max(10, Math.min(500, Number(el("request-amount").value) || 100));
  try {
    await addDoc(collection(db, "coin_requests"), {
      uid: currentUser.uid,
      requesterInitial: getMyInitial(),
      amount,
      status: "pending",
      createdAt: serverTimestamp()
    });
    el("request-status").textContent = `Permintaan ${amount} koin terkirim ke admin.`;
  } catch (err) {
    el("request-status").textContent = `Ditolak rules: ${err.message}`;
  }
});

el("change-password-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const newPass = el("new-password").value;
  if (!currentUser || newPass.length < 6) {
    el("password-status").textContent = "Password minimal 6 karakter.";
    return;
  }
  try {
    await updatePassword(currentUser, newPass);
    el("new-password").value = "";
    el("password-status").textContent = "Password berhasil diperbarui.";
  } catch {
    el("password-status").textContent = "Login ulang dulu jika diminta Firebase, lalu coba lagi.";
  }
});

el("logout-btn").addEventListener("click", async () => {
  await signOut(auth);
});

renderPickButtons();
renderSeats();