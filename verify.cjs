// Offline contract checks for the module and the complete, unmodified Surge script.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const moduleText = fs.readFileSync('StreamPanel.sgmodule','utf8').trim();
const code = new vm.Script(fs.readFileSync('stream-panel.js','utf8'));
const defaults = Object.fromEntries(moduleText.match(/^#!arguments=(.+)$/m)[1]
  .split(',').map(s => s.split(':')));
const names = defaults.services.split('|');
const policyInfo = {
  'policy-groups': ['Proxies','AI','Auto','TikTok'],
  proxies: ['DIRECT','REJECT','Shared','Bad','Tokyo','Boston'],
  'external-policies': [{name:'Seoul',group:'TikTok',identifier:'POLICY::KR'}]
};
const topology = {Proxies:[{name:'Auto'}],Auto:['Shared'],AI:['Boston'],
  TikTok:['Shared','Bad','Tokyo','Seoul']};
const fixtures = {
  'www.youtube.com': 'YouTube Premium "GL":"HK"',
  'www.netflix.com': '"id":"JP","countryName":"Japan","isAvailable":true,"isOriginal":false',
  'www.disneyplus.com': '"akamaiRegion":"TW","TW":{"group":"APAC","marketing":{"lang":"zh-tw"}}',
  'tv.apple.com': '"storefront":"ca","ctx_brand":"tvs.sbd.4000"',
  'www.primevideo.com': '"currentTerritory":"GB"',
  'www.hbomax.com': '"availableLocales":["us/en","hk/zh"]',
  'www.spotify.com': '"country":"DE","locale":"de"',
  'chatgpt.com': '<title>ChatGPT</title>',
  'claude.ai': '<title>Claude</title>',
  'gemini.google.com': '<title>Google Gemini</title> BardChatUi',
  'www.google.com': '"MgUcDb":"AU"',
  'www.tiktok.com': '"region":"sg-tiktok","webapp.app-context":{"language":"en","region":"JP"}',
  'www.twitch.tv': '<title>Twitch</title>'
};
function success(req) {
  const url = new URL(req.url);
  const cookie = {'www.twitch.tv':'twitch.lohp.countryCode=FR;',
    'www.hbomax.com':'countryCode=HK;'}[url.host];
  return {status:200,headers:{'Set-Cookie':cookie},
    body:url.pathname.endsWith('trace') ? 'loc=US\n' : fixtures[url.host]};
}
function simulate({arg, handle=success, info=policyInfo, groups=topology, apiDelay=0}={}) {
  let clock=0, finished, output;
  const queue=[], calls=[], api=[];
  const schedule=(fn,ms)=>queue.push({fn, time:clock+ms});
  code.runInNewContext({
    $argument:arg || Object.values(defaults).join('~'),
    Date:class extends Date {static now(){return clock;}},
    setTimeout:schedule,
    $httpAPI(method,path,params,cb){
      api.push({method,path,params});
      schedule(()=>cb({'/v1/policies':info,'/v1/policy_groups':groups,
        '/v1/policies/avoided':{policies:['Bad']}}[path]),apiDelay);
    },
    $httpClient:{get(req,cb) {
      calls.push({...req,at:clock});
      const r=handle(req,calls);
      if (r) schedule(()=>cb(r.error,r,r.body),r.ms || 1);
    }},
    $done(value){assert.equal(output,undefined,'duplicate completion');finished=clock;output=value;}
  });
  while(queue.length) {
    queue.sort((a,b)=>a.time-b.time);
    const task=queue.shift();
    clock=task.time;
    task.fn();
  }
  assert.ok(finished<5000);
  assert.ok(api.every(a=>a.method==='GET'));
  assert.equal(output.title,'流媒体解锁检测');
  const [timestamp,...lines]=output.content.split('\n');
  assert.match(timestamp,/^上次检测 \d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  return {calls,api,lines,finished,color:output['icon-color']};
}
test('sgmodule metadata, placeholders, section grammar, binding and timers',()=>{
  const sections={}, meta={};
  let section;
  for(const line of moduleText.split(/\r?\n/).filter(Boolean)){
    if(line.startsWith('#!')){
      const [,key,value]=line.match(/^#!([\w-]+)=(.+)$/);
      assert.ok(!meta[key]);meta[key]=value;
    }else if(line.startsWith('[')){
      section=line.match(/^\[(Panel|Script)\]$/)[1];
      assert.ok(!sections[section]);sections[section]={};
    }else{
      const [,id,fields]=line.match(/^(\w+) = (.+)$/);
      assert.ok(!sections[section].id);sections[section].id=id;
      for(const field of fields.split(/,\s*/)){
        const [,key,value]=field.match(/^([\w-]+)=("[^"]+"|[^"\s]+)$/);
        assert.ok(!sections[section][key]);sections[section][key]=value;
      }
    }
  }
  assert.equal(meta.name,'流媒体解锁检测');
  assert.deepEqual(Object.keys(defaults),['services','proxy','ai','tiktok']);
  assert.equal(new Set(names).size,12);
  const {Panel:p,Script:s}=sections;
  assert.equal(p.title,'"'+meta.name+'"');
  assert.equal(p['update-interval'],'3600');
  assert.equal(p['script-name'],s.id);
  assert.equal(s.type,'generic');assert.equal(s.timeout,'5');
  assert.equal(s['script-path'],'https://raw.githubusercontent.com/bouldermf38-collab/surge-stream-panel/main/stream-panel.js');
  assert.equal(s.argument,'"'+Object.keys(defaults).map(k=>'{{{'+k+'}}}').join('~')+'"');
});
test('all 12 parallel, HTTPS only, route and country for each service',()=>{
  const {lines,calls,color,api}=simulate();
  assert.equal(calls.length,15);
  assert.equal(api.find(a=>a.path==='/v1/policies').params.include_external,true);
  for(const req of calls){
    assert.equal(req.at,0);assert.equal(req['auto-cookie'],false);
    assert.ok(req.url.startsWith('https://'));
    assert.ok(!req.headers.Cookie && !req.headers.Authorization);
    assert.equal(req.policy,/chatgpt|claude|google/.test(req.url)?'AI':req.url.includes('tiktok')?'Tokyo':'Proxies');
  }
  const countries='HK JP TW CA GB HK DE US US AU JP FR'.split(' ');
  assert.deepEqual(lines,names.map((n,i)=>n+'  已解锁 '+countries[i]+'  ['+
    (i===10?'TikTok → Tokyo':i>=7&&i<=9?'AI':'Proxies')+']'));
  assert.equal(color,'#34C759');
});
test('refusal first, ambiguous second, unlocked last, retry only failures',()=>{
  const stats=simulate({arg:'YouTube|Netflix|Twitch|Spotify',handle:req=>{
    if(req.url.includes('netflix'))return {status:200,body:'"isAvailable":false,"isOriginal":false'};
    if(req.url.includes('spotify'))return {status:403,body:'<title>Just a moment...</title>'};
    return success(req);
  }});
  assert.deepEqual(stats.lines.map(l=>l.split('  ')[1]),['未解锁','N/A','已解锁 HK','已解锁 FR']);
  assert.equal(stats.color,'#FF9500');assert.equal(stats.calls.length,5);
});
test('no callbacks, late responses and a slow local API stay bounded',()=>{
  const result=simulate({apiDelay:170,handle:()=>null});
  assert.equal(result.calls.length,30);assert.equal(result.finished,4370);
  assert.ok(result.lines.every(l=>l.includes('N/A')));assert.equal(result.color,'#8E8E93');
  const late=simulate({arg:'TikTok',handle:(req,calls)=>calls.length===1?
    {...success(req),ms:2400}:{status:451,ms:500}});
  assert.deepEqual(late.calls.map(c=>c.policy),['Tokyo','POLICY::KR']);
  assert.deepEqual(late.lines,['TikTok  未解锁  [TikTok → Seoul]']);
  assert.equal(simulate({apiDelay:500}).calls.length,0);
});
test('strict candidate exclusion even for nested, missing or preferred groups',()=>{
  for(const opt of [{arg:'TikTok~~~Shared'},{arg:'TikTok~~~Proxies'},
    {arg:'TikTok',groups:{Proxies:['Auto']}},{arg:'TikTok',info:{}},
    {arg:'TikTok',groups:{Proxies:['TikTok','Boston']}}]){
    assert.deepEqual(simulate(opt).lines,['TikTok  N/A  [未发出]']);
  }
  assert.equal(simulate({arg:'TikTok~~~Boston'}).calls[0].policy,'Boston');
  assert.equal(simulate({arg:'ChatGPT~~Missing'}).calls.length,0);
  const custom=simulate({arg:'twitch|Twitch|unknown|Claude~Auto~TikTok'});
  assert.equal(custom.api.length,1);
  assert.deepEqual(custom.calls.map(c=>c.policy),['Auto','TikTok','TikTok']);
});
test('explicit geographic blocks, missing evidence, failed first attempt',()=>{
  const geo=simulate({arg:'Disney+|Prime Video|ChatGPT|Claude|HBO Max|Gemini',handle:req=>{
    if(req.url.includes('disney'))return {status:200,body:'"akamaiRegion":"CN","CN":{"group":"APAC"}'};
    if(req.url.includes('prime'))return {status:200,body:'"isServiceRestricted":true'};
    if(req.url.includes('claude.ai/'))return {status:302,headers:{Location:'/unsupported-country'}};
    if(req.url.includes('chatgpt.com/')&&!req.url.endsWith('trace'))return {status:403,body:'{"code":"unsupported_country_region_territory"}'};
    if(req.url.includes('hbomax'))return {...success(req),headers:{'set-cookie':'countryCode=CN'}};
    return {status:200,body:'<html>OK</html>'};
  }});
  assert.equal(geo.lines.filter(l=>l.includes('未解锁')).length,5);
  assert.equal(geo.lines[5],'Gemini  N/A  [AI]');
  const retry=simulate({arg:'YouTube',handle:(req,calls)=>calls.length===1?{error:'socket'}:success(req)});
  assert.equal(retry.calls.length,2);assert.equal(retry.color,'#34C759');
});
