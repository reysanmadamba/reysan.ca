/* Voice picker for the reading apps: ranks the device's English voices so the most natural one reads aloud. */
(function(){
const ROBOTIC=/^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Deranged|Fred|Good News|Hysterical|Jester|Junior|Kathy|Organ|Pipe Organ|Princess|Ralph|Superstar|Trinoids|Whisper|Wobble|Zarvox|Grandma|Grandpa|Eddy|Flo|Reed|Rocko|Sandy|Shelley)\b/i;
const NICE=/\b(Ava|Zoe|Allison|Susan|Samantha|Nicky|Joelle|Evan|Nathan|Tom|Noelle|Aria|Jenny|Libby|Sonia|Natasha|Clara|Liam|Karen|Serena|Kate|Daniel|Moira|Tessa)\b/i;
function score(v){
  if(!/^en/i.test(v.lang)||ROBOTIC.test(v.name))return -1;
  let s=0;const n=v.name;
  if(/premium/i.test(n))s+=60;
  if(/enhanced/i.test(n))s+=45;
  if(/natural|neural/i.test(n))s+=50;
  if(/google/i.test(n))s+=25;
  if(NICE.test(n))s+=12;
  if(/en.CA/i.test(v.lang))s+=8;else if(/en.US/i.test(v.lang))s+=6;else if(/en.(GB|AU|IE|NZ)/i.test(v.lang))s+=4;
  return s;
}
function voices(){const all=(window.speechSynthesis&&speechSynthesis.getVoices())||[];return all.filter(v=>score(v)>=0).sort((a,b)=>score(b)-score(a))}
function pick(saved){const list=voices();return list.find(v=>v.name===saved)||list[0]||null}
window.KIDVOICE={voices,pick};
})();
