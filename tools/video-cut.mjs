// Cuts the promo from the shots filmed by tools/video.mjs, on the timeline in tools/video-shots.mjs
// (CUT: each shot's start and the crossfade into it), with the music from tools/music.mjs.
// Usage: node tools/video-cut.mjs <filmDir> <out.mp4> [music.wav]   (FFMPEG: path to ffmpeg)
import { spawnSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { CUT, END } from './video-shots.mjs';
const FILM = resolve(process.argv[2]), OUT = resolve(process.argv[3]), MUSIC = process.argv[4] && resolve(process.argv[4]);
const FF = process.env.FFMPEG || 'ffmpeg';
const FPS = 30;
const clips = CUT.filter(([n]) => existsSync(`${FILM}/${n}`)).map(([n, at, x]) => ({ n, at: Math.max(0, at - x), x, frames: readdirSync(`${FILM}/${n}`).filter((f) => f.endsWith('.jpg')).length }));
const total = END;
const args = ['-hide_banner', '-loglevel', 'error', '-stats', '-y'];
for (const c of clips) args.push('-framerate', String(FPS), '-i', `${FILM}/${c.n}/%05d.jpg`);
if (MUSIC) args.push('-i', MUSIC);
const g = [`color=c=black:s=1920x1080:r=${FPS}:d=${total}[base]`];
clips.forEach((c, i) => g.push(`[${i}:v]format=yuva420p,setpts=PTS-STARTPTS+${c.at.toFixed(3)}/TB${i && c.x ? `,fade=t=in:st=${c.at.toFixed(3)}:d=${c.x}:alpha=1` : ''}[v${i}]`));
clips.forEach((c, i) => g.push(`[${i ? 'o' + (i - 1) : 'base'}][v${i}]overlay=eof_action=pass:repeatlast=0[o${i}]`));
g.push(`[o${clips.length - 1}]fade=t=in:st=0:d=0.8,fade=t=out:st=${total - 1.2}:d=1.2,format=yuv420p[out]`);
if (MUSIC) g.push(`[${clips.length}:a]atrim=0:${total},afade=t=out:st=${total - 2}:d=2[aout]`);
args.push('-filter_complex', g.join(';'), '-map', '[out]');
if (MUSIC) args.push('-map', '[aout]', '-c:a', 'aac', '-b:a', '192k', '-ar', '44100');
args.push('-r', String(FPS), '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-maxrate', '12M', '-bufsize', '24M', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-t', String(total), OUT);
console.log(clips.map((c) => `${c.n} ${(c.frames / FPS).toFixed(1)}s @${c.at.toFixed(2)}`).join(' | '), `\ntotal ${total} s`);
const r = spawnSync(FF, args, { stdio: 'inherit' });
process.exit(r.status ?? 1);
