/* اتصال تطبيق جدو علي بقاعدة البيانات (Supabase) — المفتاح العام فقط، والصلاحيات تحميها سياسات RLS في القاعدة */
(function(){
'use strict';
var URL_='https://jzxnraofrapewwjxkjns.supabase.co',KEY='sb_publishable_AsX5-HNWkA9hDYIRjwoqxg_FazIziel',DOM='@gedoali.app';
var tok=null,me=null,timers=[];
function hdr(extra){var h={'apikey':KEY,'Content-Type':'application/json'};h.Authorization='Bearer '+(tok?tok.access_token:KEY);return Object.assign(h,extra||{})}
async function refresh(){
  if(!tok||!tok.refresh_token||Date.now()<tok.exp-60000)return;
  var r=await fetch(URL_+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{'apikey':KEY,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:tok.refresh_token})});
  if(r.ok){var j=await r.json();tok=j;tok.exp=Date.now()+j.expires_in*1000}else{tok=null}
}
async function req(path,o){
  await refresh();o=o||{};
  var r=await fetch(URL_+path,{method:o.method||'GET',headers:hdr(o.headers),body:o.body==null?undefined:JSON.stringify(o.body)});
  if(!r.ok){var t='';try{t=await r.text()}catch(e){}var e=new Error('HTTP '+r.status+' '+t.slice(0,200));e.status=r.status;throw e}
  var tx=await r.text();return tx?JSON.parse(tx):null;
}
var SB={
  get:function(p){return req('/rest/v1/'+p)},
  post:function(p,b,prefer){return req('/rest/v1/'+p,{method:'POST',body:b,headers:{'Prefer':prefer||'return=minimal'}})},
  patch:function(p,b){return req('/rest/v1/'+p,{method:'PATCH',body:b,headers:{'Prefer':'return=minimal'}})},
  rpc:function(n,a){return req('/rest/v1/rpc/'+n,{method:'POST',body:a||{}})},
  role:function(){return me&&me.role},
  async login(u,p){
    var r=await fetch(URL_+'/auth/v1/token?grant_type=password',{method:'POST',headers:{'apikey':KEY,'Content-Type':'application/json'},body:JSON.stringify({email:u.toLowerCase()+DOM,password:p})});
    if(!r.ok)return null;
    var j=await r.json();tok=j;tok.exp=Date.now()+j.expires_in*1000;
    var rows=await req('/rest/v1/app_profiles?id=eq.'+j.user.id+'&select=username,name,role,cls,kid_code');
    me=rows&&rows[0];if(!me){tok=null;return null}return me;
  },
  logout:function(){
    timers.forEach(clearInterval);timers=[];
    try{if(tok)fetch(URL_+'/auth/v1/logout',{method:'POST',headers:hdr(),keepalive:true})}catch(e){}
    tok=null;me=null;
  },
  profiles:function(){return SB.get('app_profiles?select=username,name,role,cls&order=username')}
};
window.SB=SB;

/* ===== واجهة db القديمة التي يستخدمها التطبيق، مبنية فوق Supabase ===== */
var cache={},denied={}; // آخر قيم معروفة لكل مفتاح من مفاتيح الحالة
var TABLES={visitors:['email','mobile','site'],sobeih_requests:['child','service','email','mobile']};
function stateDoc(){
  var cb=null,lastJ=null;
  async function pull(){
    var json;
    if(me&&me.role==='parent'){var ps=await SB.rpc('parent_state');json=JSON.stringify(ps||{})}
    else{
      var rows=await SB.get('docs?col=eq.state&select=id,data');var o={};cache={};
      rows.forEach(function(r){cache[r.id]=JSON.stringify(r.data.v);o[r.id]=r.data.v});
      json=rows.length?JSON.stringify(o):null;
    }
    if(json===lastJ)return;lastJ=json;
    cb&&cb({exists:json!=null,data:function(){return{json:json}}});
  }
  return {
    onSnapshot:function(f,err){
      cb=f;
      var go=function(){pull().catch(function(e){err&&err(e)})};
      go();timers.push(setInterval(function(){if(!document.hidden)go()},15000));
    },
    set:async function(d){
      if(me&&me.role==='parent')return;
      var o=JSON.parse(d.json);
      for(var k in o){
        if(o[k]===undefined)continue;
        var s=JSON.stringify(o[k]);
        if(cache[k]===s)continue;
        if(denied[k])continue; // رفضت القاعدة الكتابة لهذا المفتاح من قبل: لا نكرر
        try{await SB.post('docs?on_conflict=col,id',{col:'state',id:k,data:{v:o[k]}},'resolution=merge-duplicates,return=minimal');cache[k]=s}catch(e){if(e.status===401||e.status===403)denied[k]=1}
      }
    }
  };
}
function collection(c){
  return {
    async get(){
      var out=[];
      if(c==='visitors'||c==='sobeih_requests'){
        (await SB.get(c+'?select=*&order=id.desc&limit=2000')).forEach(function(r){out.push({id:String(r.id),data:function(){return Object.assign({},r,{at:r.created_at})}})});
      }else if(c==='site_registrations'){
        (await SB.get('site_registrations?select=*&order=id.desc&limit=2000')).forEach(function(r){out.push({id:String(r.id),data:function(){return Object.assign({id:r.id,status:r.status,at:r.created_at,child_name:r.child_name,parent_phone:r.parent_phone},r.payload||{})}})});
      }else{
        (await SB.get('docs?col=eq.'+encodeURIComponent(c)+'&select=id,data&order=id')).forEach(function(r){out.push({id:r.id,data:function(){return r.data}})});
      }
      return {docs:out};
    },
    doc:function(id){return {set:async function(rec){
      if(TABLES[c]){var b={};TABLES[c].forEach(function(k){if(rec[k]!=null)b[k]=rec[k]});if(c==='visitors'&&!b.site)b.site='site';await SB.post(c,b);return}
      await SB.post('docs',{col:c,id:String(id),data:rec});
    }}}
  };
}
var db={doc:function(p){if(p==='app/state')return stateDoc();throw new Error('unsupported')},collection:collection};
var dl={save:async function(o){
  var b=new Blob([o.data],{type:'text/csv;charset=utf-8'}),a=document.createElement('a');
  a.href=URL.createObjectURL(b);a.download=o.filename;document.body.appendChild(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},1500);
}};
window.claude={use:async function(n){return n==='db'?db:n==='downloads'?dl:null}};
})();
