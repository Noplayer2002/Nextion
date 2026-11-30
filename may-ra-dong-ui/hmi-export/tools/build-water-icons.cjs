'use strict';
// One vector definition for browser SVGs and Nextion PNGs. Rasterize with
// build-water-icons.ps1; these small UI symbols do not need generated artwork.
const fs=require('node:fs'),path=require('node:path');
const states=['unknown','0','1','2','3'];
function icon(state,tone="blue"){
 const known=state!=='unknown',level=known?Number(state):0;
 const shapes=[];
 const line=(x1,y1,x2,y2,color,width=2)=>shapes.push({type:'line',x1,y1,x2,y2,color,width});
 const rect=(x,y,w,h,color)=>shapes.push({type:'rect',x,y,w,h,color});
 const palette={neutral:['#718D9F','#A4B7C2','#819DAE'],blue:['#279EFA','#8CD8FF','#54BAFF'],green:['#26C878','#9AF4C3','#52DF9B'],yellow:['#E9B426','#FFF0A0','#FFCF52'],red:['#E64D60','#FFACB4','#FF6570']}[tone];
 const stroke=known?'#BDF7FF':'#718D9F';
 if(level>0){
  const top=35-level*8;
  rect(12,top,28,35-top,palette[0]);
  rect(12,top,28,2,palette[1]);
  rect(12,top+2,3,33-top,palette[2]);
 }
 // Open tank, base and three measuring marks. Keep fill inside the glass.
 line(9,5,9,35,stroke);line(9,35,12,38,stroke);line(12,38,40,38,stroke);line(40,38,43,35,stroke);line(43,35,43,5,stroke);
 line(7,5,12,5,stroke);line(40,5,45,5,stroke);
 for(const y of [11,19,27])line(37,y,42,y,stroke,1.5);
 if(!known){line(21,22,31,22,'#A4B7C2',2.5);}
 else if(level===0){line(15,33,37,33,'#F3B563',2.5);}
 return {state,width:52,height:44,shapes};
}
function svg(def){
 const title=def.state==='unknown'?'Mức nước chưa có dữ liệu':def.state==='0'?'Bể cạn':`Mức nước ${def.state}/3`;
 const body=def.shapes.map(s=>s.type==='rect'?`<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="${s.color}"/>`:`<line x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}" stroke="${s.color}" stroke-width="${s.width}" stroke-linecap="round"/>`).join('');
 return `<svg xmlns="http://www.w3.org/2000/svg" width="52" height="44" viewBox="0 0 52 44"><title>${title}</title>${body}</svg>\n`;
}
if(require.main===module){
 const definitions=states.map(state=>({...icon(state),name:'water-level-'+state}));
 for(const state of states)definitions.push({...icon(state,'neutral'),name:'warming-level-'+state,width:104,height:88,background:'#153f50'});
 for(const tone of ['neutral','blue','green','yellow','red'])for(const state of ['0','1','2','3']){
  const def=icon(state,tone);fs.writeFileSync(path.resolve(__dirname,'../../nextion-html/assets/water-level-'+state+'-'+tone+'.svg'),svg(def));
  if(tone!=='neutral')definitions.push({...def,name:'warming-level-'+state+'-'+tone,width:104,height:88,background:'#153f50'});
 }
 const out=path.resolve(__dirname,'../../nextion-html/assets');
 // Only this legacy SVG is used by HTML; the other definitions are PNG input
 // for build-water-icons.ps1. Colored browser SVGs are written above.
 const unknown=definitions.find(def=>def.name==='water-level-unknown');
 fs.writeFileSync(path.join(out,unknown.name+'.svg'),svg(unknown));
 process.stdout.write(JSON.stringify(definitions));
}
module.exports={states,icon,svg};
