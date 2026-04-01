const MODEL_URL = "./models";
const DETECTION_INTERVAL_MS = 1000;
const REQUIRED_SCAN_SECONDS = 5;

const state = {
  stream: null,
  timer: null,
  startTime: null,
  samples: [],
  selectedPlaylistId: null,
  modelsReady: false,
};

// Built-in playlists so user does NOT need to provide API keys/token.
const moodLibrary = {
  happy: {
    playlistId: "37i9dQZF1DX0XUfTFmNBRM",
    songs: [
      { title: "Kesariya", artist: "Arijit Singh" },
      { title: "Ilahi", artist: "Arijit Singh" },
      { title: "Blinding Lights", artist: "The Weeknd" },
      { title: "Levitating", artist: "Dua Lipa" },
    ],
  },
  sad: {
    playlistId: "37i9dQZF1DX7qK8ma5wgG1",
    songs: [
      { title: "Channa Mereya", artist: "Arijit Singh" },
      { title: "Agar Tum Saath Ho", artist: "Alka Yagnik, Arijit Singh" },
      { title: "Someone Like You", artist: "Adele" },
      { title: "Let Her Go", artist: "Passenger" },
    ],
  },
  angry: {
    playlistId: "37i9dQZF1DWY3PJWG3ogmJ",
    songs: [
      { title: "Sultan (Title Track)", artist: "Sukhwinder Singh" },
      { title: "Zinda", artist: "Siddharth Mahadevan" },
      { title: "Believer", artist: "Imagine Dragons" },
      { title: "Till I Collapse", artist: "Eminem" },
    ],
  },
  surprised: {
    playlistId: "37i9dQZF1DX4fpCWaHOned",
    songs: [
      { title: "Malang", artist: "Ved Sharma" },
      { title: "Ghungroo", artist: "Arijit Singh, Shilpa Rao" },
      { title: "Titanium", artist: "David Guetta ft. Sia" },
      { title: "Animals", artist: "Martin Garrix" },
    ],
  },
  neutral: {
    playlistId: "37i9dQZF1DX3rxVfibe1L0",
    songs: [
      { title: "Raatan Lambiyan", artist: "Jubin Nautiyal, Asees Kaur" },
      { title: "Kho Gaye Hum Kahan", artist: "Jasleen Royal" },
      { title: "Sunflower", artist: "Post Malone, Swae Lee" },
      { title: "Perfect", artist: "Ed Sheeran" },
    ],
  },
};

const ui = {
  webcam: document.getElementById("webcam"),
  overlay: document.getElementById("overlay"),
  startButton: document.getElementById("startButton"),
  stopButton: document.getElementById("stopButton"),
  cameraStatus: document.getElementById("cameraStatus"),
  scanTimer: document.getElementById("scanTimer"),
  emotionDisplay: document.getElementById("emotionDisplay"),
  confidenceDisplay: document.getElementById("confidenceDisplay"),
  spotifyEmbed: document.getElementById("spotifyEmbed"),
  openSpotify: document.getElementById("openSpotify"),
  historyList: document.getElementById("historyList"),
  songCards: document.getElementById("songCards"),
  loadingOverlay: document.getElementById("loadingOverlay"),
  errorBox: document.getElementById("errorBox"),
};

init();

async function init() {
  ui.startButton.addEventListener("click", startCameraAndScan);
  ui.stopButton.addEventListener("click", stopCamera);
  ui.openSpotify.addEventListener("click", openCurrentPlaylist);

  renderHistory();
  await loadModels();
}

async function loadModels() {
  try {
    ui.loadingOverlay.classList.add("visible");
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
    ]);

    state.modelsReady = true;
    ui.cameraStatus.textContent = "Models ready. Start scan to detect mood for 5 seconds.";
  } catch (error) {
    showError("Cannot load face-api models. Place required files inside /models.");
  } finally {
    ui.loadingOverlay.classList.remove("visible");
  }
}

async function startCameraAndScan() {
  clearError();

  if (!state.modelsReady) {
    showError("Models are still loading.");
    return;
  }

  try {
    state.stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    ui.webcam.srcObject = state.stream;
    await ui.webcam.play();

    ui.overlay.width = ui.webcam.videoWidth;
    ui.overlay.height = ui.webcam.videoHeight;

    state.samples = [];
    state.startTime = Date.now();

    ui.startButton.disabled = true;
    ui.stopButton.disabled = false;
    ui.cameraStatus.textContent = "Scanning mood for 5 seconds...";

    state.timer = setInterval(scanFrame, DETECTION_INTERVAL_MS);
    scanFrame();
  } catch (error) {
    showError("Camera permission denied or webcam not available.");
  }
}

