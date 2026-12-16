import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createHmac,createCipheriv,createDecipheriv} from 'node:crypto';
function storage(){
    const db=new Map();
    return {db,read:k=>db.get(k),write(value,k){if(value===undefined) db.delete(k);else db.set(k,value);return true}};
}
const native={aes:{
    encrypt(data,{key,iv,mode}) {
        assert.equal(mode,'gcm');
        const cipher=createCipheriv("aes-256-gcm",key,iv);
        const ciphertext=Buffer.concat([cipher.update(data),cipher.final()]);
        return {ciphertext,tag:cipher.getAuthTag()};
    },
    decrypt(data,{key,iv,tag,mode}) {
        assert.equal(mode,'gcm');
        const cipher=createDecipheriv("aes-256-gcm",key,iv);
        cipher.setAuthTag(tag);
        return Buffer.concat([cipher.update(data),cipher.final()]);
    }
}};
const read = file => readFileSync(new URL(file,import.meta.url),'utf8');
const code = read('SiriText.js'), plugin = read('SiriText.lpx.in');
const pattern = new RegExp(plugin.match(/http-request (\S+)/)[1]);
const url='https://prod-yabuli.qianwen.com/v1/sessions/responses';
const original = {
    configuration: {response_configuration_group_id:'siri.multimodal.noRTI', query:{locale:"NEVER_CAPTURE"}},
    response_format:{type:'json_schema',json_schema:{content_property:'content',name:'response',strict:true}},
    input:[{type:'message',message:{role:'user',content:[{type:'text',text:'嘿 Siri 帮我问千问 为什么会下雨？'}]}}]
};
const fake = 'x'.repeat(24);
const keys = {GPTKey:'sk-proj-'+fake, GeminiKey:'AQ.'+fake, RouterKey:'sk-or-v1-'+fake, DeepSeekKey:'sk-'+'a'.repeat(32)};
const GPT = {Route:'GPT', GPTKey:keys.GPTKey};
function mock({edit=()=>{},args=GPT,status=200,raw,error,hang,twice,throwNow,brokenFrame,db=storage(),aes=native,now=1800000000000}={}) {
    const req={url,method:'POST',headers:{'user-agent':'Siri (iPhone - Version 27.3.0)',Cookie:'NEVER_CAPTURE',Authorization:'NEVER_CAPTURE'},body:structuredClone(original)};
    edit(req);
    if (typeof req.body!=='string') req.body=JSON.stringify(req.body);
    const calls=[],done=[],timers=[];
    const result=JSON.stringify({choices:[{message:{content:'模拟成功 "☔" \n第二行',reasoning:'NEVER_CAPTURE'}}]});
    let late;
    const ctx = {Date:class extends Date{ static now(){return now}},$persistentStore:db,$crypto:aes,$request:req,$argument:args,$done:x=>done.push(x),
        setTimeout:(fn,t)=>timers.push({fn,t}),
        $httpClient:{post(o,cb){
            calls.push(o);
            if(throwNow) throw Error('NEVER_CAPTURE');
            late=()=>cb(error,{status},raw??result);
            if(!hang) late();
            if(twice) late();
        }}};
    if(brokenFrame) ctx.Math={random(){throw Error('NEVER_CAPTURE')}};
    vm.runInNewContext(code,ctx,{timeout:1000});
    for(const t of timers){assert.equal(t.t,calls[0].timeout+5000);t.fn()}
    if(hang) late();
    assert.equal(done.length,1);
    assert.deepEqual(Object.keys(done[0]),['response']);
    const {response:r}=done[0];
    assert.equal(r.headers['Cache-Control'],'no-store');
    assert.doesNotMatch(JSON.stringify(r),/NEVER_CAPTURE|sk-proj-|AQ\.xxxxx|sk-or-v1-/);
    if(brokenFrame){assert.equal(r.status,403);return {calls}}
    assert.equal(r.status,200);
    const frames=r.body.trim().split('\n\n').map(part=>JSON.parse(part.split('\n')[1].slice(6)));
    assert.equal(frames.at(-1).type,'session.response.done');
    const json=JSON.parse(frames.filter(f=>f.type.endsWith('.delta')).map(f=>f[f.type].delta).join(''));
    if (!json.refinements) assert.equal(json.summary,'SiriText');
    const session=frames.find(f=>f.type==='session.created')?.['session.created']?.id;
    return {calls,answer:json.content??json.body,json,frames,session,db};
}
test('two tightly scoped rules, no log, or mutable remote import',()=>{
    assert.match(plugin,/^hostname = prod-yabuli\.qianwen\.com$/m);
    assert.equal((plugin.match(/script-path=/g)||[]).length,2);
    assert.match(plugin,/Route = select,"Local"/);
    assert.ok(pattern.test(url));assert.ok(pattern.test(url.replace('responses','abc/responses')));
    assert.ok(!pattern.test(url.replace('.com','.com.example')));
    assert.doesNotMatch(code,/\$persistentStore\.remove|\$notification|console\.|eval\(|\bfetch\(|require\(|import\(/);
    assert.equal((code.match(/\$httpClient\./g)||[]).length,1);
});
test('local self-test does not call a model',()=>{
    const out=mock({args:{Route:'Local'}});assert.equal(out.calls.length,0);assert.match(out.answer,/自检通过/);
});
for(const [Route,k,host,model] of [
    ['GPT','GPTKey','api.openai.com','gpt-6-luna'],
    ['Gemini','GeminiKey','generativelanguage.googleapis.com','gemini-4-neon'],
    ['RouterGPT','RouterKey','openrouter.ai','openai/gpt-6-luna'],
    ['RouterGemini','RouterKey','openrouter.ai','google/gemini-4-neon'],
    ['DeepSeek','DeepSeekKey','api.deepseek.com','deepseek-flash']
]) test(Route+' sends only sanitized text to the fixed host',()=>{
    const {calls,answer}=mock({args:{Route,[k]:keys[k],url:'https://example.invalid'}});
    assert.equal(calls.length,1); const c=calls[0],b=JSON.parse(c.body);
    assert.equal(new URL(c.url).origin,'https://'+host);
    assert.equal(c.headers.Authorization,'Bearer '+keys[k]);
    assert.equal(c.timeout,25000);
    for(const field of ['auto-cookie','auto-redirect','insecure']) assert.equal(c[field],false);
    assert.doesNotMatch(JSON.stringify(c),/NEVER_CAPTURE|千问|example\.invalid/);
    assert.equal(b.model,model);assert.equal(b.messages.length,2);
    assert.equal(b.messages[1].content,'为什么会下雨？');
    assert.equal(answer,'模拟成功 "☔" \n第二行');
    if (k==='RouterKey') assert.deepEqual(b.provider,{zdr:true,data_collection:'deny',allow_fallbacks:false});
    if(Route==='GPT') assert.equal(b.store,false);
});
for(const [name,edit] of Object.entries({
    wrongOrigin:r=>r.url+='x', invalidJSON:r=>r.body='{', empty:r=>r.body=null,
    unknownUA:r=>r.headers={}, unknownApp:r=>r.headers['user-agent']='OtherApp',
    vision:r=>r.body.configuration.response_configuration_group_id='siri.visualIntelligenceCamera',
    badFormat:r=>r.body.response_format.json_schema.content_property='unknown',
    attachment:r=>r.body.input[0].message.content.push({type:'image_url'}),
    image:r=>r.body.input[0].message.content[0].type='image_url',
    extra:r=>r.body.input[0].message.content[0].image_url='NEVER_CAPTURE',
    followup:r=>r.url=url.replace('responses','123/responses'),
    history:r=>r.body.input.push(r.body.input[0]), secret:r=>r.body.input[0].message.content[0].text='验证码是123456',
    tooLong:r=>r.body.input[0].message.content[0].text='x'.repeat(2401),
    wrongRole:r=>r.body.input[0].message.role='assistant', wrongMethod:r=>r.method='GET'
})) test('reject '+name,()=>{const o=mock({edit});assert.equal(o.calls.length,0);assert.match(o.answer,/阻止/)});
for(const [name,args] of Object.entries({missing:{},mismatch:{Route:'GPT',GPTKey:keys.RouterKey},mixed:{...GPT,RouterKey:keys.RouterKey},invalid:{Route:'constructor'},newline:{...GPT,GPTKey:keys.GPTKey+'\r\nHeader:x'}}))
    test('reject '+name,()=>assert.equal(mock({args}).calls.length,0));
for(const [name,opts] of Object.entries({redirect:{status:302},auth:{status:401},quota:{status:429},server:{status:503},timeout:{hang:true},network:{error:'NEVER_CAPTURE'},badJSON:{raw:'NEVER_CAPTURE'},missing:{raw:'{}'},throws:{throwNow:true},echo:{raw:JSON.stringify({choices:[{message:{content:keys.GPTKey}}]})}}))
    test('fail locally '+name,()=>{const o=mock(opts);assert.equal(o.calls.length,1);assert.match(o.answer,/SiriText/)});
test('SSE framing failure returns local HTTP error',()=>mock({brokenFrame:true}));
test('late or duplicate response cannot complete twice',()=>mock({twice:true}));
const router={Route:'RouterCustom',RouterKey:keys.RouterKey,RouterModel:'google/gemini-4-carbon',ShowModel:'On'};
const replyFor=model=>JSON.stringify({model,choices:[{message:{content:'回声来自声音反射。'}}]});
test('new controls are declared and passed to Loon',()=>{
    assert.match(plugin,/^Route = .*"RouterHydrogen","RouterCustom"/m);
    assert.match(plugin,/^RouterModel = input,""/m);
    assert.match(plugin,/^ShowModel = select,"On","Off"/m);
    assert.match(plugin,/argument=\{Route,GPTKey,GeminiKey,RouterKey,DeepSeekKey,RouterModel,ShowModel,Chat,Writing,Vision,CameraAPI,CameraModel,Draw,DrawModel,Web,City,Memory\}/);
});
for(const [Route,id] of [['RouterCustom','google/gemini-4-carbon'],['RouterHydrogen','google/gemini-4-hydrogen'],['RouterGemini','google/gemini-4-neon'],['RouterGPT','openai/gpt-6-luna']]){
    test(Route+' keeps fixed origin and ZDR, and labels the reported model',()=>{
        const reported=id+'-20261201';
        const {calls,answer}=mock({args:{...router,Route},raw:replyFor(reported)});
        assert.equal(calls.length,1);
        assert.equal(calls[0].url,'https://openrouter.ai/api/v1/chat/completions');
        const b=JSON.parse(calls[0].body);
        assert.equal(b.model,id);assert.deepEqual(b.provider,{zdr:true,data_collection:'deny',allow_fallbacks:false});
        assert.ok(!b.tools);assert.ok(!b.plugins);assert.ok(!b.models);
        assert.equal(answer,'OpenRouter · '+reported+'\n回声来自声音反射。');
    });
}
for(const invalid of [undefined,'','https://example.invalid/v1','google/../x','openrouter/auto','vendor/m:online','google/model?query','vendor/m:free','a/b\nc/d','a/b,c/d','a/b c','sk-'+'x'.repeat(18)+'/bad','google/'+keys.RouterKey, 'a/'+'a'.repeat(200)]){
    test('invalid ID is rejected locally '+String(invalid).length,()=>{
        const result=mock({args:{...router,RouterModel:invalid}});
        assert.equal(result.calls.length,0);assert.match(result.answer,/模型 ID/);
    });
}
test('off suppresses label',()=>{
    assert.equal(mock({args:{...router,ShowModel:'Off'},raw:replyFor(router.RouterModel)}).answer,'回声来自声音反射。');
});
test('no invented model if omitted or invalid, no key echo',()=>{
    for(const id of [undefined,keys.RouterKey,'google/'+keys.RouterKey,'unsafe\nname']){
        assert.match(mock({args:router,raw:replyFor(id)}).answer,/未返回模型名/);
    }
});
for(const status of [400,401,402,403,404,429,503]) test('only safe status '+status,()=>{
    const out=mock({args:router,status,raw:'NEVER_CAPTURE'});
    assert.match(out.answer,new RegExp('SiriText '+status));assert.equal(out.calls.length,1);
});
test('OpenRouter embedded error keeps privacy controls',()=>{
    const out=mock({args:router,raw:JSON.stringify({error:{code:404,message:'NEVER_CAPTURE'}})});
    assert.match(out.answer,/404/);assert.equal(out.calls.length,1);
});

const OR={Route:'RouterHydrogen',RouterKey:keys.RouterKey,ShowModel:'On'};
const one=options=>mock({args:OR,...options});
const post=o=>{assert.equal(o.calls.length,1);return JSON.parse(o.calls[0].body)};
const ask=(q,id)=>r=>{
    if(id) r.url=url.replace("responses",id+"/responses");
    r.body.input[0].message.content=[{type:"text",text:q}];
};
const write=(q,id)=>r=>{
    ask(q,id)(r);
    r.headers["user-agent"]="WritingTools (iPhone - Version 27.3.0)";
    r.body.configuration.response_configuration_group_id="compose_none";
    r.body.response_format.json_schema.content_property="body";
    r.body.client_tools=[{type:'function',function:{name:"NEVER_CAPTURE"}}];
    r.body.server_tools=[{type:'image_generator'}];
};
const jpg='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wAARCAAgAEADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAUH/8QAFhAAAwAAAAAAAAAAAAAAAAAAABNh/8QAFwEBAQEBAAAAAAAAAAAAAAAAAAgCB//EABcRAAMBAAAAAAAAAAAAAAAAAAAWYWL/2gAMAwEAAhEDEQA/AMkfQ+kt9D6YV8lJsdKj6H0lvofQr5DHSo+h9Jb6H0K+Qx0qPofSW+h9CvkMdJj6H0lvofSjVeHBGOlR9D6S30PoV4GOlR9D6S30PoV4GOlR9D6S30PoV4GOn//Z';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
const camera=(image=png)=>r=>{
    r.headers['user-agent']="VisualIntelligence (iPhone - Version 27.3.0)";
    r.body.configuration.response_configuration_group_id='siri.visualIntelligenceCamera';
    r.body.input[0].message.content=[{type:'image_url',image_url:{url:image}}];
};
const rawMessage=msg=>JSON.stringify({choices:[{message:msg}],model:"google/gemini-4-hydrogen"});
const drawing=ask("嘿 Siri 帮我问千问，画一张雨后的街道");
const generated=img=>rawMessage({images:[{type:'image_url',image_url:{url:img}}]});
const weather=ask("联网查深圳今天的天气");
test('template defaults, complete arguments and fixed service hosts',()=>{
    for (const which of ['Chat','Writing','Vision','Draw']) assert.match(plugin,new RegExp('^'+which+' = select,"On","Off"','m'));
    assert.match(plugin,/^Web = select,"Auto","Manual","Off"/m);
    assert.match(plugin,/^Memory = select,"Short","Off"/m);
    const declared=[...plugin.matchAll(/^(\w+) = (?:input|select),/gm)].map(m=>m[1]).sort();
    const passed=plugin.match(/argument=\{([^}]+)\}/)[1].split(',').sort();
    assert.deepEqual(declared,passed);
    assert.equal((plugin.match(/__SCRIPT_URL__/g)||[]).length,2);
    assert.doesNotMatch(plugin,/oauth|feedback|\.aliyuncs|sk-or-/);
});
for (const [label,edit] of Object.entries({'问答':ask('为什么人会做梦'),'撰写':write('写通知'),'识图':camera(),'绘图':drawing,'联网':weather,'自动联网':ask('今天天气')})) {
    test('Local '+label+' diagnostic without transmitting',()=>{
        const out=mock({args:{Route:'Local'},edit});
        assert.match(out.answer,new RegExp('自检通过 · '+label));assert.equal(out.calls.length,0);
        assert.equal(out.db.db.size,0);
    });
}
test("Siri question, WritingTools and Siri requesting body all use same custom model",()=>{
    const q="请用一句话解释为什么人会做梦？";
    const raw=rawMessage({content:'大脑会在睡眠时处理记忆。\n@@@\n说得短一点\n通俗点\n分点讲'});
    const plain=mock({args:router,edit:ask(q)});
    for(const edit of [write(q),r=>{ask(q)(r);r.body.response_format.json_schema.content_property='body'}]){
        const o=mock({args:router,edit,raw}), data=post(o);
        assert.equal(data.model,post(plain).model);assert.equal(data.messages.at(-1).content,q);
        assert.doesNotMatch(JSON.stringify(data),/NEVER_CAPTURE|client_tools|image_generator/);
        assert.equal(o.json.body,"大脑会在睡眠时处理记忆。");
        assert.deepEqual(o.json.refinements,['说得短一点','通俗点','分点讲']);
        assert.deepEqual(Object.keys(o.json).sort(),['body','refinements']);
    }
});
test('writing content key and missing suggestions get correct shape',()=>{
    const o=one({edit:r=>{write('给同学写一条通知')(r);r.body.response_format.json_schema.content_property="content"}});
    assert.ok(o.json.content);assert.equal(o.json.refinements.length,3);assert.doesNotMatch(o.answer,/OpenRouter/);
});
test('writing errors use body, blank refinements, no second request',()=>{
    const o=one({edit:write("写一小段通知"),status:404});
    assert.match(o.json.body,/404/);assert.deepEqual(o.json.refinements,["","",""]);post(o);
});
test("never search or draw from writing text being edited",()=>{
    for (const q of ["画一张油画","联网查某件事","今天天气","写一段关于天气的文案"]) {
        const b=post(one({edit:write(q)}));assert.ok(!b.plugins && !b.modalities);
    }
});
for (const [name,edit] of Object.entries({Chat:ask("测试"),Writing:write("写信"),Vision:camera(),Draw:drawing,Web:weather})){
    test(name+' Off blocks locally',()=>{
        const o=mock({edit,args:{...OR,[name]:"Off"}});assert.equal(o.calls.length,0);assert.match(o.answer,/关闭/);
    });
}
test("camera sends only current inline photo and local description prompt, no history",()=>{
    const o=one({args:{...OR,CameraAPI:'Chat'},edit:camera()}), data=post(o);
    assert.equal(data.messages[1].content[1].image_url.url,png);
    assert.equal(data.messages[1].content[0].type,'text');assert.ok(!data.plugins);
    assert.equal(o.db.db.size,0);assert.equal(data.provider.zdr,true);
    assert.ok(JSON.stringify(o.frames.at(-1)).includes("qwenapp-apple-vqa-siri"));
});
test('Siri with attached picture, no auto web even when a search keyword occurs',()=>{
    const data=post(one({edit:r=>{weather(r);r.body.input[0].message.content.push({type:'image_url',image_url:{url:png}})}}));
    assert.ok(!data.plugins);assert.equal(data.messages.length,2);
    assert.equal(data.messages[1].content[0].text,'联网查深圳今天的天气');
});
for(const img of ["https://example.invalid/photo",png.replace("png","jpeg"),"data:image/png;base64,qqqq","data:image/gif;base64,AAAA",png+"!"]){
    test('no fetch or forwarding invalid input image '+img.slice(0,20),()=>assert.equal(one({edit:camera(img)}).calls.length,0));
}
test('camera material never sent to text-only DeepSeek',()=>assert.equal(mock({args:{Route:'DeepSeek',DeepSeekKey:keys.DeepSeekKey},edit:camera()}).calls.length,0));
test('OpenRouter web only sends current question. Reports source hostnames from citations',()=>{
    const a=one({edit:ask("私密的前文")});
    const raw=rawMessage({content:"联网模拟回答",annotations:[{type:'url_citation',url_citation:{url:'https://wx.example.org/a?q=NEVER_CAPTURE'}},{type:'url_citation',url_citation:{url:'javascript:NEVER_CAPTURE'}}]});
    const b=one({db:a.db,edit:ask("深圳今天天气怎么样？",a.session),raw});
    const data=post(b);
    assert.equal(data.messages.length,2);assert.doesNotMatch(b.calls[0].body,/NEVER_CAPTURE|私密的前文/);
    assert.deepEqual(data.plugins,[{id:"web",max_results:3}]);assert.equal(data.provider.zdr,true);
    assert.match(b.answer,/来源：wx\.example\.org/);
});
test('unlocated weather asks for city and never reads location fields',()=>{
    const edit=r=>{ask('今天天气怎么样？')(r);r.body.configuration.query.location="NEVER_CAPTURE"};
    const o=one({edit});assert.equal(o.calls.length,0);assert.match(o.answer,/城市/);
    const b=mock({edit,args:{...OR,City:"上海"}});
    assert.equal(post(b).messages.at(-1).content,"上海，今天天气怎么样？");
    assert.doesNotMatch(b.calls[0].body,/NEVER_CAPTURE/);assert.match(b.answer,/未收到可核验/);
    const c=mock({edit:ask("广州今天的天气"),args:{...OR,City:"上海"}});
    assert.equal(post(c).messages.at(-1).content,"广州今天的天气");
});
test('explicit search, manual and auto modes remain separate',()=>{
    const args={...OR,Web:'Manual'};
    assert.equal(mock({args,edit:ask("今天最新汇率")}).calls.length,0);
    assert.ok(post(mock({args,edit:weather})).plugins);
    assert.ok(post(one({edit:ask("今天最新汇率")})).plugins);
    for(const q of ["教我画一张图","解释天气预报的原理","为什么人会做梦","翻译今天天气不错"]) {
        const b=post(one({edit:ask(q)}));assert.ok(!b.plugins && !b.modalities);
    }
});
function getImage(url,db,{args=OR,now=1800000000000,method='GET'}={}) {
    const done=[];
    vm.runInNewContext(code,{$request:{url,method},$persistentStore:db,$done:x=>done.push(x),$argument:args,$crypto:native,Date:class extends Date{static now(){return now}}});
    assert.equal(done.length,1);return done[0].response;
}
function drawOnce(){
    const o=one({edit:drawing,raw:generated(png)});
    const f=o.frames.find(f=>f.type.endsWith('.images[].added'));
    assert.ok(f,o.answer);
    return {...o,link:f[f.type].image.url};
}
test('draw via OpenRouter returns Siri image and only serves the encrypted image on local match',()=>{
    const o=drawOnce(), body=post(o);
    assert.equal(body.model,"google/gemini-nano-banana-3");assert.deepEqual(body.modalities,['image','text']);
    assert.equal(body.messages.length,1);assert.ok(!body.plugins);assert.ok(body.provider.zdr);
    assert.match(o.link,new RegExp([...plugin.matchAll(/http-request (\S+)/g)][1][1]));
    assert.match(o.link,/\/siritext-local\/[0-9a-f]{64}\.png$/);
    assert.equal(o.db.db.size,1);assert.ok(!JSON.stringify([...o.db.db]).includes("iVBORw0KGgo"));
    const r=getImage(o.link,o.db);assert.equal(r.status,200);
    assert.equal(r.headers['Content-Type'],'image/png');assert.equal(r.headers['Cache-Control'],'no-store');
    assert.equal(Buffer.from(r.body).toString("base64"),png.split(",")[1]);
    assert.equal(getImage(o.link,o.db,{method:'HEAD'}).body,"");
    for (const opt of [{args:{...OR,RouterKey:keys.RouterKey+'a'}},{method:'POST'},{args:{...OR,Draw:'Off'}}])
        assert.equal(getImage(o.link,o.db,opt).status,404);
    assert.equal(getImage(o.link.replace(/[a-f0-9]{64}/,"f".repeat(64)),o.db).status,404);
    assert.equal(getImage(o.link,o.db,{now:1800000120000}).status,404);assert.equal(o.db.db.size,0);
});
test('drawing rejects remote URLs and custom hosts even on provider responses',()=>{
    const o=one({edit:drawing,raw:generated('https://example.invalid/NEVER_CAPTURE')});
    post(o);assert.match(o.answer,/内嵌图片/);assert.equal(o.db.db.size,0);
    assert.equal(mock({args:{...OR,DrawModel:'https://example.invalid/'},edit:drawing}).calls.length,0);
    assert.equal(post(mock({args:{...OR,DrawModel:'vendor/model'},edit:drawing})).model,"vendor/model");
});
test('no drawing charge or plaintext fallback when AES missing',()=>{
    for(const aes of [null,{aes:{encrypt(){throw Error()},decrypt(){}}}]) {
        const o=one({aes,edit:drawing});assert.equal(o.calls.length,0);assert.match(o.answer,/988/);
        const t=one({aes});post(t);assert.equal(t.db.db.size,0);
    }
});
test('HMAC-SHA256 implementation matches Node, including long project keys',()=>{
    const hmac=vm.runInNewContext(code.replace(/try \{ run\(\); \} catch \{[\s\S]*$/, "return hmac;})();"));
    for(const size of [16,32,64,80,140,512]){
        const secret="K".repeat(size),label="SiriText.v3|session|"+size;
        assert.equal(Buffer.from(hmac(secret,label)).toString('hex'),createHmac('sha256',secret).update(label).digest('hex'));
    }
});
test('follow-ups carry at most three pairs from the same session, with raw Siri framing removed',()=>{
    const first=one({edit:ask('问题1'),raw:rawMessage({content:'答案1'})});
    assert.match(first.session,/^sess_/);assert.equal(first.db.db.size,1);
    const stored=JSON.stringify([...first.db.db]);
    for(const part of ['问题1','答案1',keys.RouterKey,first.session]) assert.ok(!stored.includes(part));
    for(let i=2;i<=6;i++) {
        const o=one({edit:ask('问题'+i,first.session),db:first.db,raw:rawMessage({content:'答案'+i})});
        assert.equal(o.session,undefined);
        const b=post(o);assert.equal(b.messages.length,2+2*Math.min(i-1,3));
        for(let j=0;j<Math.min(i-1,3);j++){
            const [user,assistant]=b.messages.slice(-3-2*j,-1-2*j);
            assert.deepEqual(user,{role:'user',content:'问题'+(i-1-j)});
            assert.deepEqual(assistant,{role:'assistant',content:'答案'+(i-1-j)});
        }
    }
});
test('writing refinements follow body only, no suggestions or labels in history',()=>{
    const a=one({edit:write("原文"),raw:rawMessage({content:"正文\n@@@\n改短一点"})});
    const b=one({edit:write("修改",a.session),db:a.db});
    assert.deepEqual(post(b).messages[2],{role:"assistant",content:"正文"});
});
for (const name of ['disabled','new-session','another-route','another-key','another-model','different-mode','expired','backward-clock','tamper','invalid-record']) test('no history disclosure '+name,()=>{
    const a=mock({args:router,edit:ask("前三轮私密问题")});
    const options={db:a.db,args:{...router},edit:ask('下一轮',a.session)};
    const [key,value]=[...a.db.db][0];
    switch(name){
        case 'disabled':options.args.Memory='Off';break;
        case 'new-session':options.edit=ask('下一轮');break;
        case 'another-route':options.args.Route='RouterGPT';break;
        case 'another-key':options.args.RouterKey+='2';break;
        case 'another-model':options.args.RouterModel='google/another-model';break;
        case 'different-mode':options.edit=write('下一轮',a.session);break;
        case 'expired':options.now=1800000300000;break;
        case 'backward-clock':options.now=1799999999999;break;
        case 'tamper':{const entry=JSON.parse(value);entry.at-=1;a.db.write(JSON.stringify(entry),key);break}
        case 'invalid-record':a.db.write('{',key);break;
    }
    const b=mock(options);
    assert.equal(post(b).messages.length,2);
    assert.ok(!b.calls[0].body.includes("前三轮私密问题"));
    if(name==="disabled")assert.equal(b.db.db.size,0);
});
test('five minutes of inactivity, not total lifetime',()=>{
    const a=one({});const {db,session}=a;
    const b=one({edit:ask('追问',session),db,now:1800000299000});
    assert.equal(post(b).messages.length,4);
    const c=one({edit:ask('再次追问',session),db,now:1800000598000});
    assert.equal(post(c).messages.length,6);
});
test('ignore client-supplied prior messages, extra headers and tool calls',()=>{
    const o=one({edit:r=>{
        r.body.input.unshift({type:"message",message:{role:'user',content:"NEVER_CAPTURE"}},{type:"message",message:{role:"assistant",content:"NEVER_CAPTURE"}});
        r.body.server_tools=[{type:"NEVER_CAPTURE"}];r.body.input.at(-1).message.content.push({type:'text',text:'请简短回答'});
    }});
    assert.equal(post(o).messages.at(-1).content,'为什么会下雨？\n请简短回答');assert.doesNotMatch(o.calls[0].body,/NEVER_CAPTURE/);
});
test('manual clear is local and removes only this plugin’s records',()=>{
    const {db}=drawOnce();one({db});db.write("unrelated","test");
    assert.equal(db.db.size,3);
    const o=one({edit:ask('帮我问千问，清除对话记录。'),db});
    assert.equal(o.calls.length,0);assert.match(o.answer,/已清除/);assert.deepEqual([...db.db],[["test","unrelated"]]);
});
test('on-device self check stays local even after importing a key',()=>{
    const o=one({edit:ask("插件自检")});assert.equal(o.calls.length,0);assert.match(o.answer,/通过/);
});
test('vision and generated content are not appended to text history',()=>{
    const first=one({edit:ask("旧的文字")});
    const {db,session}=first;
    for (const edit of [camera(),drawing,weather]){
        const o=one({db,edit:r=>{edit(r);r.url=url.replace("responses",session+"/responses")},raw:edit===drawing?generated(png):rawMessage({content:"图片或检索结论"})});
        assert.doesNotMatch(o.calls[0].body,/旧的文字/);
    }
    const last=one({edit:ask("继续",session),db});
    assert.doesNotMatch(last.calls[0].body,/图片或检索结论|base64/);
});
test('explicit Siri web query works even with a body schema, never sacrifices the requested format',()=>{
    const o=one({edit:r=>{weather(r);r.body.response_format.json_schema.content_property="body"}});
    assert.equal(post(o).plugins[0].id,"web");assert.equal(o.json.refinements.length,3);
    assert.ok(o.json.body && !o.json.body.includes("OpenRouter ·"));
});
test('encrypted local cache can be read with an independent HMAC and AES implementation',()=>{
    const o=one({edit:ask('你好，雨天🌧️')});
    const [id,data]=[...o.db.db][0],entry=JSON.parse(data);
    const label=[id,OR.Route,'google/gemini-4-hydrogen',o.session,'chat',entry.at,entry.s].join('|');
    const mac=purpose=>createHmac('sha256',keys.RouterKey).update(purpose+'|'+label).digest();
    const decipher=createDecipheriv('aes-256-gcm',mac('key'),mac('iv').subarray(0,12));
    decipher.setAuthTag(Buffer.from(entry.tag,'base64'));
    const clear=Buffer.concat([decipher.update(Buffer.from(entry.data,'base64')),decipher.final()]);
    assert.equal(JSON.parse(decodeURIComponent(clear.toString()))[0].content,"你好，雨天🌧️");
});

// Synthetic compatibility cases only. No captured screens or credentials.
const screenQ="请总结当前屏幕的群聊信息";
const pic=()=>({type:"image_url",image_url:{url:png}});
const screen=(group='siri.multimodal.noRTI')=>r=>{
    ask(screenQ)(r);
    r.body.configuration.response_configuration_group_id=group;
    r.body.input[0].message.content.push(pic());
};
for (const group of ["siri.multimodal.noRTI","siri.multimodal.RTI","siri.multimodal.withRTI","siri.visualIntelligenceScreen","siri.visualIntelligenceScreenshot"]) {
    test('test page '+group+' shows inline count locally, no prompt or image reflection',()=>{
        const out=mock({args:{Route:"Local"},edit:screen(group)});
        assert.equal(out.calls.length,0);assert.match(out.answer,/识图（已收到一张图片）/);
        assert.ok(!out.answer.includes(screenQ));assert.equal(out.db.db.size,0);
    });
    test('single screen '+group+' goes to vision only with no tools, no saved history',()=>{
        const o=one({edit:screen(group)}),b=post(o);
        assert.ok(!b.plugins && !b.tools); assert.equal(o.db.db.size,0);
        assert.equal(b.messages.at(-1).content[0].text,screenQ);
        assert.equal(b.messages.at(-1).content[1].image_url.url,png);
        assert.equal(b.provider.zdr,true);assert.equal(o.calls[0].url,'https://openrouter.ai/api/v1/chat/completions');
        const off=mock({args:{...OR,Vision:"Off"},edit:screen(group)});
        assert.equal(off.calls.length,0);assert.match(off.answer,/关闭/);
    });
}
for (const first of [true,false]) test('one image and explicit screen prompt in two fresh messages, image first '+first,()=>{
    const o=one({edit:r=>{
        ask(screenQ)(r);
        r.body.input[first?"unshift":"push"]({type:"message",message:{role:"user",content:[pic()]}});
    }});
    const b=post(o);assert.equal(b.messages.at(-1).content[1].image_url.url,png);assert.equal(o.db.db.size,0);
});
test('inline alternate image shape strips metadata and normalizes wrapped base64',()=>{
    const o=one({edit:r=>{
        r.body.input[0].message.content=[{type:'input_text',text:screenQ,annotations:['NEVER_CAPTURE']},
            {type:'input_image',image_url:png.slice(0,40)+'\r\n'+png.slice(40)}];
    }});
    assert.equal(post(o).messages.at(-1).content[1].image_url.url,png);
    assert.doesNotMatch(o.calls[0].body,/NEVER_CAPTURE/);
});
test('search instruction attached to a picture is never passed to search',()=>{
    const o=one({edit:r=>{screen()(r);r.body.input[0].message.content[0].text='联网查深圳天气'}});
    assert.ok(!post(o).plugins);assert.equal(o.db.db.size,0);
});
for (const [code,edit] of [
    ["S01",r=>r.method="PUT"],["S02",r=>r.headers={}],["S03",r=>r.body="x".repeat(7500001)],
    ["S04",r=>r.body="{"],["S05",screen('siri.unknown.NEVER_CAPTURE')],["S06",r=>delete r.body.response_format],
    ["S07",r=>r.body.input=[]],["S08",r=>r.body.input.push(r.body.input[0])],
    ["S08",r=>{ask('普通的文字')(r);r.body.input.push({type:'message',message:{role:'user',content:[pic()]}})}],
    ["S09",r=>r.body.input[0].message.content=[]],["S10",r=>{screen()(r);r.body.input[0].message.content.push(pic())}],
    ["S11",camera("https://example.org/NEVER_CAPTURE")],["S12",camera("data:image/heic;base64,xxxx")],
    ["S13",camera("data:image/png;base64,xxxx")],["S14",r=>r.body.input[0].message.content.push({type:"file"})],
    ["S15",ask("验证码NEVER_CAPTURE")],["S16",ask("长".repeat(2401))],
    ["S17",ask(screenQ)],["S17",r=>r.body.configuration.response_configuration_group_id='siri.multimodal.RTI'],
    ["S18",ask("")],
]) test('diagnoses '+code+' locally without exposing content',()=>{
    for(const args of [OR,{Route:"Local"}]){
        const o=mock({args,edit});assert.equal(o.calls.length,0);assert.match(o.answer,new RegExp(code));
        assert.equal(o.db.db.size,0);
    }
});

// Synthetic camera frame and scripted provider replies. No device data or real network.
const replyVision=(text='画面有两种颜色。')=>JSON.stringify({
    model: "google/gemini-4-hydrogen", status:"completed",
    output:[{type:'reasoning',content:[{type:'output_text',text:'NEVER_CAPTURE'}]},
        {type:'message',role:'assistant',content:[{type:'output_text',text}]}]
});
const useLens=(image=jpg,q='')=>r=>{
    camera(image)(r);
    if(q) r.body.input[0].message.content.push({type:'text',text:q});
};
const unpictured=(id)=>r=>{camera()(r);ask('这是什么？',id)(r)};
const resumed="sess_12341234-1234-4234-9234-123412341234";
test('Loon default camera API and custom camera model are wired',()=>{
    assert.match(plugin,/^CameraAPI = select,"Responses","Chat"/m);
    assert.match(plugin,/^CameraModel = input,""/m);
});
for (const mode of ['Responses','Chat']) {
    const args={...OR,CameraAPI:mode};
    const res=mode==='Responses';
    const raw=res?replyVision():rawMessage({content:"画面有两种颜色。"});
    const endpoint="https://openrouter.ai/api/v1/"+(res?"responses":"chat/completions");
    for (const q of ["","这是什么？","联网查一下这张图片","画一张这张照片"]) {
        test(mode+' sends one validated photo, no other tool, '+q,()=>{
            const o=one({args,edit:useLens(jpg,q),raw});
            const b=post(o),c=o.calls[0];
            assert.equal(c.url,endpoint);assert.equal(b.stream,false);
            assert.equal(b.model,'google/gemini-4-hydrogen');
            assert.equal(c.headers.Authorization,'Bearer '+keys.RouterKey);
            assert.equal(c["auto-redirect"],false);assert.equal(c.insecure,false);
            assert.deepEqual(b.provider,{zdr:true,data_collection:"deny",allow_fallbacks:false});
            assert.ok(!b.tools&&!b.plugins&&!b.modalities&&!b.previous_response_id);
            assert.ok(res?b.store===false && !b.messages:!b.input);
            assert.doesNotMatch(c.body,/NEVER_CAPTURE|未附图|请上传/);
            const msg=res?b.input[0]:b.messages[1], parts=msg.content;
            assert.equal(msg.role,'user');assert.equal(parts.length,2);
            assert.equal(parts[0].type,res?'input_text':'text');
            if(q) assert.equal(parts[0].text,q);else assert.match(parts[0].text,/主体/);
            assert.equal(parts[1].type,res?'input_image':'image_url');
            assert.equal(res?parts[1].image_url:parts[1].image_url.url,jpg);
            assert.equal(o.db.db.size,0);
            assert.match(o.answer,/画面有两种颜色/);
            assert.match(o.answer,/相机.*JPG 64×32/);assert.ok(!o.answer.includes('base64'));
            assert.ok(JSON.stringify(o.frames.at(-1)).includes('qwenapp-apple-vqa-siri'));
        });
    }
    test(mode+' no image answer returns local diagnostic once without retries',()=>{
        const msg='您没有附带图片，请上传图片后再试。';
        const o=one({args,edit:useLens(),raw:res?replyVision(msg):rawMessage({content:msg})});
        post(o);assert.match(o.answer,/V04.*JPG 64×32/);assert.doesNotMatch(o.answer,/请上传图片/);
        assert.equal(o.db.db.size,0);
    });
    test(mode+' text-only camera input is blocked for initial and resumed IDs',()=>{
        for (const id of [undefined,resumed]){
            const o=one({args,edit:unpictured(id)});
            assert.equal(o.calls.length,0);assert.match(o.answer,id?/V02/:/V01/);
        }
    });
    test(mode+' actual second photo with same ID uses only new bytes',()=>{
        const first=one({args,edit:useLens(),raw});
        const second=one({args,db:first.db,edit:r=>{camera(png)(r);r.url=url.replace('responses',first.session+'/responses')},raw});
        post(second);assert.ok(second.calls[0].body.includes(png));assert.ok(!second.calls[0].body.includes(jpg));
        assert.equal(second.db.db.size,0);
    });
}
test('only current photo is eligible, never silently reuse a previous turn',()=>{
    const o=one({edit:r=>{unpictured(resumed)(r);
        r.body.input.unshift({type:"message",message:{role:"user",content:[pic()]}},
          {type:"message",message:{role:"assistant",content:"NEVER_CAPTURE"}});
    }});
    assert.equal(o.calls.length,0);assert.match(o.answer,/V02/);
});
test('physical camera accepts two separate current user parts',()=>{
    const o=one({edit:r=>{camera(jpg)(r);r.body.input.push({type:"message",message:{role:"user",content:"是什么品种？"}})},raw:replyVision()});
    const b=post(o);assert.equal(b.input[0].content[1].image_url,jpg);assert.equal(b.input[0].content[0].text,'是什么品种？');
});
test('normalize camera data URL with uppercase MIME, whitespace and missing padding',()=>{
    const inline=jpg.replace('image/jpeg','IMAGE/JPG').replace(/=+$/,'').replace('base64,','base64,\r\n ');
    const o=one({edit:useLens(inline),raw:replyVision()});
    assert.equal(post(o).input[0].content[1].image_url,jpg);
});
test('reject incomplete JPEG locally, before charging',()=>{
    const o=one({edit:useLens(jpg.slice(0,-12))});
    assert.equal(o.calls.length,0);assert.match(o.answer,/S13/);
});
test('camera customization never affects screenshots/chat/writing and does not change origins',()=>{
    const args={...OR,CameraModel:'google/gemini-4-neon',CameraAPI:'Responses'};
    const image=one({args,edit:useLens(),raw:replyVision()});
    assert.equal(post(image).model,'google/gemini-4-neon');
    for (const edit of [screen(),screen("siri.visualIntelligenceScreenshot"),ask("早上好"),write("写信")]){
        const o=one({args,edit});
        assert.equal(post(o).model,'google/gemini-4-hydrogen');assert.match(o.calls[0].url,/chat\/completions$/);
    }
    const o=one({args:{...args,CameraModel:'https://example.invalid/NEVER_CAPTURE'},edit:useLens()});
    assert.equal(o.calls.length,0);assert.match(o.answer,/模型 ID/);
});
test('local diagnostic confirms JPEG dimensions without storage or upload',()=>{
    const o=one({args:{Route:"Local"},edit:useLens()});
    assert.equal(o.calls.length,0);assert.match(o.answer,/已收到一张图片.*相机 JPG 64×32/);
    assert.equal(o.db.db.size,0);
});
test('no silent conversion to other API or backup providers on error',()=>{
    for(const status of [400,401,402,403,404,429,503]) {
        const o=one({edit:useLens(),status,raw:"NEVER_CAPTURE"});post(o);
        assert.match(o.answer,new RegExp(String(status)));assert.match(o.calls[0].url,/\/responses$/);
    }
});
test('incomplete or reasoning-only Responses results do not enter Siri',()=>{
    for(const raw of [JSON.stringify({status:'incomplete',output:[{type:"message",role:"assistant",content:[{type:"output_text",text:"NEVER_CAPTURE"}]}]}),
        JSON.stringify({output:[{type:'reasoning',content:[{type:'output_text',text:'NEVER_CAPTURE'}]}]})]){
        const o=one({edit:useLens(),raw});post(o);assert.match(o.answer,/V05/);
    }
});
test('Siri vision prompt without actual media is blocked, ordinary queries are preserved',()=>{
    for(const text of ['请分析这张照片','这张图片里有什么？','图中写了什么？']){
        const o=one({edit:ask(text)});assert.equal(o.calls.length,0);assert.match(o.answer,/S17/);
    }
    post(one({edit:ask("什么是图像识别？")}));
});
test('direct Gemini keeps its own endpoint and never sees the OpenRouter camera override',()=>{
    const o=mock({args:{Route:"Gemini",GeminiKey:keys.GeminiKey,CameraModel:"google/model"},edit:useLens()});
    assert.equal(post(o).model,"gemini-4-neon");
    assert.equal(new URL(o.calls[0].url).hostname,"generativelanguage.googleapis.com");
    assert.equal(post(o).messages[1].content[1].image_url.url,jpg);
});
