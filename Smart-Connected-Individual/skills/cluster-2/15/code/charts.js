const http = require("http");
const fs = require("fs");
const path = require("path");
const { Server } = require("socket.io");

const PORT = 3000;
const CODE_DIR = __dirname;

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

io.on("connection", (socket) => {
  fs.readFile('stocks.csv', 'utf8', (err, data) => {
  if (err) {
    console.error(err);
    return;
  }
  socket.emit("stocks",format_data(data));
});
})

function format_data(data){
  formatted = [];
  lines = data.split('\n')
  for(var i = 1; i < lines.length-1 ;i++){
    line = lines[i].split(',')
    formatted.push({symbol: line[1], point: {x: parseInt(line[0]), y: parseInt(line[2])}})
    console.log(formatted[i-1])
  }
  return formatted
}

server.listen(PORT, () => {
  console.log(`Listening on http://localhost:${PORT}`);
});