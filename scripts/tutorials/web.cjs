// The web copy of a finished tutorial (2026-12-20): node web.cjs <tutorial> <web name>
// → public/tutorials/<web name>.mp4 (CRF 23, faststart), .vtt (one cue per sentence when the tutorial was voiced a
// sentence at a time, else one per line) and -poster.jpg (the title card).
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const tut = require('./' + process.argv[2] + '.cjs'); const WEB = process.argv[3];
const OUT = path.join(__dirname, 'out', tut.name), AUD = path.join(__dirname, 'audio', tut.name), web = path.join(__dirname, '../../public/tutorials');
const { timeline } = JSON.parse(fs.readFileSync(path.join(OUT, 'timeline.json'), 'utf8')); const INTRO = 3.2;
const ts = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), se = (s % 60).toFixed(3).padStart(6, '0'); return `${h ? String(h).padStart(2, '0') + ':' : ''}${String(m).padStart(2, '0')}:${se}`; };
fs.mkdirSync(web, { recursive: true });
let vtt = 'WEBVTT\n';
timeline.filter((s) => s.say).forEach((s) => {
  const step = tut.steps[s.i]; const j = path.join(AUD, String(s.i + 1).padStart(2, '0') + '.json'); let t = INTRO + s.start;
  if (step.caps && fs.existsSync(j)) { const { parts, gap } = JSON.parse(fs.readFileSync(j, 'utf8'));
    parts.forEach((d, k) => { vtt += `\n${ts(t)} --> ${ts(t + d)}\n${step.caps[k]}\n`; t += d + gap; }); }
  else vtt += `\n${ts(t)} --> ${ts(t + s.dur)}\n${s.say}\n`;
});
fs.writeFileSync(path.join(web, WEB + '.vtt'), vtt);
const ff = (a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { stdio: 'inherit' });
ff(['-i', path.join(OUT, tut.name + '.mp4'), '-map', '0:v', '-map', '0:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', path.join(web, WEB + '.mp4')]);
ff(['-i', path.join(OUT, 'card-start.jpg'), '-vf', 'scale=1280:-2', '-q:v', '4', path.join(web, WEB + '-poster.jpg')]);
console.log(fs.readdirSync(web).filter((f) => f.startsWith(WEB)).map((f) => `${f} ${(fs.statSync(path.join(web, f)).size / 1e6).toFixed(1)} MB`).join('\n'));
