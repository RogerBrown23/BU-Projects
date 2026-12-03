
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
  path: "\\\\.\\COM3",
  baudRate: 115200
});

const parser = port.pipe(new ReadlineParser({ delimiter: "\n" }));

port.on("open", () => {
  console.log("Serial port now open on \\\\.\\COM3");

  fs.appendFile("data.csv","Time,X,Y,Z,distance\n", (err) => {
    if (err) throw err;});
});

port.on("error", (err) => {
  console.error("Serial port error:", err.message);
});

// Broadcast parsed sensor data to all connected clients
parser.on("data", (line) => {
  const text = line.toString().trim();
  const t = Date.now();

  const match = text.match(/^(-?\d+\.?\d*),\s*(-?\d+\.?\d*),\s*(-?\d+\.?\d*),\s*(\d+)$/);

  fs.appendFile("data.csv",`${new Date(t).toISOString()},${text}\n`, (err) => {
    if (err) throw err;});

  io.emit("sensorData", {
    t,
    x: Number(match[1]),
    y: Number(match[2]),
    z: Number(match[3]),
    d: Number(match[4]),
  });
  return;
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
