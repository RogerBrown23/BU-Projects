const http = require("http");
const fs = require("fs");
const path = require("path");
const { Server } = require("socket.io");
const { SerialPort } = require("serialport");
const { ReadlineParser } = require("@serialport/parser-readline");

const PORT = 3000;
const CODE_DIR = __dirname;

// HTTP gui server
const server = http.createServer((req, res) => {
  if (req.url === "/" || req.url === "/index.html") {
    fs.readFile(path.join(CODE_DIR, "index.html"), (err, data) => {
      if (err) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        return res.end("Error loading index.html");
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(data);
    });
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
});

const io = new Server(server);

// Serial port configuration for ESP32
const port = new SerialPort({
  path: "/dev/cu.usbserial-019FD4B6",
  baudRate: 115200
});

const parser = port.pipe(new ReadlineParser({ delimiter: "\n" }));

port.on("open", () => {
  console.log("Serial port now open on /dev/cu.usbserial-019FD4B6");
});

port.on("error", (err) => {
  console.error("Serial port error:", err.message);
});

// Broadcast parsed sensor data to all connected clients
parser.on("data", (line) => {
  const text = line.toString().trim();
  console.log("[serial]", text);
  const t = Date.now();

  // LiDAR: Distance: 42 cm  |  Disp: 0 cm (pre-computed on ESP32)
  if (text.includes("lidar:")) {
    const match = text.match(/Distance:\s*(\d+)\s*cm.*Disp:\s*([-\d.]+)\s*cm/i);
    if (match) {
      const dist = Number(match[1]);
      const disp = Number(match[2]);
      console.log("[lidar] dist =", dist, "disp =", disp);
      io.emit("sensorData", { type: "lidar", t, dist, disp });
    }
    return;
  }

  // accelerometer: X, Y, Z, Roll, Pitch, DispX, DispY, DispZ, Fusion (pre-computed on ESP32)
  if (text.includes("accelerometer:")) {
    const match = text.match(
      /X:\s*([-\d.]+)\s+Y:\s*([-\d.]+)\s+Z:\s*([-\d.]+).*Roll:\s*([-\d.]+)\s+Pitch:\s*([-\d.]+)\s+deg\s+\|\s+DispX:\s*([-\d.]+)\s+DispY:\s*([-\d.]+)\s+DispZ:\s*([-\d.]+)\s+Fusion:\s*([-\d.]+)/i
    );
    if (match) {
      const [, xStr, yStr, zStr, rollStr, pitchStr, dispXStr, dispYStr, dispZStr, fusionStr] = match;
      io.emit("sensorData", {
        type: "accel",
        t,
        x: Number(xStr),
        y: Number(yStr),
        z: Number(zStr),
        roll: Number(rollStr),
        pitch: Number(pitchStr),
        dispX: Number(dispXStr),
        dispY: Number(dispYStr),
        dispZ: Number(dispZStr),
        fusionDisp: Number(fusionStr)
      });
    }
    return;
  }
});

io.on("connection", (socket) => {
  console.log("Client connected");

  socket.on("disconnect", () => {
    console.log("Client disconnected");
  });
});

server.listen(PORT, () => {
  console.log(`Listening on http://localhost:${PORT}`);
});

process.on("SIGINT", () => {
  port.close(() => process.exit());
});