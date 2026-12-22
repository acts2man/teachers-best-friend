// Voices a line one sentence at a time (2026-12-17, owner: the energy sagged across long lines, and "And so…"
// came out as a sigh). For each line of a tutorial that has `parts`, every part is made in every delivery listed
// in `partVoice` (TAKES takes each), the liveliest take of each part is kept by pick-parts.py, and the parts are
// joined with a short gap into audio/<name>/NN.wav, the same file voice.cjs would write.
//   node voice-parts.cjs film [id,id…]
// Cartesia's key: as in voice.cjs (the session's network proxy adds it; CARTESIA_API_KEY on your own computer).
const fs = require('fs'); const path = require('path'); const { spawnSync, execFileSync } = require('child_process');
const tut = require('./' + (process.argv[2] || 'film') + '.cjs');
const only = (process.argv[3] || '').split(',').filter(Boolean);
const VOICE = '30894953-bcce-41fe-892c-15ce19c843ff'; // Parker
const TAKES = Number(process.env.TAKES || 3);
const AUD = path.join(__dirname, 'audio', tut.name);
tut.lines.forEach((l, i) => {
  if (!l.parts || (only.length && !only.includes(l.id))) return;
  const n = String(i + 1).padStart(2, '0'); const dir = path.join(AUD, 'parts', n); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  l.parts.forEach((say, p) => (l.partVoice || [{}]).forEach((V, v) => { for (let k = 1; k <= TAKES; k++) {
    const f = path.join(dir, `p${p + 1}-v${v + 1}-t${k}.wav`);
    const gc = { ...(V.emotion ? { emotion: V.emotion } : {}), ...(V.speed ? { speed: V.speed } : {}) };
    const body = JSON.stringify({ model_id: 'sonic-latest', transcript: say, voice: { mode: 'id', id: VOICE }, language: 'en', output_format: { container: 'wav', encoding: 'pcm_s16le', sample_rate: 44100 }, generation_config: gc });
    const r = spawnSync('curl', ['-sS', '-o', f, '-w', '%{http_code}', '-X', 'POST', 'https://api.cartesia.ai/tts/bytes', '-H', 'Cartesia-Version: 2025-04-16',
      '-H', `X-API-Key: ${process.env.CARTESIA_API_KEY || 'set-by-proxy'}`, '-H', 'Content-Type: application/json', '--data-binary', '@-'], { input: body });
    if (r.stdout.toString().trim() !== '200') { console.error(`${l.id} part ${p + 1}: HTTP ${r.stdout} ${fs.existsSync(f) ? fs.readFileSync(f, 'utf8').slice(0, 200) : ''}`); process.exit(1); }
  } }));
  execFileSync(process.env.TUT_PYTHON || 'python3', [path.join(__dirname, 'pick-parts.py'), dir, String(l.parts.length), String(l.gap ?? 0.22), path.join(AUD, n + '.wav')], { stdio: 'inherit' });
});
