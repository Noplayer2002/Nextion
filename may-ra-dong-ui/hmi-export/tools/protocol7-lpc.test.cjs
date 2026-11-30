'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),cp=require('node:child_process');
const project=process.env.TEST1_PROJECT||path.join(os.homedir(),'Documents/PlatformIO/Projects/test1');
function extract(file,name){const source=fs.readFileSync(path.join(project,file),'utf8');const start=source.indexOf(name+'(');assert.ok(start>=0,name);const line=source.lastIndexOf('\n',start)+1,body=source.indexOf('{',start);let depth=0;for(let i=body;i<source.length;i++){if(source[i]==='{')depth++;if(source[i]==='}'&&--depth===0)return source.slice(line,i+1);}throw Error('Missing function body '+name);}
test('actual LPC temperature publisher and Safety_Check implement section 7 channel and setpoint roles',()=>{
 const compiler=process.env.TCC||path.join(os.tmpdir(),'nextion-operating-tools/tcc/tcc.exe');assert.ok(fs.existsSync(compiler),'Host TinyCC is required');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'nextion-protocol7-lpc-')),file=path.join(dir,'fixture.c'),exe=path.join(dir,'fixture.exe');
 const preamble=`#include <stdint.h>
#include <stdbool.h>
#include <stdio.h>
#include <string.h>
#include <math.h>
#include <assert.h>
enum { STATE_STANDBY=0,STATE_RUNNING=2,STATE_ERROR=3,ERR_PT100_FAULT=0xE001,ERR_OVERTEMP=0xE003,LED_FAULT_PIN=17 };
typedef struct { float temp_c; bool ok; } Sensor;
struct { Sensor pt100_sensors[4]; float temp_pt100,temp_ds18b20,sp_t_hot,t_max; bool pt100_ok,ds18b20_ok; int fsm_state; uint16_t error_code; } g_machine;
struct { uint32_t FIOSET,FIOCLR; } gpio;
#define LPC_GPIO0 (&gpio)
static int seen[256],raw[256],stops,fsm;
void Heater_Stop(void){stops++;}
void Pumps_SetAll(bool on){assert(!on);}
void Protocol_SendFsmState(int state){fsm=state;}
bool Protocol_SendWrite(uint8_t fc,const char *p,uint8_t n){char value[16];memcpy(value,p,n);value[n]=0;seen[fc]++;sscanf(value,"%d",&raw[fc]);return true;}
`;
 const body=extract('src/protocol_lpc.c','SendTemperature')+'\n'+extract('src/protocol_lpc.c','Protocol_SendTemps')+'\n'+extract('src/main.c','Safety_Check');
 const checks=`
int main(void){
 g_machine.ds18b20_ok=true;g_machine.pt100_ok=true;
 g_machine.pt100_sensors[0]=(Sensor){37.1f,true};g_machine.pt100_sensors[1]=(Sensor){36.5f,true};
 g_machine.pt100_sensors[2]=(Sensor){-1.5f,true};g_machine.pt100_sensors[3]=(Sensor){38.2f,true};
 Protocol_SendTemps(37.1f,31.5f);assert(raw[0x11]==315&&raw[0x12]==371&&raw[0x13]==365&&raw[0x14]==-15&&raw[0x15]==382);assert(!seen[0x16]);
 memset(seen,0,sizeof(seen));g_machine.pt100_sensors[2].ok=false;g_machine.pt100_sensors[3].temp_c=NAN;
 Protocol_SendTemps(37.1f,31.5f);assert(!seen[0x14]&&!seen[0x15]);
 g_machine.temp_pt100=37.0f;g_machine.temp_ds18b20=31.0f;g_machine.sp_t_hot=20.0f;g_machine.t_max=42.0f;
 Safety_Check();assert(g_machine.fsm_state==STATE_STANDBY&&stops==0);
 g_machine.temp_pt100=42.1f;Safety_Check();assert(g_machine.fsm_state==STATE_ERROR&&g_machine.error_code==ERR_OVERTEMP&&fsm==STATE_ERROR&&stops>0);
 g_machine.fsm_state=STATE_STANDBY;g_machine.sp_t_hot=90.0f;g_machine.t_max=40.0f;g_machine.temp_pt100=41.0f;Safety_Check();assert(g_machine.fsm_state==STATE_ERROR);
 g_machine.fsm_state=STATE_STANDBY;g_machine.temp_pt100=37.0f;g_machine.temp_ds18b20=50.1f;Safety_Check();assert(g_machine.fsm_state==STATE_ERROR);
 puts("PASS: W11..15, absent/NaN zones omitted, W43 safety independent of W41, board trip retained");return 0;
}`;
 fs.writeFileSync(file,preamble+body+checks);const build=cp.spawnSync(compiler,[file,'-o',exe],{encoding:'utf8',windowsHide:true});assert.equal(build.status,0,build.stdout+build.stderr);
 const run=cp.spawnSync(exe,[],{encoding:'utf8',windowsHide:true});assert.equal(run.status,0,run.stdout+run.stderr);assert.match(run.stdout,/PASS:/);
});
