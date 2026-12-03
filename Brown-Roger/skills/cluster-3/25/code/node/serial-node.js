const http = require("http");
const fs = require("fs");
const path = require("path");
const { Server } = require("socket.io");
const dgram = require("dgram");
const { LABELS } = require("./ml/config");
const { LiveClassifier } = require("./ml/live-classifier");

const PORT = 3000;
const UDP_PORT = 3333;
const UDP_HOST = "0.0.0.0";
const DATA_FILE = path.join(__dirname, "dataset.csv");

let isRecording = false;
let currentActivity = "stationary";
let csvHeaderWritten = false;
let liveClassifier = null;

function ensureCsvHeader() {
  if (csvHeaderWritten) return;
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, "Time,X,Y,Z,Activity\n");
  }
  csvHeaderWritten = true;
}

function appendSampleToCsv(payload) {
  ensureCsvHeader();
  const timestamp = new Date().toISOString();
  const row = `${timestamp},${payload.x},${payload.y},${payload.z},${currentActivity}\n`;
  fs.appendFile(DATA_FILE, row, (err) => {
    if (err) console.log("Failed to append CSV row:", err);
  });
}

function parseAccelMessage(message) {
  const text = message.toString().trim();
  if (!text) return null;

  const parts = text.includes(",")
    ? text.split(",").map((p) => p.trim())
    : text.split(/\s+/).map((p) => p.trim());
  if (parts.length < 3) return null;

  const x = parseFloat(parts[0]);
  const y = parseFloat(parts[1]);
  const z = parseFloat(parts[2]);
  if (![x, y, z].every(Number.isFinite)) return null;
  return { x, y, z };
}

async function initClassifier() {
  try {
    const classifier = new LiveClassifier({
      modelDir: path.join(__dirname, "ml", "artifacts")
    });
    await classifier.init();
    liveClassifier = classifier;
    console.log("Live classifier loaded from ./ml/artifacts");
  } catch (error) {
    console.log("Live classifier not loaded yet:", error.message);
  }
}

const server = http.createServer((req, res) => {
  if (req.url === "/" || req.url === "/index.html") {
    fs.readFile(path.join(__dirname, "index.html"), (err, data) => {
      if (err) { res.writeHead(500); return res.end("Error"); }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(data);
    });
    return;
  }
  if (req.url.startsWith("/activity")) {
    const label = new URL(req.url, "http://localhost").searchParams.get("label");
    if (!label || !LABELS.includes(label)) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: `Invalid label. Use one of: ${LABELS.join(", ")}` }));
      return;
    }
    currentActivity = label;
    console.log("Current activity label:", currentActivity);
    io.emit("recordingState", { isRecording, currentActivity });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, currentActivity }));
    return;
  }
  if (req.url.startsWith('/recording')) {
    const state = new URL(req.url, 'http://localhost').searchParams.get('state');
    isRecording = state === 'true';
    console.log('Recording:', isRecording);
    io.emit("recordingState", { isRecording, currentActivity });
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true, isRecording, currentActivity }));
    return;
  }
  res.writeHead(404);
  res.end("Not found");
});

const io = new Server(server);

// UDP socket setup
const udpServer = dgram.createSocket('udp4');

udpServer.on('listening', function () {
  var address = udpServer.address();
  console.log('UDP Server listening on ' + address.address + ":" + address.port);
});

udpServer.on("message", async function (message, remote) {
  const parsed = parseAccelMessage(message);
  if (parsed) {
    const payload = {
      time: new Date().toLocaleTimeString(),
      x: parsed.x,
      y: parsed.y,
      z: parsed.z
    };

    io.emit("sensorData", payload);
    if (isRecording) {
      appendSampleToCsv(payload);
    }

    if (liveClassifier) {
      try {
        const prediction = await liveClassifier.pushSample([payload.x, payload.y, payload.z]);
        if (prediction) {
          io.emit("prediction", prediction);
        }
      } catch (error) {
        console.log("Prediction error:", error.message);
      }
    }
  }

  // Acknowledge receipt.
  udpServer.send("Ok!", remote.port, remote.address, function(error) {
    if (error) console.log('Send error!');
  });
});

udpServer.bind(UDP_PORT, UDP_HOST);
ensureCsvHeader();

io.on("connection", (socket) => {
  socket.emit("recordingState", { isRecording, currentActivity });
});

initClassifier();
server.listen(PORT, () => console.log(`http://localhost:${PORT}`));