function stopCamera() {
  if (state.timer) {
    clearInterval(state.timer);
    state.timer = null;
  }

  if (state.stream) {
    state.stream.getTracks().forEach((track) => track.stop());
    state.stream = null;
  }

  ui.webcam.srcObject = null;
  ui.startButton.disabled = false;
  ui.stopButton.disabled = true;
}

async function scanFrame() {
  if (!state.stream) return;

  const elapsed = Math.floor((Date.now() - state.startTime) / 1000);
  const left = Math.max(0, REQUIRED_SCAN_SECONDS - elapsed);
  ui.scanTimer.textContent = `Scan Time: ${left}s left`;

  const result = await faceapi
    .detectSingleFace(ui.webcam, new faceapi.TinyFaceDetectorOptions({ inputSize: 320 }))
    .withFaceExpressions();

  const ctx = ui.overlay.getContext("2d");
  ctx.clearRect(0, 0, ui.overlay.width, ui.overlay.height);

  if (result) {
    const dims = faceapi.matchDimensions(ui.overlay, ui.webcam, true);
    const resized = faceapi.resizeResults(result, dims);
    faceapi.draw.drawDetections(ui.overlay, resized);

    state.samples.push(result.expressions);
  }

  if (elapsed >= REQUIRED_SCAN_SECONDS) {
    finishScan();
  }
}

function finishScan() {
  stopCamera();

  if (!state.samples.length) {
    ui.cameraStatus.textContent = "No face detected in 5 seconds. Please try again.";
    return;
  }

  const { emotion, confidence } = aggregatedMood(state.samples);
  ui.emotionDisplay.textContent = emotion.toUpperCase();
  ui.confidenceDisplay.textContent = `Confidence: ${(confidence * 100).toFixed(1)}%`;
  ui.cameraStatus.textContent = `Scan complete after 5s: ${emotion.toUpperCase()}. Camera auto-stopped.`;
  ui.scanTimer.textContent = "Scan Time: done";

  renderSongs(emotion);
  applyPlaylist(emotion);
  saveHistory(emotion, confidence);
}

function aggregatedMood(sampleExpressions) {
  const candidates = ["happy", "sad", "angry", "surprised", "neutral"];
  const totals = { happy: 0, sad: 0, angry: 0, surprised: 0, neutral: 0 };

  sampleExpressions.forEach((exp) => {
    candidates.forEach((mood) => {
      totals[mood] += exp[mood] || 0;
    });
  });

  let emotion = "neutral";
  let score = -1;

  candidates.forEach((mood) => {
    if (totals[mood] > score) {
      emotion = mood;
      score = totals[mood];
    }
  });

  const avgConfidence = score / sampleExpressions.length;
  return { emotion, confidence: avgConfidence };
}

function applyPlaylist(emotion) {
  const config = moodLibrary[emotion] || moodLibrary.neutral;
  state.selectedPlaylistId = config.playlistId;
  ui.spotifyEmbed.src = `https://open.spotify.com/embed/playlist/${config.playlistId}`;
}

function renderSongs(emotion) {
  const config = moodLibrary[emotion] || moodLibrary.neutral;
  ui.songCards.innerHTML = "";

  config.songs.forEach((song, i) => {
    const card = document.createElement("article");
    card.className = "song-card";
    card.style.animationDelay = `${i * 0.07}s`;
    card.innerHTML = `<p><strong>${song.title}</strong></p><p class="artist">${song.artist}</p>`;
    ui.songCards.appendChild(card);
  });
}

function openCurrentPlaylist() {
  if (!state.selectedPlaylistId) {
    showError("No playlist selected yet. Please run mood scan first.");
    return;
  }

  window.open(`https://open.spotify.com/playlist/${state.selectedPlaylistId}`, "_blank");
}

function saveHistory(emotion, confidence) {
  const all = JSON.parse(localStorage.getItem("moodHistory") || "[]");
  all.unshift({
    emotion,
    confidence: (confidence * 100).toFixed(1),
    time: new Date().toISOString(),
  });

  localStorage.setItem("moodHistory", JSON.stringify(all.slice(0, 10)));
  renderHistory();
}

function renderHistory() {
  const history = JSON.parse(localStorage.getItem("moodHistory") || "[]");
  ui.historyList.innerHTML = "";

  if (!history.length) {
    const li = document.createElement("li");
    li.textContent = "No mood scans yet.";
    ui.historyList.appendChild(li);
    return;
  }

  history.forEach((item) => {
    const li = document.createElement("li");
    li.textContent = `${item.emotion.toUpperCase()} • ${item.confidence}% • ${new Date(item.time).toLocaleString()}`;
    ui.historyList.appendChild(li);
  });
}

function showError(message) {
  ui.errorBox.textContent = message;
  ui.errorBox.classList.remove("hidden");
}

function clearError() {
  ui.errorBox.textContent = "";
  ui.errorBox.classList.add("hidden");
}
