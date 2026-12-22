// Records the Baloot voice calls from your own microphone, straight into the game.
//   npm run voices   ->  open http://localhost:4600
// Local only. Each take is trimmed, levelled and saved over that voice's clip.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const PORT = Number(process.env.VOICE_PORT || 4600);
const OUT = path.resolve(process.env.VOICE_OUT || 'client/public/assets/audio/voices');
const VOICES = {
  'voice-1': 'صوت 1', 'voice-2': 'صوت 2', 'voice-3': 'صوت 3', 'voice-4': 'صوت 4',
  'voice-5': 'صوت 5', 'voice-6': 'صوت 6', 'voice-7': 'صوت 7', 'voice-8': 'صوت 8',
};
const CLIPS = {
  pass: 'بس', wala: 'ولا', hokom: 'حكم', hokom2: 'حكم ثاني', sun: 'صن', ashkal: 'أشكل',
  turntosun: 'يقلب صن', beforeyou: 'قبلك', double: 'دبل', triple: 'ثري', four: 'فور', qahwa: 'قهوة',
  hokomopen: 'مفتوح', hokomclose: 'مقفل', hearts: 'هاص', diamonds: 'ديمن', spades: 'سبيت', clubs: 'شيريا',
  awal: 'أول', thany: 'ثاني', waraq: 'ورق', sira: 'سرا', 50: 'خمسين', 100: 'مية', 400: 'أربعمية',
  baloot: 'بلوت', ekkah: 'إكة',
};

