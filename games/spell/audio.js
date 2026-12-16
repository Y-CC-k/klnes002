// spell/audio.js — 音效合成＋背景音樂（WebAudio 合成，無外部音樂檔）
// 自 spell-survival-3d.js「音效合成」章節抽出；toggleMute/toggleBGM 封裝靜音與 BGM 開關狀態。
let audioCtx=null, muted=false;
function ensureAudio(){ if(!audioCtx){ try{audioCtx=new (window.AudioContext||window.webkitAudioContext)();}catch(e){} } if(audioCtx&&audioCtx.state==='suspended') audioCtx.resume().catch(()=>{}); return audioCtx; }
function tone(freq,dur=0.15,type='sine',vol=0.22,slideTo=null){
  if(muted) return; const ctx=ensureAudio(); if(!ctx) return;
  const o=ctx.createOscillator(), g=ctx.createGain(); o.connect(g); g.connect(ctx.destination);
  const t=ctx.currentTime; o.type=type; o.frequency.setValueAtTime(freq,t);
  if(slideTo) o.frequency.exponentialRampToValueAtTime(slideTo,t+dur);
  g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(0.01,t+dur);
  o.start(t); o.stop(t+dur+0.02);
}
const sfx={
  correct:(i)=>{ tone(520*Math.pow(1.122,i),0.28,'triangle',0.28); setTimeout(()=>tone(780*Math.pow(1.122,i),0.22,'sine',0.18),60); },
  wrong:()=>tone(160,0.25,'sawtooth',0.20,90),
  jump:()=>tone(300,0.18,'sine',0.15,620),
  dive:()=>tone(700,0.22,'sine',0.16,240),
  count:()=>tone(440,0.15,'square',0.16),
  go:()=>{ tone(880,0.35,'square',0.22); setTimeout(()=>tone(1174,0.3,'triangle',0.2),90); },
  finish:()=>{ [523,659,784,1046].forEach((f,i)=>setTimeout(()=>tone(f,0.32,'triangle',0.24),i*110)); },
  splash:()=>{ tone(220,0.4,'sine',0.22,60); tone(140,0.5,'triangle',0.18,50); },
  click:()=>tone(660,0.08,'sine',0.12),
  land:()=>tone(150,0.14,'triangle',0.16,70),
  step:()=>tone(170+Math.random()*50,0.07,'triangle',0.045,120),
  collapse:()=>tone(520,0.18,'sine',0.14,220),
  expand:()=>tone(260,0.18,'sine',0.14,560),
  swoosh:()=>tone(300,0.22,'sine',0.13,760),
  warn:()=>tone(880,0.09,'square',0.13),
};

/* 背景音樂（自由練習）：WebAudio 合成循環琶音＋低音，無外部音樂檔；跟隨全域靜音 */
let bgmEnabled=true, bgmTimer=null, bgmGain=null, bgmStep=0, bgmNextAt=0;
const BGM_CHORDS=[{root:48,off:[0,4,7,12]},{root:45,off:[0,3,7,12]},{root:41,off:[0,4,7,12]},{root:43,off:[0,4,7,12]}]; // C Am F G
const BGM_PATTERN=[0,1,2,1,0,1,2,3];
function midiFreq(m){ return 440*Math.pow(2,(m-69)/12); }
function bgmNote(freq,at,dur,type,vol){
  const ctx=audioCtx; if(!ctx||!bgmGain) return;
  const o=ctx.createOscillator(), g=ctx.createGain();
  o.type=type; o.frequency.setValueAtTime(freq,at);
  g.gain.setValueAtTime(0,at); g.gain.linearRampToValueAtTime(vol,at+0.03); g.gain.exponentialRampToValueAtTime(0.001,at+dur);
  o.connect(g); g.connect(bgmGain); o.start(at); o.stop(at+dur+0.05);
}
function bgmPlayStep(step,at){
  const bar=Math.floor(step/8)%4; const ch=BGM_CHORDS[bar]; const pos=step%8;
  if(pos===0) bgmNote(midiFreq(ch.root),at,0.9,'sine',0.10);
  bgmNote(midiFreq(ch.root+12+ch.off[BGM_PATTERN[pos]]),at,0.26,'triangle',0.05);
  if(pos%4===0) bgmNote(midiFreq(ch.root+24),at,0.5,'sine',0.022);
}
function startBGM(){
  if(!bgmEnabled||bgmTimer) return;
  const ctx=ensureAudio(); if(!ctx) return;
  if(!bgmGain){ bgmGain=ctx.createGain(); bgmGain.gain.value=muted?0:0.9; bgmGain.connect(ctx.destination); }
  bgmStep=0; bgmNextAt=ctx.currentTime+0.08;
  const stepDur=60/112/2;
  bgmTimer=setInterval(()=>{
    if(!audioCtx) return;
    while(bgmNextAt<audioCtx.currentTime+0.35){ bgmPlayStep(bgmStep,bgmNextAt); bgmStep++; bgmNextAt+=stepDur; }
  },90);
  updateBgmBtn();
}
function stopBGM(){ if(bgmTimer){ clearInterval(bgmTimer); bgmTimer=null; } }
function updateBgmBtn(){ const b=document.getElementById('free-bgm-btn'); if(b) b.textContent=bgmEnabled?'🎵 背景音樂：開（自由練習）':'🎵 背景音樂：關'; }
function toggleMute(){ muted=!muted; const b=document.getElementById('mute-btn'); if(b) b.textContent=muted?'🔇 音效關':'🔊 音效開'; if(bgmGain) bgmGain.gain.value=muted?0:0.9; }
function toggleBGM(){ bgmEnabled=!bgmEnabled; if(bgmEnabled) startBGM(); else stopBGM(); updateBgmBtn(); return bgmEnabled; }
export { ensureAudio, sfx, startBGM, stopBGM, updateBgmBtn, toggleMute, toggleBGM };
