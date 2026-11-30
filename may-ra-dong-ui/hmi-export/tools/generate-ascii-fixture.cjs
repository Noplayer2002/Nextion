'use strict';
// Optional fixture regeneration, rather than a compiler dependency in tests:
//   node hmi-export/tools/generate-ascii-fixture.cjs [Test1 project directory]
// TCC may be overridden by the TCC environment variable.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..');
const project=path.resolve(process.argv[2]||process.env.TEST1_PROJECT||path.join(os.homedir(),'Documents','PlatformIO','Projects','test1'));
const compiler=process.env.TCC||path.join(os.tmpdir(),'nextion-hmi-tests-tcc','tcc','tcc.exe');
assert.ok(fs.existsSync(compiler),'Set TCC to the path of a host Tiny C Compiler to regenerate fixtures.');
const fixture=path.join(__dirname,'ascii-bridge-fixture.c');
const sources=[fixture,path.join(project,'src','hmi_bridge.c'),path.join(project,'src','protocol_frame.c')];
const output=path.join(root,'analysis','ascii-protocol-qa');
const temporary=path.join(os.tmpdir(),'nextion-ascii-bridge-fixture');
fs.mkdirSync(output,{recursive:true});fs.mkdirSync(temporary,{recursive:true});
const executable=path.join(temporary,'ascii-bridge-fixture.exe');
const built=spawnSync(compiler,['-I'+path.join(project,'include'),...sources,'-o',executable],{encoding:'utf8',windowsHide:true});
assert.equal(built.status,0,'Host C fixture compilation failed:\n'+built.stdout+'\n'+built.stderr);
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const inputs=[...sources,path.join(project,'include','hmi_bridge.h'),path.join(project,'include','protocol_frame.h')];
const manifest={generator:'hmi-export/tools/generate-ascii-fixture.cjs',compiler:{path:compiler,sha256:hash(fs.readFileSync(compiler))},sources:inputs.map(file=>({path:file,sha256:hash(fs.readFileSync(file))})),fixtures:{}};
for(const mode of ['error','warming','ready']){
 const captured=spawnSync(executable,[mode],{windowsHide:true,maxBuffer:1024*1024});
 assert.equal(captured.status,0,'Host C UART capture failed: '+String(captured.stderr));
 const data=captured.stdout;assert.ok(data.length>0);assert.equal(data.includes(255),false,'UART1 must contain ASCII frames, not native Nextion terminators');
 const frames=data.toString('latin1').split('\r\n');assert.equal(frames.pop(),'');assert.equal(frames.length,46,'A full bridge cycle emits46 populated fields');
 for(const packet of frames){assert.ok(packet.length<=40);assert.match(packet,/^:W[0-9A-F]{4}[ -~]*[0-9A-F]{2}$/,'UART capture must retain printable ASCII fields and a single CRLF terminator');}
 const file='c-bridge-'+mode+'.uart';fs.writeFileSync(path.join(output,file),data);
 manifest.fixtures[mode]={file,bytes:data.length,frames:frames.length,sha256:hash(data)};
}
fs.writeFileSync(path.join(output,'c-bridge-manifest.json'),JSON.stringify(manifest,null,2)+'\n');
process.stdout.write('Generated actual C UART1 fixtures: '+JSON.stringify(manifest.fixtures)+'\n');
