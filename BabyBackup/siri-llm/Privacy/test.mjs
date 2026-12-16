import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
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
function mock({edit=()=>{},args=GPT,status=200,raw,error,hang,twice,throwNow,brokenFrame}={}) {
    const req={url,method:'POST',headers:{'user-agent':'Siri (iPhone - Version 27.3.0)',Cookie:'NEVER_CAPTURE',Authorization:'NEVER_CAPTURE'},body:structuredClone(original)};
    edit(req);
    if (typeof req.body!=='string') req.body=JSON.stringify(req.body);
    const calls=[],done=[],timers=[];
    const result=JSON.stringify({choices:[{message:{content:'模拟成功 "☔" \n第二行',reasoning:'NEVER_CAPTURE'}}]});
    let late;
    const ctx = {$request:req,$argument:args,$done:x=>done.push(x),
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
    for(const t of timers){assert.equal(t.t,30000);t.fn()}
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
    assert.equal(json.summary,'SiriText');
    return {calls,answer:json.content};
}
test('single scoped script, no local storage, log, or mutable remote import',()=>{
    assert.match(plugin,/^hostname = prod-yabuli\.qianwen\.com$/m);
    assert.equal((plugin.match(/script-path=/g)||[]).length,1);
    assert.match(plugin,/Route = select,"Local"/);
    assert.ok(pattern.test(url));assert.ok(pattern.test(url.replace('responses','abc/responses')));
    assert.ok(!pattern.test(url.replace('.com','.com.example')));
    assert.doesNotMatch(code,/\$persistentStore|\$notification|console\.|eval\(|\bfetch\(|require\(|import\(/);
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
    unknownUA:r=>r.headers={}, writing:r=>r.headers['user-agent']='WritingTools',
    vision:r=>r.body.configuration.response_configuration_group_id='siri.visualIntelligenceCamera',
    compose:r=>r.body.response_format.json_schema.content_property='body',
    attachment:r=>r.body.input[0].message.content.push({type:'image_url'}),
    image:r=>r.body.input[0].message.content[0].type='image_url',
    extra:r=>r.body.input[0].message.content[0].image_url='NEVER_CAPTURE',
    followup:r=>r.url=url.replace('responses','123/responses'),
    history:r=>r.body.input.push(r.body.input[0]), secret:r=>r.body.input[0].message.content[0].text='验证码是123456',
    tooLong:r=>r.body.input[0].message.content[0].text='x'.repeat(1201),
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
    assert.match(plugin,/argument=\{Route,GPTKey,GeminiKey,RouterKey,DeepSeekKey,RouterModel,ShowModel\}/);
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
