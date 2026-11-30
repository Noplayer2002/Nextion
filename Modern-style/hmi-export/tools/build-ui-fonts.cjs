'use strict';
// ZI v6: same header and glyph records as the existing Nextion font resources.
// Pixel codec independently round trips every glyph at three-bit alpha precision.
// Format reference: https://github.com/hagronnestad/nextion-font-editor/blob/master/Docs/Nextion%20Font%20Format%20Specification%20ZI%20version%206.md
const fs=require('node:fs');
const path=require('node:path');
const zlib=require('node:zlib');
const assert=require('node:assert/strict');
const out=path.resolve(__dirname,'../fonts');
const {entries,blob}=require('./hmi-core.cjs');
const fixture=Buffer.from(blob(entries.find(entry=>entry.name==='0.zi')));
const template=fixture.subarray(0,44);

function encode(alpha){
  const pixels=Array.from(alpha,v=>Math.round(v*7/255));
  const bytes=[3];
  for(let i=0;i<pixels.length;){
    const value=pixels[i];
    if(value===0||value===7){
      let n=1;
      while(n<31&&i+n<pixels.length&&pixels[i+n]===value)n++;
      bytes.push((value===7?32:0)|n); i+=n;
    }else if(i+1<pixels.length){bytes.push(192|(value<<3)|pixels[i+1]);i+=2;}
    else {bytes.push(128|value);i++;}
  }
  return Buffer.from(bytes);
}
function decode(data){
  assert.ok(data[0]===1||data[0]===3);
  const aa=data[0]===3,pixels=[];
  for(const b of data.subarray(1)){
    if(b<64){for(let n=b&31;n;n--)pixels.push(b&32?7:0);}
    else if(b<128){for(let n=b&31;n;n--)pixels.push(0);for(let n=b&32?2:1;n;n--)pixels.push(7);}
    else if(aa&&b<192){for(let n=(b>>3)&7;n;n--)pixels.push(0);pixels.push(b&7);}
    else if(aa){pixels.push((b>>3)&7,b&7);}
    else if(b<192){for(let n=b&31;n;n--)pixels.push(0);for(let n=b&32?4:3;n;n--)pixels.push(7);}
    else {for(let n=(b>>3)&7;n;n--)pixels.push(0);for(let n=b&7;n;n--)pixels.push(7);}
  }
  return Buffer.from(pixels);
}
function parse(font){
  const height=font[7],n=font.readUInt32LE(12),base=44+font[17],glyphs=[];
  assert.equal(font.readUInt32LE(20),font.length-44);
  for(let i=0;i<n;i++){
    const p=base+i*10,code=font.readUInt16LE(p),width=font[p+2];
    const off=font.readUIntLE(p+5,3),len=font.readUInt16LE(p+8);
    const pixels=decode(font.subarray(base+off,base+off+len));
    assert.equal(pixels.length,(width+font[p+3]+font[p+4])*height,'glyph '+code+' dimensions');
    glyphs.push({code,width,pixels});
  }
  return {height,glyphs};
}
function build(font){
  const name=Buffer.from(font.name+'ascii','ascii');
  const header=Buffer.from(template),table=Buffer.alloc(font.glyphs.length*10+2),data=[];
  header[7]=font.height;header[17]=name.length;header[32]=font.name.length;
  header.writeUInt32LE(font.glyphs.length,12);header.writeUInt32LE(font.glyphs.length,36);
  let offset=table.length;
  for(let i=0;i<font.glyphs.length;i++){
    const glyph=font.glyphs[i],alpha=Buffer.from(glyph.alpha,'base64'),encoded=encode(alpha);
    assert.deepEqual(decode(encoded),Buffer.from(Array.from(alpha,v=>Math.round(v*7/255))));
    const p=i*10; table.writeUInt16LE(glyph.code,p);table[p+2]=glyph.width;
    table.writeUIntLE(offset,p+5,3);table.writeUInt16LE(encoded.length,p+8);
    data.push(encoded);offset+=encoded.length;
  }
  header.writeUInt32LE(name.length+offset,20);
  const result=Buffer.concat([header,name,table,...data]);parse(result);return result;
}
const crcTable=Array.from({length:256},(_,i)=>{let c=i;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(b){let c=0xffffffff;for(const v of b)c=crcTable[(c^v)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
function png(w,h,pixels){
  const signature=Buffer.from([137,80,78,71,13,10,26,10]);
  function chunk(name,data){const n=Buffer.from(name),s=Buffer.alloc(4),crc=Buffer.alloc(4);s.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([n,data])));return Buffer.concat([s,n,data,crc]);}
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(w);ihdr.writeUInt32BE(h,4);ihdr[8]=8;ihdr[9]=2;
  const scan=Buffer.alloc((w*3+1)*h);for(let y=0;y<h;y++)pixels.copy(scan,y*(w*3+1)+1,y*w*3,(y+1)*w*3);
  return Buffer.concat([signature,chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
function preview(fonts){
  const w=1120,h=420,pixels=Buffer.alloc(w*h*3);
  for(let i=0;i<pixels.length;i+=3){pixels[i]=13;pixels[i+1]=31;pixels[i+2]=48;}
  const text='Ready Error 192.168.1.88 37.5 -0.1';let y=12;
  for(const font of fonts){
    const glyphs=new Map(font.glyphs.map(g=>[g.code,g]));let x=18;
    for(const c of text){const g=glyphs.get(c.charCodeAt(0));if(x+g.width>=w)break;
      for(let gy=0;gy<font.height;gy++)for(let gx=0;gx<g.width;gx++){
        const a=g.pixels[gy*g.width+gx]/7,p=((y+gy)*w+x+gx)*3;
        for(let k=0;k<3;k++)pixels[p+k]=Math.round(pixels[p+k]*(1-a)+[230,251,255][k]*a);
      }x+=g.width;
    }y+=font.height+17;
  }
  fs.writeFileSync(path.join(out,'font-preview.png'),png(w,h,pixels));
}
const fonts=JSON.parse(fs.readFileSync(path.join(out,'rasterized.json'),'utf8').replace(/^\uFEFF/,''));
parse(fixture);
const metadata=[];const previews=[];
for(const font of fonts){
  const result=build(font),filename=font.name+'.zi';fs.writeFileSync(path.join(out,filename),result);
  const parsed=parse(result);previews.push(parsed);
  metadata.push({file:filename,family:font.family,height:font.height,characters:95,encoding:'ASCII',antialiasBits:3,bytes:result.length});
}
preview(previews);
fs.writeFileSync(path.join(out,'fonts.json'),JSON.stringify(metadata,null,2)+'\n');
console.log(JSON.stringify(metadata,null,2));
module.exports={parse,decode,encode,build};
