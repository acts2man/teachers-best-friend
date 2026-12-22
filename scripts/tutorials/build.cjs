// Puts a recorded tutorial together: node build.cjs guided
// Title card, the screen recording, end card; Parker's clips laid at each step's start;
// captions as a separate .srt and as a soft track. With no audio yet it makes a silent
// draft with the narration burned in as captions, to check pacing.
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const tut = require('./' + (process.argv[2] || 'guided') + '.cjs');
const OUT = path.join(__dirname, 'out', tut.name); const AUD = path.join(__dirname, 'audio', tut.name);
const { end, timeline, frames } = JSON.parse(fs.readFileSync(path.join(OUT, 'timeline.json'), 'utf8'));
const INTRO = 3.2, OUTRO = tut.outro || 3.8, FADE = 0.5;
// Optional music bed: node build.cjs guided --music=track.mp3 --tag=piano
const arg = (k) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3);
const TAG = arg('tag');
// --music= a file, or a track name from music/library.json; with no --music the tutorial's own `music` is used.
const lib = JSON.parse(fs.readFileSync(path.join(__dirname, 'music', 'library.json'), 'utf8')).tracks;
const resolveMusic = (m) => { if (!m) return ''; if (fs.existsSync(m)) return m; const t = lib[m]; if (!t) throw new Error('No track named ' + m + ' in music/library.json');
  const f = path.join(__dirname, 'music', t.file); if (fs.existsSync(f)) return f;
  // A mix is two library tracks joined with a crossfade, for a tutorial longer than one track.
  if (t.mix) { const parts = t.mix.map(resolveMusic); execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', parts[0], '-i', parts[1], '-filter_complex', `[0][1]acrossfade=d=${t.crossfade || 5}:c1=tri:c2=tri`, '-b:a', '192k', f]); return f; }
  execFileSync('curl', ['-sSfL', '-o', f, t.url]); return f; };
const MUSIC = resolveMusic(arg('music') || tut.music || '');

// 1. Picture: a concat list holding each frame for as long as it was on screen.
const lines = ['ffconcat version 1.0'];
const add = (f, d) => { lines.push(`file '${f}'`, `duration ${d.toFixed(4)}`); };
add(path.join(OUT, 'card-start.jpg'), INTRO);
const first = frames[0].t;
frames.forEach((f, i) => { const next = i + 1 < frames.length ? frames[i + 1].t : end; const d = Math.max(0.001, next - f.t); add(path.join(OUT, 'frames', f.file), i === 0 ? d + first : d); });
add(path.join(OUT, 'card-end.jpg'), OUTRO); lines.push(`file '${path.join(OUT, 'card-end.jpg')}'`);
fs.writeFileSync(path.join(OUT, 'frames.ffconcat'), lines.join('\n'));
const total = INTRO + end + OUTRO;

// 2. Captions, timed to each step's narration.
const ts = (s) => { const ms = Math.round(s * 1000); const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
const said = timeline.filter((s) => s.say);
const srt = said.map((s, i) => `${i + 1}\n${ts(INTRO + s.start)} --> ${ts(INTRO + s.start + s.dur)}\n${s.say}\n`).join('\n');
const srtFile = path.join(OUT, tut.name + '.srt'); fs.writeFileSync(srtFile, srt);

const clips = said.map((s) => path.join(AUD, String(s.i + 1).padStart(2, '0') + '.wav'));
const haveAudio = clips.every((f) => fs.existsSync(f));
const vf = `fps=30,format=yuv420p,fade=t=in:st=0:d=${FADE},fade=t=out:st=${(total - FADE).toFixed(3)}:d=${FADE}`;
const args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(OUT, 'frames.ffconcat')];
let out;
if (haveAudio) {
  clips.forEach((c) => args.push('-i', c));
  args.push('-i', srtFile);
  if (MUSIC) args.push('-stream_loop', '-1', '-i', MUSIC); // loops if the tutorial outruns the track
  const parts = said.map((s, i) => { const ms = Math.round((INTRO + s.start) * 1000); return `[${i + 1}:a]aresample=48000,adelay=${ms}|${ms}[a${i}]`; });
  const vox = `${said.map((_, i) => `[a${i}]`).join('')}amix=inputs=${said.length}:normalize=0,apad,atrim=0:${total.toFixed(3)},aformat=channel_layouts=stereo,loudnorm=I=-16:TP=-2:LRA=11,aresample=48000`;  // loudnorm runs at 192 kHz; bring it back to 48 kHz
  let mix;
  if (tut.beds && tut.SECTIONS) {
    // A bed per section (owner, 2026-12-17/20): simple drums-and-bass tracks, changing where the section changes,
    // one steady level well under the voice and NO ducking; after the last words the music rises, then fades.
    const LEVEL = -33, X = 1.5, m0 = said.length + 2;
    const at = (stepIdx) => (stepIdx === 0 ? 0 : INTRO + timeline[stepIdx].start - 0.4);
    const secs = []; tut.SECTIONS.forEach(([i, id]) => { const bed = tut.beds[id]; const start = at(i);
      if (secs.length && secs[secs.length - 1].bed === bed) return; if (secs.length) secs[secs.length - 1].end = start; secs.push({ bed, start, end: total }); });
    const parts2 = secs.map((sg, k) => { const a = Math.max(0, sg.start - (k ? X / 2 : 0)), b = Math.min(total, sg.end + (k + 1 < secs.length ? X / 2 : 0)), L = b - a;
      args.push('-stream_loop', '-1', '-i', resolveMusic(sg.bed));
      return `[${m0 + k}:a]atrim=0:${L.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=${LEVEL}:TP=-9:LRA=7,aresample=48000,` +
        `afade=t=in:d=${k ? X : 1.5},afade=t=out:st=${(L - (k + 1 < secs.length ? X : 0.01)).toFixed(3)}:d=${k + 1 < secs.length ? X : 0.01},adelay=${Math.round(a * 1000)}|${Math.round(a * 1000)}[m${k}]`; });
    const last = said[said.length - 1]; const swell = INTRO + last.start + last.dur + 0.2;
    console.log('music:', secs.map((x) => `${x.bed} @${x.start.toFixed(1)}s`).join(' · '));
    mix = `${parts.join(';')};${vox}[v1];${parts2.join(';')};${secs.map((x, k) => `[m${k}]`).join('')}amix=inputs=${secs.length}:normalize=0:duration=longest,atrim=0:${total.toFixed(3)},` +
      `volume=eval=frame:volume='if(lt(t,${swell.toFixed(2)}),1,1+1.8*min(1,(t-${swell.toFixed(2)})/1.6))',afade=t=out:st=${(total - 4).toFixed(3)}:d=4[bed];` +
      `[v1][bed]amix=inputs=2:normalize=0,alimiter=limit=0.89:level=false,aresample=48000[aout]`;
  } else if (MUSIC) {
    // The bed is levelled well under the voice, and pulled down further while Parker speaks.
    const m = said.length + 2; // input index of the music (after the clips and the captions)
    mix = `${parts.join(';')};${vox},asplit[v1][v2];` +
      `[${m}:a]aresample=48000,aformat=channel_layouts=stereo,loudnorm=I=-37:TP=-9:LRA=7,aresample=48000,atrim=0:${total.toFixed(3)},afade=t=in:st=0:d=2,afade=t=out:st=${(total - 3.5).toFixed(3)}:d=3.5[mus];` +
      `[mus][v2]sidechaincompress=threshold=0.012:ratio=12:attack=40:release=900:makeup=1[bed];` +
      `[v1][bed]amix=inputs=2:normalize=0,alimiter=limit=0.89:level=false,aresample=48000[aout]`;
  } else mix = `${parts.join(';')};${vox}[aout]`;
  out = path.join(OUT, tut.name + (TAG ? '-' + TAG : '') + '.mp4');
  args.push('-filter_complex', `[0:v]${vf}[v];${mix}`, '-map', '[v]', '-map', '[aout]', '-map', `${said.length + 1}:s`,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-c:s', 'mov_text', '-metadata:s:s:0', 'language=eng',
    '-t', total.toFixed(3), '-movflags', '+faststart', out);
} else {
  const style = 'FontName=Inter,FontSize=13,PrimaryColour=&H00F3EDE2,BackColour=&H99221A12,BorderStyle=4,Outline=0,Shadow=0,MarginV=22';
  out = path.join(OUT, tut.name + '-draft-silent.mp4');
  args.push('-vf', `${vf},subtitles=${srtFile}:force_style='${style}'`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-t', total.toFixed(3), '-movflags', '+faststart', out);
}
execFileSync('ffmpeg', args, { stdio: 'inherit' });
console.log(`${out}\n${total.toFixed(1)} s, ${haveAudio ? 'with narration' : 'silent draft (no audio yet)'}`);
