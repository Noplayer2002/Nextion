'use strict';
// A deliberately small execution harness for the Nextion event code generated
// by this project. Numeric arithmetic follows Nextion's integer, left-to-right
// rules rather than JavaScript's precedence and floating-point division.
const assert=require('node:assert/strict');
const vm=require('node:vm');

function register(value=0){
 let stored=Math.trunc(value)|0;
 return Object.defineProperty({},'val',{enumerable:true,get:()=>stored,set(value){assert.ok(Number.isFinite(value),'numeric register must stay finite');stored=Math.trunc(value)|0;}});
}
function splitExpression(source){
 const atoms=[],operators=[];let start=0,quote=false,escaped=false,depth=0;
 for(let i=0;i<source.length;i++){
  const char=source[i];
  if(quote){if(escaped)escaped=false;else if(char==='\\')escaped=true;else if(char==='"')quote=false;continue;}
  if(char==='"'){quote=true;continue;}
  if(char==='['){depth++;continue;}if(char===']'){depth--;continue;}
  if(depth===0&&'+-*/%&|^<>'.includes(char)){
   if((char==='-'||char==='+')&&source.slice(start,i).trim()==='')continue;
   const op=(char==='<'||char==='>')&&source[i+1]===char?char+source[++i]:char;
   const offset=op.length===2?i-1:i;
   atoms.push(source.slice(start,offset).trim());operators.push(op);start=i+1;
  }
 }
 atoms.push(source.slice(start).trim());
 return {atoms,operators};
}
function createMachine(definitions=[],initial={}){
 const pages={home:{}};
 const home=pages.home;
 for(const definition of definitions){
  const name=definition.name;
  const pageName=definition.page||'home';
  assert.ok(name,'test global definitions need names');
  if(!pages[pageName])pages[pageName]={};
  const bucket=pages[pageName];
  if(definition.kind==='number')bucket[name]=register(definition.value);
  else{
   let text=String(definition.txt??'');const max=definition.txt_maxl??255;
   bucket[name]=Object.defineProperty({},'txt',{enumerable:true,get:()=>text,set(value){assert.equal(typeof value,'string','text assignment must be a string');text=value.slice(0,max);}});
  }
 }
 for(let i=0;i<16;i++)if(!home['bc'+i])home['bc'+i]={txt:''};
 if(!home.gErr)home.gErr=register(1);
 for(const [key,value]of Object.entries(initial)){
  if(!home[key])home[key]=typeof value==='string'?{txt:value}:register(value);
  else home[key][typeof value==='string'?'txt':'val']=value;
 }
 const bytes=[],tx=[],sounds=[];let reads=0;
 const context={...pages,home,nTemp:register(),nDec:register(),tmpTime:{txt:''},out:{txt:'',pco:0},stDev:{txt:'',pco:0},water:{txt:''},lvl:{pic:0}};
 const path=(name)=>{
  const parts=name.trim().split('.');let object=context;
  while(parts.length>1){const part=parts.shift();assert.ok(object[part]!==undefined,'unknown Nextion path '+name);object=object[part];}
  const key=parts[0];assert.ok(object[key]!==undefined,'unknown Nextion path '+name);return {object,key};
 };
 const readPath=name=>{const {object,key}=path(name);return object[key];};
 function evaluateAtom(atom){
  assert.ok(atom,'empty expression atom');
  if(atom[0]==='"')return JSON.parse(atom);
  if(/^-?(?:0x[0-9a-f]+|\d+)$/i.test(atom))return Number(atom);
  if(atom==='usize')return bytes.length;
  const indexed=/^u\[(.+)\]$/.exec(atom);
  if(indexed)return context.u[evaluate(indexed[1])];
  return readPath(atom);
 }
 function operation(left,operator,right){
  if(typeof left==='string'){
   if(operator==='+'){assert.equal(typeof right,'string','Nextion does not implicitly convert numbers into strings');return left+right;}
   assert.equal(operator,'-','unsupported Nextion text operator');assert.equal(typeof right,'number');return left.slice(0,Math.max(0,left.length-right));
  }
  assert.equal(typeof right,'number','numeric arithmetic requires numeric operands');
  let value;
  switch(operator){
   case '+':value=left+right;break;case '-':value=left-right;break;case '*':value=left*right;break;
   case '/':assert.notEqual(right,0);value=left/right;break;case '%':assert.notEqual(right,0);value=left%right;break;
   case '&':value=left&right;break;case '|':value=left|right;break;case '^':value=left^right;break;
   case '<<':value=left<<right;break;case '>>':value=left>>right;break;
   default:assert.fail('unsupported Nextion operator '+operator);
  }
  return Math.trunc(value)|0;
 }
 function evaluate(expression){
  const {atoms,operators}=splitExpression(expression.trim());let result=evaluateAtom(atoms[0]);
  for(let i=0;i<operators.length;i++)result=operation(result,operators[i],evaluateAtom(atoms[i+1]));
  return result;
 }
 function writePath(name,value){const {object,key}=path(name);object[key]=value;}
 context.u=new Proxy({}, {get(_target,key){
  const index=Number(key);assert.ok(Number.isInteger(index)&&index>=0&&index<bytes.length,'out-of-range serial byte '+String(key)+' for '+bytes.length+' bytes');reads++;return bytes[index];
 }});
 Object.defineProperty(context,'usize',{get:()=>bytes.length});
 context.__assign=(name,operator,expression)=>{
  const right=evaluate(expression),left=readPath(name);
  writePath(name,operator==='='?right:operation(left,operator.slice(0,-1),right));
 };
 context.__delete=expression=>{
  const count=evaluate(expression);assert.ok(Number.isInteger(count)&&count>=0&&count<=bytes.length,'out-of-range serial delete '+count);bytes.splice(0,count);
 };
 context.__copy=(destination,offsetExpression,countExpression,startExpression)=>{
  const offset=evaluate(offsetExpression),count=evaluate(countExpression),start=evaluate(startExpression);
  assert.ok([offset,count,start].every(x=>Number.isInteger(x)&&x>=0));assert.ok(offset+count<=bytes.length,'out-of-range serial copy');
  const previous=readPath(destination),chunk=Buffer.from(bytes.slice(offset,offset+count)).toString('latin1');
  assert.equal(typeof previous,'string','this parser only copies UART bytes into text');
  // Model ucopy preserving a longer old tail. A following substr or explicit
  // clearing must prevent that tail from leaking into the received payload.
  writePath(destination,previous.slice(0,start)+chunk+previous.slice(start+count));
 };
 context.__substr=(source,destination,offsetExpression,countExpression)=>{
  const text=source.startsWith('"')?JSON.parse(source):readPath(source);
  writePath(destination,text.slice(evaluate(offsetExpression),evaluate(offsetExpression)+evaluate(countExpression)));
 };
 context.__convert=(source,destination)=>{
  const value=evaluate(source),target=readPath(destination);
  if(typeof target==='string')writePath(destination,String(value));
  else{assert.match(value,/^-?\d+$/);writePath(destination,Number(value));}
 };
 context.__length=(source,destination)=>writePath(destination,evaluate(source).length);
 const sandbox=vm.createContext(context);
 context.__prints=(name,length)=>{const value=Buffer.from(String(readPath(name)),'latin1');tx.push(...(length?value.subarray(0,length):value));};
 context.__printh=hex=>tx.push(...Buffer.from(hex.replace(/\s/g,''),'hex'));
 context.__page=id=>{context.page=id;};
 context.__touch=(name,enabled)=>{assert.ok(context[name],'unknown touch target '+name);context[name].touchEnabled=enabled===1;};
 context.__vis=(name,visible)=>{assert.ok(context[name],'unknown vis target '+name);context[name].visible=visible===1;};
 context.__play=(ch,id,loop)=>{sounds.push({ch,id,loop});};
 context.__circle=()=>{}; // Drawing is outside this event/data harness.
 return {
  context,home,pages,bytes,tx,sounds,
  push(data){bytes.push(...Buffer.from(data,'latin1'));},
  get reads(){return reads;},
  run(lines){
   const translated=lines.map(raw=>{
    const line=raw.trim();if(!line||line.startsWith('//'))return '';
    let match;
    if((match=/^prints\s+([\w.]+),(\d+)$/.exec(line)))return `__prints(${JSON.stringify(match[1])},${Number(match[2])});`;
    if((match=/^printh\s+([\dA-Fa-f ]+)$/.exec(line)))return `__printh(${JSON.stringify(match[1])});`;
    if((match=/^page\s+(\d+)$/.exec(line)))return `__page(${Number(match[1])});`;
    if((match=/^tsw\s+(\w+),([01])$/.exec(line)))return `__touch(${JSON.stringify(match[1])},${match[2]});`;
    if((match=/^vis\s+(\w+),([01])$/.exec(line)))return `__vis(${JSON.stringify(match[1])},${match[2]});`;
    if((match=/^play\s+(\d+)\s*,\s*(\d+)\s*,\s*(\d+)$/.exec(line)))return `__play(${Number(match[1])},${Number(match[2])},${Number(match[3])});`;
    if(/^cirs\s+/.test(line))return '__circle();';
    if((match=/^udelete\s+(.+)$/.exec(line)))return `__delete(${JSON.stringify(match[1])});`;
    if((match=/^ucopy\s+([^,]+),([^,]+),([^,]+),([^,]+)$/.exec(line)))return `__copy(${match.slice(1).map(JSON.stringify).join(',')});`;
    if((match=/^substr\s+([^,]+),([^,]+),([^,]+),([^,]+)$/.exec(line)))return `__substr(${match.slice(1).map(JSON.stringify).join(',')});`;
    if((match=/^cov(?:x)?\s+([^,]+),([^,]+),0(?:,0)?$/.exec(line)))return `__convert(${JSON.stringify(match[1])},${JSON.stringify(match[2])});`;
    if((match=/^(?:strlen|btlen)\s+([^,]+),([^,]+)$/.exec(line)))return `__length(${JSON.stringify(match[1])},${JSON.stringify(match[2])});`;
    if((match=/^([\w.]+)(\+\+|--)$/.exec(line)))return `__assign(${JSON.stringify(match[1])},${JSON.stringify(match[2]==='++'?'+=':'-=')},"1");`;
    if((match=/^([\w.]+)(<<=|>>=|[+\-*/%&|^]?=)([^=].*)$/.exec(line)))return `__assign(${match.slice(1).map(JSON.stringify).join(',')});`;
    assert.ok(/^(?:if\(|while\(|for\(|\{|\}|else|return\b)/.test(line),'unsupported generated Nextion statement: '+line);
    return line;
   }).join('\n');
   new vm.Script('(()=>{\n'+translated+'\n})()').runInContext(sandbox,{timeout:1500});
  },
 };
}
const helpers={number:(name,value,global)=>({kind:'number',name,value,global}),variable:name=>({kind:'text',name}),apply:(target,attributes)=>({...target,...attributes})};
module.exports={createMachine,register,helpers};
