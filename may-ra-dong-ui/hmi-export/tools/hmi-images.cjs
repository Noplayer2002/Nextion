'use strict';
// PNG -> uncompressed Nextion .i and original .is pair. No third-party packages.
// Existing compressed mode 4 resources can be kept verbatim alongside these.
// Mode 0 acceptance on this Intelligent model must be checked in Nextion Editor.
const fs = require('node:fs');
const zlib = require('node:zlib');
function decodePng(png) {
  if (!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw new Error('Expected PNG');
  let width, height, depth, colorType, interlace, palette, alpha, chunks = [];
  for (let p = 8; p < png.length;) {
    const length = png.readUInt32BE(p), type = png.subarray(p+4,p+8).toString('ascii'), data = png.subarray(p+8,p+8+length);
    if (p+12+length > png.length) throw new Error('Truncated PNG');
    if (type === 'IHDR') { width=data.readUInt32BE(0);height=data.readUInt32BE(4);depth=data[8];colorType=data[9];interlace=data[12]; }
    if (type === 'IDAT') chunks.push(data);
    if (type === 'PLTE') palette = data;
    if (type === 'tRNS') alpha = data;
    p += length + 12;
  }
  if (depth !== 8 || interlace) throw new Error('Only 8-bit noninterlaced PNGs supported');
  const bpp = {0:1,2:3,3:1,4:2,6:4}[colorType];
  if (!bpp) throw new Error('Unsupported PNG color type ' + colorType);
  const packed = zlib.inflateSync(Buffer.concat(chunks));
  const stride = width*bpp, expected=(stride+1)*height;
  if (packed.length !== expected) throw new Error('Unexpected PNG data length');
  const raw = Buffer.alloc(stride*height);
  const paeth = (a,b,c) => {const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
  for (let y=0;y<height;y++) {
    const off=y*(stride+1), filter=packed[off];
    for(let x=0;x<stride;x++) {
      const left=x>=bpp?raw[y*stride+x-bpp]:0, up=y?raw[(y-1)*stride+x]:0, ul=y&&x>=bpp?raw[(y-1)*stride+x-bpp]:0;
      const pred=filter===0?0:filter===1?left:filter===2?up:filter===3?Math.floor((left+up)/2):filter===4?paeth(left,up,ul):NaN;
      if(!Number.isFinite(pred)) throw new Error('Unsupported PNG filter');
      raw[y*stride+x]=(packed[off+1+x]+pred)&255;
    }
  }
  const rgba=Buffer.alloc(width*height*4);
  for(let i=0;i<width*height;i++) {
    const src=i*bpp,dst=i*4;
    if(colorType===6){raw.copy(rgba,dst,src,src+4);}
    else if(colorType===2){raw.copy(rgba,dst,src,src+3);rgba[dst+3]=255;}
    else if(colorType===0||colorType===4){rgba[dst]=rgba[dst+1]=rgba[dst+2]=raw[src];rgba[dst+3]=colorType===4?raw[src+1]:255;}
    else {const index=raw[src];rgba[dst]=palette[index*3];rgba[dst+1]=palette[index*3+1];rgba[dst+2]=palette[index*3+2];rgba[dst+3]=alpha&&index<alpha.length?alpha[index]:255;}
  }
  return {width,height,rgba};
}
function imageHeader(width,height,payloadBytes,{source=false,version=10,alphaOffset=0}={}) {
  if(width<1||height<1||width>65535||height>65535) throw new Error('Invalid image size');
  const header=Buffer.alloc(source?27:24);
  header.set([version,100,1,source?1:0]);
  header.writeUInt32LE(header.length,8);header.writeUInt16LE(width,12);header.writeUInt16LE(height,14);
  header.writeUInt32LE(payloadBytes,16);header.writeUInt32LE(alphaOffset,20);
  if(source)header.write('png',24,'ascii');
  return header;
}
function encodeRGB565({width,height,rgba}, {rotation=0, matte=[0,0,0], version=10}={}) {
  if(rgba.length!==width*height*4)throw new Error('RGBA size mismatch');
  if(rotation!==0&&rotation!==1)throw new Error('Rotation must be 0 or 1');
  const payload=Buffer.alloc(width*height*2);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    const p=(y*width+x)*4,a=rgba[p+3]/255;
    const r=Math.round(rgba[p]*a+matte[0]*(1-a)),g=Math.round(rgba[p+1]*a+matte[1]*(1-a)),b=Math.round(rgba[p+2]*a+matte[2]*(1-a));
    const n=rotation?x*height+(height-1-y):y*width+x;
    payload.writeUInt16LE(((r>>3)<<11)|((g>>2)<<5)|(b>>3),n*2);
  }
  return Buffer.concat([imageHeader(width,height,payload.length,{version}),payload]);
}
function encodePair(png, options={}) {
  const decoded=decodePng(png);
  return {width:decoded.width,height:decoded.height,i:encodeRGB565(decoded,options),is:Buffer.concat([imageHeader(decoded.width,decoded.height,png.length,{source:true,version:options.version??10}),png])};
}
module.exports = {decodePng,imageHeader,encodeRGB565,encodePair};
if(require.main===module) {
  const [input,stem]=process.argv.slice(2);if(!input||!stem)throw new Error('Usage: node hmi-images.cjs image.png output-stem');
  const result=encodePair(fs.readFileSync(input));fs.writeFileSync(stem+'.i',result.i);fs.writeFileSync(stem+'.is',result.is);
  console.log(JSON.stringify({width:result.width,height:result.height,i:result.i.length,is:result.is.length,mode:0}));
}
