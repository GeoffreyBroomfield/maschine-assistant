#!/usr/bin/env node
// Receive the Maschine+ Tap plug-in stream.
// usage: node tap-receiver.js <seconds> <out.wav> [port]
// Wire format: "MTAP" header (seq, firstFrame, sampleRate, channels, frames) + float32 LE
// interleaved stereo frames. Writes 32-bit float WAV.

const dgram = require('dgram');
const fs = require('fs');

const secs = parseFloat(process.argv[2] || '6');
const out = process.argv[3] || 'tap.wav';
const port = parseInt(process.argv[4] || '30193', 10);

const packets = [];
let sampleRate = 48000;
let bad = 0, dupes = 0, ooo = 0, expectedSeq = null;
const seen = new Set();

const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
sock.on('error', (e) => { console.error('socket:', e.message); process.exit(1); });
sock.on('message', (msg) => {
  if (msg.length < 20 || msg.toString('ascii', 0, 4) !== 'MTAP') { bad++; return; }
  const seq = msg.readUInt32LE(4);
  const first = msg.readUInt32LE(8);
  const sr = msg.readUInt32LE(12);
  const ch = msg.readUInt16LE(16);
  const frames = msg.readUInt16LE(18);
  if (ch !== 2 || msg.length !== 20 + frames * ch * 4) { bad++; return; }
  sampleRate = sr;
  if (seen.has(seq)) { dupes++; return; }
  seen.add(seq);
  if (expectedSeq !== null && seq > expectedSeq) { /* gap; counted below from frame positions */ }
  if (expectedSeq !== null && seq < expectedSeq) ooo++;
  expectedSeq = seq + 1;
  packets.push({ first, frames, data: Buffer.from(msg.subarray(20)) });
});

sock.bind(port, '0.0.0.0', () => {
  console.log(`listening on udp ${port}; recording ${secs}s -> ${out}`);
});

let done = false;
process.on('SIGINT', finish);
setTimeout(finish, secs * 1000);

function finish() {
  if (done) return; done = true;
  sock.close();
  if (packets.length === 0) { console.error('no packets received'); process.exit(1); }
  packets.sort((a, b) => a.first - b.first);
  const base = packets[0].first;
  let missing = 0, prevEnd = base;
  for (const p of packets) {
    if (p.first > prevEnd) missing += p.first - prevEnd;
    prevEnd = Math.max(prevEnd, p.first + p.frames);
  }
  const total = prevEnd - base;
  const frames = new Float32Array(total * 2);
  for (const p of packets) {
    const src = new Float32Array(p.data.buffer, p.data.byteOffset, p.frames * 2);
    frames.set(src, (p.first - base) * 2);
  }
  const dataBytes = frames.length * 4;
  const fm = Buffer.alloc(18);
  fm.writeUInt16LE(3, 0); fm.writeUInt16LE(2, 2); fm.writeUInt32LE(sampleRate, 4);
  fm.writeUInt32LE(sampleRate * 8, 8); fm.writeUInt16LE(8, 12); fm.writeUInt16LE(32, 14); fm.writeUInt16LE(0, 16);
  const fact = Buffer.alloc(12); fact.write('fact', 0); fact.writeUInt32LE(4, 4); fact.writeUInt32LE(total, 8);
  const hdr = Buffer.alloc(12); hdr.write('RIFF', 0); hdr.writeUInt32LE(50 + dataBytes, 4); hdr.write('WAVE', 8);
  const fmt = Buffer.alloc(26); fmt.write('fmt ', 0); fmt.writeUInt32LE(18, 4); fm.copy(fmt, 8);
  const dataHdr = Buffer.alloc(8); dataHdr.write('data', 0); dataHdr.writeUInt32LE(dataBytes, 4);
  fs.writeFileSync(out, Buffer.concat([hdr, fmt, fact, dataHdr, Buffer.from(frames.buffer)]));
  console.log(`packets=${packets.length} frames=${total} seconds=${(total / sampleRate).toFixed(2)} rate=${sampleRate} missingFrames=${missing} badPackets=${bad} dupes=${dupes} outOfOrder=${ooo}`);
  console.log(`wrote ${out}`);
  process.exit(0);
}
