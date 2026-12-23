'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const root=__dirname,port=8769,origin='http://127.0.0.1:'+port,dataFile=path.join(root,'dashboard-data.json');
const BASE={gamebanana:{label:'GameBanana',id:759835,url:'https://gamebanana.com/mods/759835'},nexus:{label:'Nexus Mods',id:66,url:'https://www.nexusmods.com/superworldbox/mods/66'},curseforge:{label:'CurseForge',id:null,url:'https://authors.curseforge.com/'}};
let store;
try{store=JSON.parse(fs.readFileSync(dataFile,'utf8'))}catch{store={history:{gamebanana:[],nexus:[],curseforge:[]},config:{cfId:null,cfUrl:''},release:{version:'2.7.2',title:'Obsidian',notes:'',done:{}}}}
const keys={nexus:process.env.NEXUS_API_KEY||'',curseforge:process.env.CURSEFORGE_API_KEY||''};
let cfLive=null;const errors={};let refreshing=false;
function persist(){const temp=dataFile+'.tmp';fs.writeFileSync(temp,JSON.stringify(store,null,2),{mode:0o600});fs.renameSync(temp,dataFile)}
function int(v){if(v===null||v===undefined||v==='')return null;const n=Number(v);return Number.isSafeInteger(n)&&n>=0?n:null}
function metrics(obj){return Object.fromEntries(Object.entries(obj).map(([k,v])=>[k,int(v)]))}
function text(v,max=500){return typeof v==='string'?v.slice(0,max):''}
function stamp(p,name,version,values,source='API'){return {platform:p,name:text(name),version:text(version,80),time:new Date().toISOString(),source,metrics:metrics(values)}}
function validStat(s){return s&&Object.values(s.metrics).some(x=>x!==null)}
function add(p,s){if(!validStat(s))throw Error('The provider returned no supported metrics.');let h=store.history[p];h.push(s);if(h.length>500)h.splice(0,h.length-500);return s}
async function jsonFetch(url,headers={}){
 const r=await fetch(url,{headers:{accept:'application/json','user-agent':'ObsidianPublisherDashboard/1.0 (personal use)',...headers},signal:AbortSignal.timeout(18000),redirect:'error'});
 if(!r.ok)throw Error('Provider returned HTTP '+r.status+(r.status===401||r.status===403?' — check your API authorization.':r.status===429?' — wait before refreshing again.':''));
 const body=await r.json();if(!body||typeof body!=='object')throw Error('Unexpected response.');return body;
}
async function getGB(){
 const d=await jsonFetch('https://gamebanana.com/apiv12/Mod/759835/ProfilePage');
 if(Number(d._idRow)!==759835||!d._sName||d._bIsPrivate)throw Error('Listing unavailable or not public.');
 return stamp('gamebanana',d._sName,d._sVersion,{downloads:d._nDownloadCount,views:d._nViewCount,likes:d._nLikeCount,comments:d._nPostCount,followers:d._nSubscriberCount});
}
async function getNexus(){
 if(!keys.nexus)throw Error('Connect your personal Nexus API key in Settings.');
 const d=await jsonFetch('https://api.nexusmods.com/v1/games/superworldbox/mods/66.json',{apikey:keys.nexus,'Application-Name':'Obsidian Publisher Dashboard','Application-Version':'1.0.0'});
 if(!d.name)throw Error('Mod listing unavailable.');
 return stamp('nexus',d.name,d.version,{downloads:d.mod_downloads,uniqueDownloads:d.mod_unique_downloads,endorsements:d.endorsement_count,views:d.mod_views});
}
async function getCF(){
 if(!keys.curseforge)throw Error('An approved CurseForge metadata API key is required; manual entry remains available.');
 if(!store.config.cfId)throw Error('Enter the CurseForge numeric project ID.');
 const {data:d}=await jsonFetch('https://api.curseforge.com/v1/mods/'+store.config.cfId,{'x-api-key':keys.curseforge});
 if(!d||Number(d.id)!==Number(store.config.cfId))throw Error('CurseForge project not found.');
 // CurseForge API values are displayed live only, never saved to disk or a historical store.
 return stamp('curseforge',d.name,null,{downloads:d.downloadCount});
}
function state(){return {platforms:BASE,config:store.config,release:store.release,history:store.history,cfLive,errors,connected:{nexus:!!keys.nexus,curseforge:!!keys.curseforge}}}
function send(res,status,body,type='application/json; charset=utf-8'){res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});res.end(type.startsWith('application/json')?JSON.stringify(body):body)}
async function body(req){if(!/application\/json/i.test(req.headers['content-type']||''))throw Error('JSON only.');let parts=[],n=0;for await(const b of req){n+=b.length;if(n>32000)throw Error('Request too large.');parts.push(b)}return JSON.parse(Buffer.concat(parts).toString('utf8'))}
const server=http.createServer(async(req,res)=>{
 try{
  if(req.headers.host!=='127.0.0.1:'+port&&req.headers.host!=='localhost:'+port)return send(res,403,{error:'Local dashboard only.'});
  const p=new URL(req.url,origin).pathname;
  if(req.method==='GET'&&p==='/')return send(res,200,fs.readFileSync(path.join(root,'Dashboard.html')),'text/html; charset=utf-8');
  if(req.method==='GET'&&p==='/api/state')return send(res,200,state());
  if(req.method!=='POST'||!['/api/settings','/api/refresh','/api/manual','/api/release'].includes(p))return send(res,404,{error:'Not found.'});
  if(![origin,'http://localhost:'+port].includes(req.headers.origin))return send(res,403,{error:'Invalid request origin.'});
  const b=await body(req);
  if(p==='/api/settings'){
   const cfId=b.cfId===''||b.cfId==null?null:int(b.cfId);if(b.cfId&&(!cfId||cfId>999999999))throw Error('Enter a valid numeric CurseForge project ID.');
   const cfUrl=text(b.cfUrl,300).trim();if(cfUrl){const u=new URL(cfUrl);if(u.protocol!=='https:'||!['www.curseforge.com','authors.curseforge.com','curseforge.com'].includes(u.hostname)||u.username||u.password)throw Error('Use an official CurseForge project URL.')}
   for(const k of ['nexus','curseforge']){if(typeof b[k+'Key']==='string'&&b[k+'Key'].trim())keys[k]=b[k+'Key'].trim().slice(0,300);if(b['clear'+k]===true)keys[k]='';}
   if(store.config.cfId!==cfId){cfLive=null;if(store.history.curseforge.length&&b.resetHistory!==true)throw Error('Clear old CurseForge history before changing its ID.');}
   store.config={cfId,cfUrl};persist();return send(res,200,state());
  }
  if(p==='/api/refresh'){
   if(refreshing)return send(res,409,{error:'Refresh already running.'});refreshing=true;
   const want=Array.isArray(b.platforms)?b.platforms.filter(k=>Object.hasOwn(BASE,k)):[];
   try{await Promise.all([...new Set(want)].map(async k=>{try{const s=await ({gamebanana:getGB,nexus:getNexus,curseforge:getCF}[k])();if(!validStat(s))throw Error('No supported metrics returned.');if(k==='curseforge')cfLive=s;else add(k,s);delete errors[k]}catch(e){errors[k]=text(e.message,200)}}));persist()}finally{refreshing=false}
   return send(res,200,state());
  }
  if(p==='/api/manual'){
   if(!Object.hasOwn(BASE,b.platform))throw Error('Choose a platform.');
   const allowed=['downloads','uniqueDownloads','views','likes','endorsements','comments','followers'];
   const values={};for(const k of allowed){if(b.metrics&&Object.hasOwn(b.metrics,k)&&b.metrics[k]!==''&&b.metrics[k]!==null){let v=int(b.metrics[k]);if(v===null)throw Error('Counts must be nonnegative whole numbers.');values[k]=v}}
   const s=stamp(b.platform,BASE[b.platform].label,text(b.version,80),values,'Manual entry');add(b.platform,s);persist();return send(res,200,state());
  }
  if(p==='/api/release'){const done={};for(const k of Object.keys(BASE))done[k]=!!b.done?.[k];store.release={version:text(b.version,80),title:text(b.title,160),notes:text(b.notes,20000),done};persist();return send(res,200,state())}
 }catch(e){send(res,400,{error:text(e.message,200)||'Request failed.'})}
});
server.listen(port,'127.0.0.1',()=>console.log('Obsidian Publisher Dashboard: '+origin));
