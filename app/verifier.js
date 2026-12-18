/* Shared crop and embedding pipeline, used for both data collection and the live verifier. */
globalThis.AynVerifier = class {
 constructor(encoder) {
  this.encoder=encoder;
  this.canvas=new OffscreenCanvas(224,224);
  this.ctx=this.canvas.getContext('2d',{alpha:false});
 }
 encode(img,box){
  let [x,y,w,h]=box,p=.055;
  let l=Math.max(0,x-p*w),t=Math.max(0,y-p*h);
  let r=Math.min(img.width,x+w*(1+p)),b=Math.min(img.height,y+h*(1+p));
  if(r<=l||b<=t)throw new Error('Invalid crop');
  this.ctx.drawImage(img,l,t,r-l,b-t,0,0,224,224);
  const view=this.canvas.transferToImageBitmap();
  try {
   const v=this.encoder.embed(view).embeddings[0].floatEmbedding;
   if(v.length!==1024)throw new Error('Invalid embedding');
   const norm=Math.hypot(...v)||1;
   return Array.from(v,z=>z/norm);
  } finally{view.close()}
 }
 static predict(v,score,head){
  const raw=Math.log(score/Math.max(1e-7,1-score));
  const z=v.reduce((s,f,i)=>s+f*head.w[i],head.bias+head.alpha*raw);
  return 1/(1+Math.exp(-z));
 }
}
