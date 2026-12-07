/* Share card for the reading apps: draws a result picture and opens the device share sheet (Messages, etc.). */
(function(){
function round(x,X,Y,W,H,r){x.beginPath();x.moveTo(X+r,Y);x.arcTo(X+W,Y,X+W,Y+H,r);x.arcTo(X+W,Y+H,X,Y+H,r);x.arcTo(X,Y+H,X,Y,r);x.arcTo(X,Y,X+W,Y,r);x.closePath()}
function wrap(x,t,maxW){const out=[];let cur='';String(t).split(' ').forEach(w=>{const tt=cur?cur+' '+w:w;if(x.measureText(tt).width>maxW&&cur){out.push(cur);cur=w}else cur=tt});if(cur)out.push(cur);return out}
function card(o){
  const c=document.createElement('canvas');c.width=1080;c.height=1080;const x=c.getContext('2d');
  x.fillStyle=o.bg;x.fillRect(0,0,1080,1080);
  x.textAlign='center';x.fillStyle='#fff';x.font=`700 46px ${o.font}`;x.fillText(o.app,540,96);
  x.fillStyle='rgba(0,0,0,.18)';round(x,80,160,920,760,48);x.fill();
  x.fillStyle='#fff';round(x,80,148,920,760,48);x.fill();
  x.fillStyle=o.accent;x.font=`700 40px ${o.font}`;x.fillText(o.name,540,236);
  x.fillStyle=o.ink;x.font=`700 80px ${o.font}`;wrap(x,o.title,820).slice(0,2).forEach((l,i)=>x.fillText(l,540,340+i*88));
  x.fillStyle='#4a4a5a';x.font=`500 42px ${o.font}`;wrap(x,o.line,820).slice(0,3).forEach((l,i)=>x.fillText(l,540,500+i*54));
  if(o.big){x.fillStyle=o.bigColor||o.accent;x.font=`800 120px ${o.font}`;x.fillText(o.big,540,760)}
  x.fillStyle='#ff7a2e';x.font=`700 46px ${o.font}`;x.fillText(o.streak,540,860);
  x.fillStyle='#fff';x.font=`500 34px ${o.font}`;x.fillText(o.foot,540,1010);
  return c;
}
function prepare(o){return new Promise(res=>{try{card(o).toBlob(b=>res(b?new File([b],'my-result.png',{type:'image/png'}):null),'image/png')}catch(e){res(null)}})}
function share(file,text){
  if(file&&navigator.canShare&&navigator.canShare({files:[file]}))return navigator.share({files:[file],text}).then(()=>'shared');
  if(navigator.share)return navigator.share({text}).then(()=>'shared');
  return navigator.clipboard.writeText(text).then(()=>'copied');
}
window.KIDSHARE={prepare,share};
})();
