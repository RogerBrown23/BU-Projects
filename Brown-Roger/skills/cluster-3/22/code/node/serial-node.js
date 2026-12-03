const {SerialPort} = require('serialport')
const port = new SerialPort({ path: '\\\\.\\COM3', baudRate: 115200 });

const {ReadlineParser} = require('@serialport/parser-readline');

const fs = require('fs');
const { stringify } = require('querystring');

const parser = port.pipe(new ReadlineParser({ delimiter: '\n' }));

var inches;

// Read the port data
port.on("open", () => {
  console.log('Serial port now open');
  fs.appendFile("data.csv","Time,X,Y,Z,distance\n", (err) => {
  if (err) throw err;});
});
parser.on('data', data =>{
  const currentTime = new Date().toLocaleTimeString();
  fs.appendFile("data.csv", `${currentTime},${data}\n`, (err) => {
  if (err) throw err;});
})