/* Practice generator for the reading apps: fresh fill-in-the-blank and spelling questions built from the stories and word lists. */
(function(){
const STOP=new Set(('the and a an to of in on at for with was were is are it its he she they them his her their you your we our me my be been but not this that there then than from into out up down over just very said says will can could would what when where which who why how all some any one two three as so if or by have has had do does did get got go went come came see saw look looked make made like little big more most also too each every other only even back again about after before because while these those much many such own off still yet').split(' '));
const shuffle=a=>{a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const clean=w=>w.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g,'');
function sentencesOf(texts){
  const out=[];
  texts.forEach(t=>t.pages.forEach(p=>(p.replace(/\b(Mr|Ms|Mrs|Dr|St)\./g,'$1․').match(/[^.!?]+[.!?]+/g)||[]).forEach(s=>{
    s=s.trim().replace(/․/g,'.');const n=s.split(/\s+/).length;
    if(n>=5&&n<=20&&!/["“”]/.test(s)&&/^[A-Z]/.test(s))out.push({s,title:t.title});
  })));
  return out;
}
function cloze(sens,n,minLen){
  const vocab=[...new Set(sens.flatMap(x=>x.s.split(/\s+/).map(clean)).filter(w=>/^[a-z]+$/.test(w)&&w.length>=minLen&&!STOP.has(w)))];
  const out=[],used=new Set();
  for(const x of shuffle(sens)){
    if(out.length>=n)break;
    const toks=x.s.split(/\s+/),idx=toks.map((t,i)=>i).filter(i=>{const w=clean(toks[i]);return /^[a-z]+$/.test(w)&&w.length>=minLen&&!STOP.has(w)&&!used.has(w)});
    if(!idx.length)continue;
    const i=idx[Math.floor(Math.random()*idx.length)],ans=clean(toks[i]),inSent=new Set(toks.map(t=>clean(t).toLowerCase()));
    let pool=vocab.filter(w=>w!==ans&&!inSent.has(w)&&Math.abs(w.length-ans.length)<=2&&w[0]!==ans[0]);
    if(pool.length<2)pool=vocab.filter(w=>w!==ans&&!inSent.has(w));
    const wrong=shuffle(pool).slice(0,2);if(wrong.length<2)continue;
    used.add(ans);
    const blank=toks.map((t,k)=>k===i?t.replace(ans,'_____'):t).join(' ');
    out.push({q:`Which word fits? "${blank}"`,right:ans,wrong,why:`From "${x.title}": ${x.s}`});
  }
  return out;
}
function misspell(w){
  const v='aeiou',c=[];
  for(let i=0;i<w.length-1;i++)if(w[i]!==w[i+1])c.push(w.slice(0,i)+w[i+1]+w[i]+w.slice(i+2));
  for(let i=0;i<w.length;i++)if(v.includes(w[i]))for(const x of v)if(x!==w[i])c.push(w.slice(0,i)+x+w.slice(i+1));
  for(let i=1;i<w.length;i++){if(w[i]===w[i-1])c.push(w.slice(0,i)+w.slice(i+1));else if(!v.includes(w[i]))c.push(w.slice(0,i)+w[i]+w.slice(i))}
  c.push(w.endsWith('e')?w.slice(0,-1):w+'e');
  return [...new Set(c)].filter(x=>x!==w&&/^[a-z']+$/.test(x));
}
function spellChoice(words,n){
  return shuffle(words.filter(([w])=>/^[a-z]{3,}$/.test(w))).slice(0,n).map(([w,s])=>{
    const wrong=shuffle(misspell(w)).slice(0,2);
    const re=new RegExp('\\b'+w+'\\b','i'),sent=re.test(s)?` "${s.replace(re,'_____')}"`:'';
    return {q:`Which spelling is correct?${sent}`,right:w,wrong,why:`"${w}" is spelled ${w.split('').join('-')}.`};
  }).filter(x=>x.wrong.length===2);
}
window.KIDPRACTICE={sentencesOf,cloze,spellChoice,shuffle};
})();