const PAGE = `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>تسجيل أصوات كمّلهم</title>
<style>
body{margin:0;min-height:100vh;background:radial-gradient(#e7d8be,#c2a982);font:600 17px Cairo,"Segoe UI",sans-serif;color:#3b2915}
main{max-width:860px;margin:auto;padding:28px 18px}h1{margin:0 0 4px}select,button{font:inherit;border-radius:12px;border:0;padding:10px 16px;cursor:pointer}
select{background:#fff8ea;margin:14px 0}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px}
.c{background:#fff8ea;border-radius:16px;padding:14px;text-align:center;box-shadow:0 4px 12px #0002}.c b{display:block;font-size:25px;margin-bottom:8px}
.rec{background:#b3261e;color:#fff;touch-action:none;user-select:none}.rec.on{background:#ff5a4d;box-shadow:0 0 0 6px #ff5a4d44}.done{outline:3px solid #2c9a54}.s{min-height:22px;font-size:14px;margin-top:6px}
</style><main><h1>تسجيل أصوات كمّلهم</h1><div>اختر الصوت، اضغط مطوّلاً على "سجّل" وقل الكلمة، ثم ارفع يدك.</div>
<select id="v"></select> <span id="n"></span><div class="grid" id="g"></div></main><script>
const VOICES=${JSON.stringify(VOICES)},CLIPS=${JSON.stringify(CLIPS)},TYPE='audio/mp4;codecs=mp4a.40.2';
let stream,ctx;const v=document.getElementById('v'),g=document.getElementById('g');
for(const k in VOICES)v.add(new Option(VOICES[k],k));
const url=c=>'/clip/'+v.value+'/'+c+'?'+Date.now();
async function capture(s,ms){const r=new MediaRecorder(s,{mimeType:TYPE,audioBitsPerSecond:128000}),p=[];r.ondataavailable=e=>p.push(e.data);
  const end=new Promise(z=>r.onstop=z);r.start();return{stop:async()=>{r.stop();await end;return new Blob(p,{type:'audio/mp4'})}}}
function clean(buf){const d=buf.getChannelData(0),w=Math.round(buf.sampleRate*.01);let peak=0;for(const x of d)peak=Math.max(peak,Math.abs(x));
  if(peak<.01)throw Error('ما سمعت صوت، قرّب من المايك');const lim=peak*.06;let a=0,b=d.length;while(a<b&&Math.abs(d[a])<lim)a++;while(b>a&&Math.abs(d[b-1])<lim)b--;
  a=Math.max(0,a-3*w);b=Math.min(d.length,b+10*w);if((b-a)/buf.sampleRate<.12)throw Error('قصير جداً، أعد');
  const o=ctx.createBuffer(1,b-a,buf.sampleRate),q=o.getChannelData(0);for(let i=0;i<b-a;i++)q[i]=d[a+i]*.9/peak*Math.min(1,i/w,(b-a-i)/(3*w));return o}
async function encode(buf){const dest=ctx.createMediaStreamDestination(),n=ctx.createBufferSource();n.buffer=buf;n.connect(dest);
  const c=await capture(dest.stream);const end=new Promise(z=>n.onended=z);n.start();await end;await new Promise(z=>setTimeout(z,60));return c.stop()}
for(const c of Object.keys(CLIPS)){const e=document.createElement('div');e.className='c';e.dataset.clip=c;
  e.innerHTML='<b>'+CLIPS[c]+'</b><button class="rec">سجّل</button> <button class="play">اسمع</button><div class="s"></div>';g.append(e);
  const rec=e.querySelector('.rec'),say=t=>e.querySelector('.s').textContent=t;let cur=null,held=false;
  e.querySelector('.play').onclick=()=>new Audio(url(c)).play();
  rec.onpointerdown=async()=>{held=true;try{if(!MediaRecorder.isTypeSupported(TYPE))throw Error('افتح الصفحة في Chrome أو Edge');
    ctx??=new AudioContext();stream??=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:true,autoGainControl:false}});
    if(!held){say('جاهز، اضغط مطوّلاً الآن');return}cur=await capture(stream);rec.classList.add('on');say('يسجّل...')}catch(x){say(x.message)}};
  const stop=async()=>{held=false;if(!cur)return;const m=cur;cur=null;rec.classList.remove('on');const voice=v.value;try{say('يحفظ...');
    const out=await encode(clean(await ctx.decodeAudioData(await (await m.stop()).arrayBuffer())));
    const r=await fetch('/clip/'+voice+'/'+c,{method:'POST',body:out});if(!r.ok)throw Error('ما انحفظ');say('تم ✓');e.classList.add('done');count();new Audio(url(c)).play().catch(()=>{})}catch(x){say(x.message)}};
  addEventListener('pointerup',stop);addEventListener('pointercancel',stop)}
const count=()=>document.getElementById('n').textContent=document.querySelectorAll('.done').length+' / '+Object.keys(CLIPS).length;
v.onchange=()=>{document.querySelectorAll('.c').forEach(e=>{e.classList.remove('done');e.querySelector('.s').textContent=''});count()};count();
</script></html>`;

http
  .createServer((req, res) => {
    const [, route, voice, clip] = (req.url || '').split('?')[0].split('/');
    if (!route) return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
    if (route !== 'clip' || !Object.hasOwn(VOICES, voice) || !Object.hasOwn(CLIPS, clip)) return res.writeHead(404).end();
    const file = path.join(OUT, voice, `${clip}.m4a`);
    if (req.method !== 'POST') {
      if (!fs.existsSync(file)) return res.writeHead(404).end();
      return res.writeHead(200, { 'content-type': 'audio/mp4' }).end(fs.readFileSync(file));
    }
    // Only this page may save, so another website open in the browser cannot overwrite clips.
    if (req.headers.origin !== `http://${req.headers.host}`) return res.writeHead(403).end();
    const parts = [];
    let size = 0;
    req.on('data', (d) => ((size += d.length) > 5e6 ? req.destroy() : parts.push(d)));
    req.on('end', () => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.concat(parts));
      console.log(`saved ${voice}/${clip} (${Math.round(size / 1024)} KB)`);
      res.writeHead(204).end();
    });
  })
  .listen(PORT, '127.0.0.1', () => console.log(`Voice recorder: http://localhost:${PORT}`));
