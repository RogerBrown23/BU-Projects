// Serial port example from design pattern
// Uses ESP code in folder: serial-esp-to-node-serialport

const {SerialPort} = require('serialport')
const port = new SerialPort({ path: '\\\\.\\COM6', baudRate: 115200 });

const {ReadlineParser} = require('@serialport/parser-readline');

const fs = require('fs');
const { stringify } = require('querystring');

const parser = port.pipe(new ReadlineParser({ delimiter: '\n' }));

var inches;

// Read the port data
port.on("open", () => {
  console.log('Serial port now open');
  fs.appendFile("accelerometer_data.csv","Time,X,Y,Z,roll,pitch\n", (err) => {
  if (err) throw err;});
});
parser.on('data', data =>{
  const currentTime = new Date().toLocaleTimeString();
  fs.appendFile("accelerometer_data.csv", `${currentTime},${data}\n`, (err) => {
  if (err) throw err;});
})