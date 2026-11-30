'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const editor=require('./calib-editor-native.cjs'),native=require('./native-data.cjs'),ascii=require('./ascii-native.cjs'),protocol=require('../../nextion-html/protocol.js');
const {createMachine,helpers}=require('./nextion-script-vm.cjs');
function machine(){const m=createMachine([...native.globals(helpers),...ascii.globals(helpers)]);m.context.entry={txt:''};m.feed=frame=>{m.push(frame);m.run(ascii.code());};return m;}
function enter(m,value){m.run(editor.clear());for(const ch of value)m.run(ch==='-'?editor.sign():ch==='.'?editor.dot():editor.digit(Number(ch)));}
test('native Save emits exact Test1 frames for all five operating fields and signed/decimal boundaries',()=>{
 for(let index=0;index<5;index++)for(const value of ['0','0.1','37.5','999.9','-0.1','-99.9']){
  const m=machine();m.run(editor.initialize(index,21));enter(m,value);m.run(editor.save());
  const raw=Math.round(Number(value)*10),payload=raw<0?'-'+String(-raw).padStart(3,'0'):String(raw).padStart(4,'0');
  assert.equal(Buffer.from(m.tx).toString('latin1'),protocol.encode(0x40+index,payload),index+' / '+value);
  assert.equal(m.home.cfgPending.val,1);assert.equal(m.home['cfg'+index].txt,'--','no optimistic confirmed value');
  m.run(editor.save());assert.equal(m.tx.length,14,'pending Save cannot emit twice');
 }
});
test('native edit has no implicit TX, rejects invalid sign/range, and confirms only matching readback',()=>{
 const m=machine();m.feed(protocol.encode(0x40,'0370'));m.run(editor.initialize(0,21));m.run(editor.save());assert.equal(m.tx.length,0);assert.equal(m.home.cfgResult.val,4);
 enter(m,'-999.9');m.run(editor.save());assert.equal(m.tx.length,0);assert.equal(m.home.cfgResult.val,3);
 enter(m,'38.5');m.run(editor.save());assert.equal(m.home.cfgPending.val,1);
 m.feed(protocol.encode(0x41,'0385')+protocol.encode(0x40,'0370'));assert.equal(m.home.cfgPending.val,1);
 m.feed(protocol.encode(0x40,'0385').replace(/..\r\n$/,'00\r\n'));assert.equal(m.home.cfgPending.val,1);
 m.feed(protocol.encode(0x40,'0385'));assert.equal(m.home.cfgPending.val,0);assert.equal(m.home.cfgResult.val,1);assert.equal(m.home.cfg0.txt,'38.5');
 enter(m,'39');m.run(editor.save());for(let i=0;i<3;i++)m.run(editor.tick());assert.equal(m.home.cfgResult.val,2);assert.equal(m.home.cfgPending.val,0);assert.equal(m.home.cfg0.txt,'38.5');
 m.feed(protocol.encode(0x40,'0390'));assert.equal(m.home.cfgResult.val,2,'late telemetry is not confirmation');
});
const compiler=process.env.TCC||path.join(os.tmpdir(),'nextion-operating-tools/tcc/tcc.exe');
test('real LPC C decoder accepts native TX and rejects non-Operating commands, bad LRC/length/CRLF and overflow',{skip:!fs.existsSync(compiler)},()=>{
 const project=process.env.TEST1_PROJECT||path.join(os.homedir(),'Documents/PlatformIO/Projects/test1');
 const out=path.join(os.tmpdir(),'nextion-operating-command-tests');fs.mkdirSync(out,{recursive:true});const executable=path.join(out,'operating-command-fixture.exe');
 const build=cp.spawnSync(compiler,['-I'+path.join(project,'include'),path.join(__dirname,'operating-command-fixture.c'),path.join(project,'src/hmi_command.c'),path.join(project,'src/protocol_frame.c'),'-o',executable],{encoding:'utf8',windowsHide:true});assert.equal(build.status,0,build.stderr);
 let input='',expected='',diagnostics=[];
 for(let i=0;i<5;i++){
  const m=machine();m.run(editor.initialize(i,21));enter(m,i===4?'-1.5':'37.5');m.run(editor.save());const bytes=Buffer.from(m.tx).toString('latin1');input+=bytes;expected+=bytes;diagnostics.push((0x40+i).toString(16).toUpperCase()+' '+(i===4?-15:375));
 }
 const bad=[protocol.encode(0x31,'0002'),protocol.encode(0x20,'S'),protocol.encode(0x45,'0370'),protocol.encode(0x40,'375'),protocol.encode(0x40,'+375'),protocol.encode(0x40,'37.5'),protocol.encode(0x40,'0375').replace(/..\r\n$/,'00\r\n'),protocol.encode(0x40,'0375').replace('\r\n','\n'),':W4004'+'7'.repeat(100)+'\r\n'];
 for(const frame of bad)input+=frame;
 const recovery=protocol.encode(0x41,'0420');input+='noise'+recovery;expected+=recovery;diagnostics.push('41 420');
 const run=cp.spawnSync(executable,[],{input,encoding:'utf8',windowsHide:true});assert.equal(run.status,0,run.stderr);assert.equal(run.stdout,expected);assert.deepEqual(run.stderr.trim().split(/\r?\n/),diagnostics);
});
